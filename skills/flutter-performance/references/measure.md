# 测量方法与读数陷阱

## 拿到 VM service 地址

- 自己用 `flutter run --profile -d <设备> > run.log` 启动：`scripts/find_vm_uri.sh run.log`。
- App 是用户在自己终端里起的：`flutter run` 打印的 DDS 地址带鉴权码，拿不到也没关系。DDS 进程的启动参数 `--vm-service-uri=` 就是设备端原始地址（端口已转发到本机），直接运行 `scripts/find_vm_uri.sh` 即可。
- 地址里的令牌只在本机使用，不要贴到外部服务或提交里。
- 项目如果靠 `--dart-define` 注入配置，profile 构建同样要带上，否则 App 起来后功能不全，测出来的不是真实场景。

## VM service 常用接口（HTTP GET，参数放在查询串里）

- `getVM`：拿到 isolate 列表，主 isolate 名为 `main`。
- `clearCpuSamples` → 等待 → `getCpuSamples?isolateId=…&timeOriginMicros=…&timeExtentMicros=…`：函数级 CPU 采样，`getVMTimelineMicros` 提供时间范围。
- `setVMTimelineFlags?recordedStreams=[Dart,Embedder,GC]` → `clearVMTimeline` → 等待 → `getVMTimeline`：时间线。`Dart` 流里有 BUILD / LAYOUT / PAINT，`Embedder` 流里有 `Animator::BeginFrame`、raster 绘制，`GC` 流里是垃圾回收。
- `ext.flutter.profileWidgetBuilds` / `profileRenderObjectLayouts` / `profileRenderObjectPaints`（参数 `enabled=true/false`）：打开后时间线里每个 widget、render object 都有自己的事件。用完一定关掉。

## 子命令怎么选

| 想回答的问题 | 子命令 |
|---|---|
| 到底卡不卡、改完好了多少 | `frames`（不插桩） |
| 哪个函数最费 CPU | `cpu --only package:<包名>` |
| 哪个 widget 在频繁重建、自身耗时多少 | `widgets` |
| 最慢那一帧里时间花在哪 | `heavy-frame --phase BUILD,LAYOUT`，再用 `--root` 缩到具体 widget |
| 一帧里谁在“自己”花时间 | `heavy-frame --by-name`，`--median` 看典型帧 |
| 闲置时为什么还在出帧 | `presence` |
| 为什么一个小改动导致整页重画 | `repaint-sources`、`heavy-frame --phase PAINT --median` |
| raster 线程为什么忙 | `savelayer`，检查 Opacity、ColorFilter、ShaderMask、clip |

所有子命令都支持 `--action '<shell 命令>'`，在窗口开始 0.5 秒后执行，比如一串 `adb shell input swipe`，用来在测量窗口里复现操作。

## 线程怎么认

- 新版 Flutter（3.29 起）在 Android 上把 Dart UI 合并到 platform 线程，线程名是包名被截断后的样子；老版本是 `1.ui`。
- `1.raster`：raster 线程。持续偏高时，先查 saveLayer 和大面积重绘。
- `sandboxed_process` 进程：WebView 渲染进程，它的主线程叫 `CrRendererMain`。
- 设备上残留的旧 WebView 渲染进程，内存只有几十 KB、CPU 为 0，可以忽略。

## 读数陷阱

- **LayoutBuilder 的归属。** Flutter 3.27 起，`LayoutBuilder` 下面的脏 widget 在布局阶段重建。采样会显示大量时间在“某个 LayoutBuilder 整棵子树重建”，看起来像整页在重建，实际只是挂在它下面的某个小组件在重建。用 `heavy-frame` 往下钻，看具体是谁。
- **插桩放大。** 插桩下同一帧可能慢 2 到 3 倍，名字越多放大越多。插桩结果只做相对比较。
- **数据源活跃度。** 行情、推送这类数据源一会儿多一会儿少：同一场景一次 15 秒 400 帧，另一次 20 秒只有 37 帧。跨轮比较总 CPU 只能作参考，以每帧 p90、超过 16ms 的帧数为准，或按“每次更新的耗时”比较。
- **PAINT 的范围。** 时间线里 PAINT 下出现 `RenderViewport`，说明这一帧整个滚动视口都重画了。要么是某个没有重绘边界的子节点脏了，要么是视口本身在滚动。
- **小数字不一定小。** 每秒十几毫秒的 UI 线程开销不会造成明显掉帧，但会持续耗电。先解决造成超过 16ms 帧的问题，再看总量。
- **刷新率。** 高刷屏的帧预算是 8 到 11ms。和设计稿或别的设备比较时，统一按 16ms 统计，或者在设置里把刷新率固定，并记录当时的设置。
- **证明“确实被测到了”。** 写完断言，临时去掉优化，同一个测试必须失败。否则测试可能根本没走到要验证的路径。

## 对照参考实现

给用户列“改不改动画、降不降频率”这类选项之前，如果有参考产品（同一产品的 Web 版、竞品网页），先看它是怎么做的，把结论连同证据附在选项旁边。

- **数据频率。** 用无头 Chrome（`--headless=new --remote-debugging-port=<端口>`）打开公开页面，通过 DevTools 协议启用 `Network`，监听三类事件：
  - `Network.webSocketCreated`：连了哪些地址；
  - `Network.webSocketFrameSent`：订阅了哪些流（流名里常带频率，例如 `xxx@depth@500ms`）；
  - `Network.webSocketFrameReceived`：按流统计消息数和间隔中位数。
- **动效。** 用 `Runtime.evaluate` 在页面里读目标元素的 `getComputedStyle`：`transition`、`animation`、`transform`；再用 `MutationObserver` 统计一段时间内目标区域的更新批次和间隔。
- **坑。**
  - 调试端口让系统分配空闲端口：固定端口可能被别的浏览器（例如 Firefox 的远程调试）占着，会连错对象。
  - 用临时浏览器配置，结束后删除；只访问公开页面，不登录、不点击、不输入。
  - 类名常被压缩或被多个样式表覆盖，要看计算后的样式，不要按类名猜。
  - 结果带上日期；交易类数据在行情清淡时明显变慢，样本不够就换个时段再测。
