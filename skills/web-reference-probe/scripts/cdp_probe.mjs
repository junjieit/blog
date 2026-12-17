// 用法：node cdp_probe.mjs <网址> [等待秒数=20] [输出目录=.] [页面里执行的脚本文件]
//
// 用无头 Chrome 打开网页（DevTools 协议，Node 18+ 自带 WebSocket），等待指定秒数，然后：
// - ws.json：页面建立的 WebSocket、发出的订阅消息，以及每个流收到的消息数、间隔中位数和一条样本；
// - page.png：截图；
// - eval.json：如果给了第 4 个参数，在页面里执行该文件（一个表达式，可返回 Promise）的结果。
// 只读：不登录、不点击、不输入。用独立的临时浏览器配置，不读用户的 Chrome 数据。
// 环境变量：CHROME（浏览器路径，默认 google-chrome-stable）、PORT（调试端口，默认自动选一个空闲端口）、
// WIDTH / HEIGHT（窗口大小，默认 1600x1000）。
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, seconds = '20', out = '.', evalFile] = process.argv.slice(2);
if (!url) {
  console.error('用法：node cdp_probe.mjs <网址> [等待秒数] [输出目录] [页面脚本]');
  process.exit(1);
}
// 固定端口可能被别的浏览器（例如 Firefox 的远程调试）占着，默认让系统分配一个空闲端口。
const freePort = () => new Promise((resolve) => {
  const server = createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});
const port = Number(process.env.PORT ?? await freePort());
const profile = mkdtempSync(join(tmpdir(), 'cdp-probe-'));
const chrome = spawn(process.env.CHROME ?? 'google-chrome-stable', [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  `--window-size=${process.env.WIDTH ?? 1600},${process.env.HEIGHT ?? 1000}`,
  '--no-first-run', '--no-default-browser-check', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    await sleep(200);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    } catch {}
  }
  if (!target) throw new Error('浏览器没有启动，检查 CHROME 路径或端口是否被占用');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => ws.addEventListener('open', resolve));
  let nextId = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = ++nextId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const sockets = {}, sent = [], received = {};
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message.result ?? message.error);
      pending.delete(message.id);
      return;
    }
    const p = message.params;
    if (message.method === 'Network.webSocketCreated') sockets[p.requestId] = p.url;
    if (message.method === 'Network.webSocketFrameSent') {
      sent.push({ t: p.timestamp, url: sockets[p.requestId], data: p.response.payloadData.slice(0, 400) });
    }
    if (message.method === 'Network.webSocketFrameReceived') {
      const data = p.response.payloadData;
      // 按流归类：常见交易所格式是 {stream, data}，其次是事件类型字段，最后用键名。
      let stream = '?';
      try {
        const json = JSON.parse(data);
        stream = json.stream || json.e || json.channel || json.topic || (json.data && (json.data.e || json.data.stream)) || Object.keys(json).join(',');
      } catch {}
      const key = `${sockets[p.requestId]} :: ${stream}`;
      (received[key] ??= []).push({ t: p.timestamp, sample: data.slice(0, 300) });
    }
  });
  await send('Network.enable');
  await send('Page.enable');
  await send('Page.navigate', { url });
  await sleep(Number(seconds) * 1000);
  if (evalFile) {
    const expression = readFileSync(evalFile, 'utf8');
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    writeFileSync(join(out, 'eval.json'), JSON.stringify(result, null, 2));
  }
  const summary = Object.fromEntries(Object.entries(received).map(([key, frames]) => {
    const gaps = frames.slice(1).map((f, i) => Math.round((f.t - frames[i].t) * 1000)).sort((a, b) => a - b);
    return [key, { count: frames.length, gapMedianMs: gaps[gaps.length >> 1] ?? null, gapP10Ms: gaps[Math.floor(gaps.length * 0.1)] ?? null, sample: frames[0].sample }];
  }));
  writeFileSync(join(out, 'ws.json'), JSON.stringify({ sockets, sent, summary }, null, 2));
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, 'page.png'), Buffer.from(shot.data, 'base64'));
  for (const [key, value] of Object.entries(summary).sort((a, b) => b[1].count - a[1].count)) {
    console.log(`${String(value.count).padStart(5)}  间隔中位 ${value.gapMedianMs ?? '-'} ms  ${key.slice(0, 140)}`);
  }
  ws.close();
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
