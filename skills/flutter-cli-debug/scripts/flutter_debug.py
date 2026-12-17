#!/usr/bin/env python3
"""通过 VM service 的 HTTP 接口查看正在运行的 Flutter / Dart 程序。

用法：flutter_debug.py <vm-service-http-uri> <子命令> [参数]

URI 取 `flutter run` 打印的 http://127.0.0.1:端口/令牌=/，或 sessions.sh 列出的
DDS 原始地址。debug 和 profile 包都可用（release 包没有 VM service）。

子命令
  info                         VM、isolate、Dart 版本，以及可用的服务扩展
  dump [widgets|render|layers|semantics|focus]
                               导出 widget 树 / 渲染树 / 图层树 / 语义树 / 焦点树
  http on|off|clear            打开 / 关闭 / 清空 dart:io HttpClient 的请求记录
  http list [--all]            列出打开记录之后的请求（方法、状态、耗时、大小、地址）
  http show <id> [--max N]     一条请求的头、耗时事件和请求体 / 响应体（按 UTF-8 显示）
  socket on|off|clear|list     打开 / 关闭 / 清空 / 列出 socket 级读写统计（WebSocket 也在这里）。
                               只记录打开之后新建的连接：长连接要先打开，再让 App 重连
  eval '<Dart 表达式>'          在主 isolate 的根库里求值（会执行代码，可能改变状态）

注意：http 只记录 dart:io 的 HttpClient（package:http 的 IOClient、Dio 默认都是）。
用 cronet / cupertino 等原生网络库发的请求不会出现在这里。记录要先 `http on`，
之后发出的请求才会被记下。
"""
import json, sys, time, urllib.parse, urllib.request


class Vm:
    def __init__(self, uri):
        self.base = uri.rstrip('/') + '/'
        self._main = None

    def call(self, method, **params):
        url = self.base + method + ('?' + urllib.parse.urlencode(params) if params else '')
        try:
            with urllib.request.urlopen(url, timeout=60) as response:
                body = json.load(response)
        except OSError as error:
            raise SystemExit(f'连不上 VM service（{error}）。地址是否正确、App 是否还在运行？')
        if 'error' in body:
            raise SystemExit(f'{method} 失败：{body["error"].get("message", body["error"])}')
        return body['result']

    @property
    def main(self):
        if self._main is None:
            isolates = self.call('getVM')['isolates']
            if not isolates:
                raise SystemExit('VM 里没有 isolate')
            self._main = next((i for i in isolates if i['name'] == 'main'), isolates[0])['id']
        return self._main

    def ext(self, name, **params):
        return self.call(name, isolateId=self.main, **params)


def cmd_info(vm, args):
    info = vm.call('getVM')
    print(f'Dart {info.get("version", "?").split(" ")[0]}  {info.get("operatingSystem", "")} {info.get("architectureBits", "")} 位')
    for isolate in info['isolates']:
        print(f'isolate {isolate["name"]}  {isolate["id"]}')
    extensions = vm.call('getIsolate', isolateId=vm.main).get('extensionRPCs', [])
    groups = {}
    for name in sorted(extensions):
        prefix = '.'.join(name.split('.')[:2])
        groups.setdefault(prefix, []).append(name.split('.', 2)[-1])
    for prefix, names in groups.items():
        print(f'{prefix}（{len(names)}）：' + ', '.join(names))
    if not any(n.startswith('ext.flutter.') for n in extensions):
        print('没有 ext.flutter.* 扩展：不是 Flutter 程序，或是 release 包。')


DUMPS = {
    'widgets': 'ext.flutter.debugDumpApp',
    'render': 'ext.flutter.debugDumpRenderTree',
    'layers': 'ext.flutter.debugDumpLayerTree',
    'semantics': 'ext.flutter.debugDumpSemanticsTreeInTraversalOrder',
    'focus': 'ext.flutter.debugDumpFocusTree',
}


def cmd_dump(vm, args):
    kind = args[0] if args else 'widgets'
    if kind not in DUMPS:
        raise SystemExit(f'dump 只支持：{", ".join(DUMPS)}')
    print(vm.ext(DUMPS[kind]).get('data', ''))


def cmd_http(vm, args):
    action = args[0] if args else 'list'
    if action in ('on', 'off'):
        vm.ext('ext.dart.io.httpEnableTimelineLogging', enabled='true' if action == 'on' else 'false')
        print(f'HTTP 请求记录已{"打开" if action == "on" else "关闭"}')
    elif action == 'clear':
        vm.ext('ext.dart.io.clearHttpProfile')
        print('已清空')
    elif action == 'list':
        enabled = vm.ext('ext.dart.io.httpEnableTimelineLogging').get('enabled')
        requests = vm.ext('ext.dart.io.getHttpProfile').get('requests', [])
        if not enabled:
            print('提示：记录没有打开，先运行 `http on`，再触发请求。')
        if '--all' not in args:
            requests = requests[-50:]
        for r in sorted(requests, key=lambda r: r.get('startTime', 0)):
            response = r.get('response') or {}
            end = r.get('endTime') or response.get('endTime')
            duration = f'{(end - r["startTime"]) / 1000:7.0f} ms' if end else '  进行中  '
            status = response.get('statusCode', (r.get('request') or {}).get('error') and '错误' or '-')
            size = response.get('contentLength', -1)
            stamp = time.strftime('%H:%M:%S', time.localtime(r['startTime'] / 1e6))
            # 分块传输或压缩时没有 Content-Length，显示 ?；实际字节数用 `http show` 看。
            print(f'{stamp} {r["method"]:6} {str(status):>4} {duration} {size if size >= 0 else "?":>8} B  '
                  f'{r["uri"][:110]}  [id {r["id"]}]')
        print(f'共 {len(requests)} 条')
    elif action == 'show':
        if len(args) < 2:
            raise SystemExit('用法：http show <id> [--max 字节数]')
        limit = int(args[args.index('--max') + 1]) if '--max' in args else 4000
        r = vm.ext('ext.dart.io.getHttpProfileRequest', id=args[1])
        print(f'{r["method"]} {r["uri"]}')
        for side in ('request', 'response'):
            part = r.get(side) or {}
            print(f'--- {"请求" if side == "request" else "响应"}'
                  + (f'  状态 {part["statusCode"]}' if 'statusCode' in part else '')
                  + (f'  错误 {part["error"]}' if part.get('error') else ''))
            for key, values in (part.get('headers') or {}).items():
                print(f'  {key}: {", ".join(values) if isinstance(values, list) else values}')
            body = bytes(r.get(f'{side}Body') or [])
            if body:
                text = body[:limit].decode('utf-8', errors='replace')
                print(f'  正文（{len(body)} 字节{"，已截断" if len(body) > limit else ""}）：\n{text}')
        for event in r.get('events', []):
            print(f'  事件 {event.get("event")}  {event.get("timestamp")}')
    else:
        raise SystemExit('http 子命令：on | off | clear | list | show <id>')


def cmd_socket(vm, args):
    action = args[0] if args else 'list'
    if action in ('on', 'off'):
        vm.ext('ext.dart.io.socketProfilingEnabled', enabled='true' if action == 'on' else 'false')
        print(f'socket 统计已{"打开" if action == "on" else "关闭"}')
    elif action == 'clear':
        vm.ext('ext.dart.io.clearSocketProfile')
        print('已清空')
    elif action == 'list':
        sockets = vm.ext('ext.dart.io.getSocketProfile').get('sockets', [])
        for s in sockets:
            print(f'{s.get("address")}:{s.get("port")}  {s.get("socketType", "")}  '
                  f'读 {s.get("readBytes", 0)} B  写 {s.get("writeBytes", 0)} B'
                  + ('  已关闭' if s.get('endTime') else ''))
        print(f'共 {len(sockets)} 个' + ('（只记录打开统计之后新建的连接）' if not sockets else ''))
    else:
        raise SystemExit('socket 子命令：on | off | clear | list')


def cmd_eval(vm, args):
    if not args:
        raise SystemExit("用法：eval '<Dart 表达式>'")
    isolate = vm.call('getIsolate', isolateId=vm.main)
    library = isolate['rootLib']['id']
    result = vm.call('evaluate', isolateId=vm.main, targetId=library, expression=args[0])
    if result.get('type') == '@Error':
        raise SystemExit(result.get('message', result))
    print(result.get('valueAsString', json.dumps(result, ensure_ascii=False)[:400]))


def main():
    if len(sys.argv) < 3 or sys.argv[2] in ('-h', '--help'):
        print(__doc__)
        sys.exit(0 if len(sys.argv) >= 3 else 1)
    vm = Vm(sys.argv[1])
    commands = {'info': cmd_info, 'dump': cmd_dump, 'http': cmd_http, 'socket': cmd_socket, 'eval': cmd_eval}
    if sys.argv[2] not in commands:
        raise SystemExit(f'未知子命令 {sys.argv[2]}，可用：{", ".join(commands)}')
    commands[sys.argv[2]](vm, sys.argv[3:])


if __name__ == '__main__':
    main()
