#!/usr/bin/env python3
"""通过 VM service 的 HTTP 接口测量正在运行的 Flutter App（profile 或 debug 包）。

用法：flutter_vm.py <vm-service-http-uri> <子命令> <秒数> [选项]

URI 取 `flutter run` 打印的 http://127.0.0.1:端口/令牌=/；拿不到时用
find_vm_uri.sh 从 DDS 进程参数里取。只读：只在你操作 App 期间记录 CPU 采样和
时间线，不改任何状态。

子命令
  frames           不插桩：UI / BUILD / LAYOUT / PAINT / raster 每帧耗时分位数、
                   超过 16 / 33ms 的帧数、GC，以及最慢几帧的嵌套耗时
  cpu              主 isolate 的 CPU 采样：包含 / 独占耗时最多的函数
                   （--only package:你的包名 只看项目代码）
  widgets          插桩：每个 widget / render object 的自身耗时
  heavy-frame      插桩：最慢（或中位）阶段的调用树
  presence         插桩：每个名字出现在多少帧里，找“闲置时谁在一直出帧”
  repaint-sources  绘制到 --paint-root（默认 RenderViewport）的帧里，
                   同一帧重建了哪些项目自己的 widget
  savelayer        saveLayer 由哪些 render object 发起，以及 raster 耗时

插桩会放大绝对耗时，插桩结果只能互相比较；要汇报的数字用 frames。
"""
import argparse, collections, json, os, re, subprocess, sys, time, urllib.parse, urllib.request

PHASES = ('BUILD', 'LAYOUT', 'PAINT')
FRAMEWORK_SPANS = set(PHASES) | {'COMPOSITING', 'FINALIZE TREE', 'POST_FRAME', 'LAYOUT (root)',
                                 'PAINT (root)', 'UPDATING COMPOSITING BITS (root)', 'SEMANTICS',
                                 'Animator::BeginFrame'}
WIDGET_EXT = 'ext.flutter.profileWidgetBuilds'
LAYOUT_EXT = 'ext.flutter.profileRenderObjectLayouts'
PAINT_EXT = 'ext.flutter.profileRenderObjectPaints'


class Vm:
    def __init__(self, uri):
        self.base = uri.rstrip('/') + '/'
        self._main = None

    def call(self, method, **params):
        url = self.base + method + ('?' + urllib.parse.urlencode(params) if params else '')
        with urllib.request.urlopen(url, timeout=120) as response:
            body = json.load(response)
        if 'error' in body:
            raise SystemExit(f'{method}: {body["error"]}')
        return body['result']

    @property
    def main(self):
        if self._main is None:
            isolates = self.call('getVM')['isolates']
            self._main = next((i for i in isolates if i['name'] == 'main'), isolates[0])['id']
        return self._main

    def record(self, seconds, streams, extensions=(), action=None):
        """记录窗口期内的时间线事件；开始 0.5 秒后在后台执行 shell 命令 `action`。"""
        for extension in extensions:
            self.call(extension, isolateId=self.main, enabled='true')
        try:
            self.call('setVMTimelineFlags', recordedStreams='[' + ','.join(streams) + ']')
            self.call('clearVMTimeline')
            time.sleep(0.5)
            process = subprocess.Popen(action, shell=True) if action else None
            time.sleep(seconds)
            if process:
                process.wait()
            return self.call('getVMTimeline')['traceEvents']
        finally:
            self.call('setVMTimelineFlags', recordedStreams='[]')
            for extension in extensions:
                self.call(extension, isolateId=self.main, enabled='false')


def spans(events):
    """把 B/E 成对事件和 X 事件转成 (名字, 开始, 结束, 线程, 深度)，单位微秒。"""
    result, stacks = [], collections.defaultdict(list)
    for event in sorted((e for e in events if e.get('ph') in ('B', 'E', 'X')), key=lambda e: e['ts']):
        stack = stacks[event['tid']]
        if event['ph'] == 'X':
            result.append((event['name'], event['ts'], event['ts'] + event.get('dur', 0), event['tid'], len(stack)))
        elif event['ph'] == 'B':
            stack.append((event['name'], event['ts']))
        elif stack:
            name, start = stack.pop()
            result.append((name, start, event['ts'], event['tid'], len(stack)))
    return result


def frames_of(events, start_name='Animator::BeginFrame'):
    """按帧切分 B/E 事件，每帧是 (名字, 当时的调用栈) 列表。以 `start_name`
    作为一帧的开始；时间线里没有它时，以顶层 BUILD 作为开始。"""
    names = {e.get('name') for e in events}
    start_name = start_name if start_name in names else 'BUILD'
    frames, stacks, current = [], collections.defaultdict(list), None
    for event in sorted((e for e in events if e.get('ph') in ('B', 'E')), key=lambda e: e['ts']):
        stack = stacks[event['tid']]
        if event['ph'] == 'B':
            if event['name'] == start_name and (start_name != 'BUILD' or not stack):
                current = {'names': []}
                frames.append(current)
            if current is not None:
                current['names'].append((event['name'], tuple(stack)))
            stack.append(event['name'])
        elif stack:
            stack.pop()
    return frames


def pct(values, p):
    return values[min(len(values) - 1, int(len(values) * p))] if values else 0.0


def cmd_frames(vm, args):
    events = vm.record(args.seconds, ('Dart', 'Embedder', 'GC'), action=args.action)
    all_spans = spans(events)

    def summary(label, names):
        durations = sorted((s[2] - s[1]) / 1000 for s in all_spans if s[0] in names)
        print(f'{label:7} n={len(durations):4}  p50={pct(durations, .5):5.1f}  p90={pct(durations, .9):5.1f}  '
              f'max={durations[-1] if durations else 0:6.1f} ms  >16ms={sum(d > 16 for d in durations):3}  '
              f'>33ms={sum(d > 33 for d in durations):3}')

    print(f'窗口 {args.seconds:.0f} 秒（未插桩）')
    summary('UI', ('Animator::BeginFrame',))
    for phase in PHASES:
        summary(phase, (phase,))
    raster = next((n for n in ('GPURasterizer::Draw', 'Rasterizer::DoDraw', 'Rasterizer::Draw')
                   if any(s[0] == n for s in all_spans)), None)
    if raster:
        summary('raster', (raster,))
    gc = [(s[2] - s[1]) / 1000 for s in all_spans if s[0].startswith(
        ('CollectNewGeneration', 'CollectOldGeneration', 'Scavenge', 'MarkSweep', 'StartConcurrentMark'))]
    print(f'GC      n={len(gc)} total={sum(gc):.1f} ms max={max(gc, default=0):.1f} ms')
    slow = sorted((s for s in all_spans if s[0] == 'Animator::BeginFrame'), key=lambda s: s[2] - s[1])
    for name, start, end, tid, depth in slow[-args.slow:]:
        if end - start < 8000:
            continue
        print(f'--- 慢帧 {(end - start) / 1000:.1f} ms')
        for n, s, e, t, d in sorted(all_spans, key=lambda x: (x[1], -x[2])):
            if t == tid and s >= start and e <= end and e - s >= 2000 and n != name:
                print(f'  {"  " * max(0, d - depth - 1)}{(e - s) / 1000:6.1f}  {n}')


def function_name(function):
    inner = function.get('function', {})
    label = inner.get('name', '?')
    owner = inner.get('owner', {})
    if owner.get('type') in ('@Class', 'Class'):
        label = f'{owner.get("name", "")}.{label}'
    uri = inner.get('location', {}).get('script', {}).get('uri', '')
    return f'{label}  [{uri}]'


def cmd_cpu(vm, args):
    vm.call('clearCpuSamples', isolateId=vm.main)
    start = vm.call('getVMTimelineMicros')['timestamp']
    time.sleep(args.seconds)
    end = vm.call('getVMTimelineMicros')['timestamp']
    result = vm.call('getCpuSamples', isolateId=vm.main, timeOriginMicros=start, timeExtentMicros=end - start)
    names = [function_name(f) for f in result['functions']]
    inclusive, exclusive = collections.Counter(), collections.Counter()
    for sample in result['samples']:
        stack = sample.get('stack', [])
        if stack:
            exclusive[stack[0]] += 1
        for index in set(stack):
            inclusive[index] += 1
    count = len(result['samples']) or 1
    busy = len(result['samples']) * result.get('samplePeriod', 1000) / 1e6 / args.seconds * 100
    print(f'{args.seconds:.0f} 秒内 {len(result["samples"])} 个采样（约占一个核的 {busy:.0f}%）')
    for title, counter in (('inclusive', inclusive), ('exclusive', exclusive)):
        print(f'--- {"包含" if title == "inclusive" else "独占"}耗时最多' + (f'（只看含 {args.only!r} 的）' if args.only else ''))
        rows = [(i, h) for i, h in counter.most_common() if args.only in names[i]][:args.top]
        for index, hits in rows:
            print(f'{hits / count * 100:5.1f}% {hits:6d}  {names[index][:160]}')


def instrumented(vm, args, paints=True, layouts=True):
    extensions = [WIDGET_EXT] + ([LAYOUT_EXT] if layouts else []) + ([PAINT_EXT] if paints else [])
    return vm.record(args.seconds, ('Dart', 'Embedder'), extensions, action=args.action)


def cmd_widgets(vm, args):
    all_spans = spans(instrumented(vm, args))
    children = collections.defaultdict(int)
    by_parent = {}
    totals, own, counts = collections.Counter(), collections.Counter(), collections.Counter()
    ordered = sorted(all_spans, key=lambda s: (s[3], s[1], -s[2]))
    stack = []
    for name, start, end, tid, depth in ordered:
        while stack and (stack[-1][3] != tid or stack[-1][2] <= start):
            stack.pop()
        if stack:
            children[id(stack[-1])] += end - start
        item = (name, start, end, tid)
        stack.append(item)
        by_parent[id(item)] = item
    for item_id, item in by_parent.items():
        name, start, end, _ = item
        totals[name] += end - start
        own[name] += (end - start) - children.get(item_id, 0)
        counts[name] += 1
    print(f'{args.seconds:.0f} 秒，已插桩；各阶段合计：' + '，'.join(
        f'{p} {totals[p] / 1000:.0f} ms ({counts[p]})' for p in PHASES if counts[p]))
    for name, value in own.most_common(args.top):
        print(f'{value / 1000:8.1f} ms {counts[name]:6d}x  {name}')


def cmd_heavy_frame(vm, args):
    all_spans = spans(instrumented(vm, args))
    for phase in args.phase.split(','):
        phases = sorted((s for s in all_spans if s[0] == phase), key=lambda s: s[2] - s[1])
        if not phases:
            continue
        pick = phases[len(phases) // 2] if args.median else phases[-1]
        _, start, end, tid, depth = pick
        inside = [s for s in all_spans if s[3] == tid and s[1] >= start and s[2] <= end and s[4] > depth]
        if args.root:
            found = [s for s in inside if s[0] == args.root]
            if found:
                _, start, end, tid, depth = found[0]
                inside = [s for s in all_spans if s[3] == tid and s[1] >= start and s[2] <= end and s[4] > depth]
        print(f'=== {"median" if args.median else "slowest"} {phase}: {(pick[2] - pick[1]) / 1000:.1f} ms'
              + (f' (subtree of {args.root})' if args.root else ''))
        if args.by_name:
            own = collections.Counter()
            for name, s, e, t, d in inside:
                child = sum(e2 - s2 for n2, s2, e2, t2, d2 in inside if d2 == d + 1 and s2 >= s and e2 <= e)
                own[name] += (e - s) - child
            for name, value in own.most_common(args.lines):
                print(f'{value / 1000:6.1f} ms self  {name}')
            continue
        shown = 0
        for name, s, e, t, d in sorted(inside, key=lambda x: (x[1], -x[2])):
            if d - depth <= args.depth and (e - s) >= args.min_ms * 1000 and shown < args.lines:
                print(f'{"  " * (d - depth - 1)}{(e - s) / 1000:6.1f} ms  {name}')
                shown += 1


def cmd_presence(vm, args):
    frames = frames_of(instrumented(vm, args))
    counter = collections.Counter()
    for frame in frames:
        counter.update({name for name, _ in frame['names'] if name not in FRAMEWORK_SPANS})
    print(f'{args.seconds:.0f} 秒内 {len(frames)} 帧；按出现帧数排序')
    for name, count in counter.most_common(args.top):
        print(f'{count:5}  {name}')


def app_classes(directory):
    pattern = re.compile(r'^\s*(?:abstract |final |base |sealed )*class (_?[A-Z]\w*)', re.M)
    found = set()
    for root, _, files in os.walk(directory):
        for file in files:
            if file.endswith('.dart'):
                with open(os.path.join(root, file), encoding='utf-8', errors='ignore') as handle:
                    found.update(pattern.findall(handle.read()))
    return found


def cmd_repaint_sources(vm, args):
    classes = app_classes(args.app_dir)
    frames = frames_of(instrumented(vm, args, layouts=False))
    hits = [f for f in frames if any(n == args.paint_root and 'PAINT' in stack for n, stack in f['names'])]
    print(f'{len(frames)} 帧，其中 {len(hits)} 帧绘制到 {args.paint_root}（从 {args.app_dir} 收集到 {len(classes)} 个项目类）')
    seen = collections.Counter()
    for frame in hits:
        seen.update({n for n, _ in frame['names'] if n in classes})
    for name, count in seen.most_common(args.top):
        print(f'{count:4d}/{len(hits)}  {name}')


def cmd_savelayer(vm, args):
    events = vm.record(args.seconds, ('Dart', 'Embedder'), (PAINT_EXT,), action=args.action)
    painters, raster_parents, draws, stacks = collections.Counter(), collections.Counter(), [], collections.defaultdict(list)
    for event in sorted((e for e in events if e.get('ph') in ('B', 'E')), key=lambda e: e['ts']):
        stack = stacks[event['tid']]
        if event['ph'] == 'B':
            if event['name'] == 'ui.Canvas::saveLayer (Recorded)':
                objects = [n for n, _ in stack if n.startswith(('Render', '_Render'))]
                painters[' > '.join(objects[-3:]) or '?'] += 1
            elif event['name'] == 'Canvas::saveLayer':
                raster_parents[next((n for n, _ in reversed(stack) if n != 'Canvas::saveLayer'), '?')] += 1
            stack.append((event['name'], event['ts']))
        elif stack:
            name, start = stack.pop()
            if name in ('GPURasterizer::Draw', 'Rasterizer::DoDraw'):
                draws.append(event['ts'] - start)
    draws.sort()
    print(f'{len(draws)} 次 raster 绘制，中位 {pct(draws, .5) / 1000:.1f} ms' if draws else '没有记录到 raster 绘制')
    print('--- 发起 saveLayer 的 render object')
    for name, count in painters.most_common(args.top):
        print(f'{count:5d}  {name}')
    print('--- raster 线程上 saveLayer 的父级')
    for name, count in raster_parents.most_common(8):
        print(f'{count:5d}  {name}')


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('uri')
    parser.add_argument('command', choices=['frames', 'cpu', 'widgets', 'heavy-frame', 'presence',
                                            'repaint-sources', 'savelayer'])
    parser.add_argument('seconds', type=float)
    parser.add_argument('--action', help='窗口开始 0.5 秒后执行的 shell 命令，例如 adb 滑动')
    parser.add_argument('--top', type=int, default=25)
    parser.add_argument('--only', default='', help='cpu：只列名字或 URI 含此字符串的函数')
    parser.add_argument('--slow', type=int, default=2, help='frames：展开最慢的几帧')
    parser.add_argument('--phase', default='BUILD,LAYOUT', help='heavy-frame：要看的阶段，逗号分隔')
    parser.add_argument('--root', help='heavy-frame：只打印这个 widget / render object 的子树')
    parser.add_argument('--median', action='store_true', help='heavy-frame：看中位那一帧，不看最慢的')
    parser.add_argument('--by-name', action='store_true', help='heavy-frame：按名字汇总自身耗时，不打印树')
    parser.add_argument('--depth', type=int, default=14)
    parser.add_argument('--min-ms', type=float, default=1.5)
    parser.add_argument('--lines', type=int, default=60)
    parser.add_argument('--paint-root', default='RenderViewport')
    parser.add_argument('--app-dir', default='lib', help='repaint-sources：从这个目录的 Dart 源码里收集项目类名')
    args = parser.parse_args()
    vm = Vm(args.uri)
    {'frames': cmd_frames, 'cpu': cmd_cpu, 'widgets': cmd_widgets, 'heavy-frame': cmd_heavy_frame,
     'presence': cmd_presence, 'repaint-sources': cmd_repaint_sources, 'savelayer': cmd_savelayer}[args.command](vm, args)


if __name__ == '__main__':
    main()
