---
name: flutter-cli-debug
description: 在终端里用 flutter CLI、adb 和 VM service 调试正在运行的 Flutter App 时使用：找出有没有程序在跑、连上别人启动的会话、热重载 / 热重启（包括 flutter run 跑在用户终端里的情况）、看控制台日志、看 HTTP 请求和 WebSocket 流量、导出 widget 树、截图和模拟点击、多设备时选对设备，以及在真机上操作的安全规矩。没有 IDE、需要从命令行观察或操作 App 时使用。
date: 2026-12-17 18:00:00
tags: [Flutter, 调试, CLI, adb]
categories: 工具
---

# 用命令行调试 Flutter App

没有 IDE 时，大部分调试操作都能通过三样东西完成：`flutter` 命令、`adb`（Android）、App 的 VM service（一个本机 HTTP 地址）。本 skill 附带两个脚本：

- `scripts/sessions.sh [包名]`：列出本机在跑的 `flutter run` / `flutter attach` 会话、VM service 地址，以及设备上 App 是否在运行。只读。
- `scripts/flutter_debug.py <VM 地址> <子命令>`：导出 widget 树、查看 HTTP 请求和 socket 流量、执行表达式。debug 和 profile 包都能用，release 包没有 VM service。

## 先看清现场，再动手

很多时候 App 已经在跑：可能是用户在自己终端里 `flutter run` 起的，也可能是别的会话起的。直接再起一个，会覆盖设备上的安装、打断对方的会话。

```bash
scripts/sessions.sh com.example.app
```

输出分三部分：

- **会话**：`flutter run` / `attach` 进程的 PID、模式（debug / profile / release）、设备、工作目录。热重载信号就发给这个 PID。
- **VM service**：DDS 进程的 `--vm-service-uri`，可以直接用 HTTP 访问。标成“残留”的，说明它的 `flutter run` 已经退出，地址多半已经失效。
- **设备**：每台 adb 设备上这个包是否在运行。

判断：

| 情况 | 怎么办 |
|---|---|
| 有会话，且是用户的（目录、终端不是你起的） | 不要另起；需要重载、重启时先问用户，或请用户在自己终端里按 `r` / `R` |
| 有会话，是你自己起的 | 直接用 |
| 没有会话，但设备上 App 在跑（debug / profile 包） | `flutter attach -d <设备>` 接上 |
| 都没有 | 征得同意后自己启动（见下文） |

## 自己启动

```bash
flutter devices                                  # 先列设备，拿到 id
flutter run -d <设备id> --pid-file /tmp/app.pid > /tmp/app-run.log 2>&1 &
```

- 后台运行时把输出写进日志，用 `--pid-file` 记下 PID。等日志里出现 `VM Service` 那一行再操作：首次构建可能要几分钟，不要反复轮询，按合理间隔查看一次日志即可。
- 项目如果靠 `--dart-define` 或 `--dart-define-from-file` 注入配置（接口地址、密钥），一定要带上，否则 App 起来功能不全。看项目里的 Makefile 或脚本是怎么启动的，照着做。
- 模式：调试用默认的 debug；测性能用 `--profile`；release 包不能连 VM service。
- **会覆盖设备上的安装。** 换模式，或者和设备上已有的包不同时，可能卸载重装，清掉登录态等 App 数据。在用户的设备上操作前先说清楚。

停止：

- 向 `flutter run` 进程发 SIGINT / SIGTERM：工具退出，**同时停止设备上的 App**；用 `flutter attach` 接上的会话退出时，App 会留在设备上继续运行。
- 用 `pgrep` 找 PID 时，要排除自己：命令行里正好带有匹配字符串的 shell 也会被匹配到。可以看 `/proc/<pid>/cmdline` 的第一个参数，确认是 `dart` / `dartvm`；或者直接用 `--pid-file` 记下的 PID。不要用 `pkill -f`，它可能把执行它的 shell 一起杀掉。

## 热重载 / 热重启

- `flutter run` 在交互终端里：按 `r` 热重载，`R` 热重启，`q` 退出。
- 没有交互终端（后台运行，或在用户终端里）：给 `flutter_tools` 进程发信号。
  - `kill -USR1 <PID>`：热重载；`kill -USR2 <PID>`：热重启。
  - PID 取 `sessions.sh` 列出的会话 PID，或 `--pid-file` 写出的文件。发给外层的 `make`、shell 没有用。
  - 只有 debug 模式支持；profile / release 包需要重新构建。
- 不能绕过 `flutter run` 直接通过 VM service 重载：改过的代码要由 flutter_tools 编译后再推到设备上。
- 确认结果：
  - 自己起的会话：看日志里的 `Reloaded … libraries` / `Restarted application`，或编译错误；
  - 用户终端里的会话：输出在用户那里，你看不到。截图确认界面变了，并请用户留意终端里有没有报错。
- 热重载不生效的情况：改了 `main()`、`initState`、全局变量或静态字段的初始值、枚举、泛型类型，要用热重启；改了原生代码、资源、`pubspec.yaml`、`--dart-define`，要重新 `flutter run`。

## 控制台日志

- **自己起的会话**：`print`、`debugPrint`、未捕获的异常和 Flutter 错误都在 `/tmp/app-run.log` 里，可以 `tail -f` 或按关键字搜索。
- **别人起的会话**：
  - `flutter logs -d <设备id>`：只看这个设备上 Flutter 的输出；
  - Android：`adb logcat -s flutter`。要看原生层就去掉 `-s`，按包的进程过滤：`adb logcat --pid=$(adb shell pidof <包名>)`；
  - iOS 真机：`flutter logs` 或 macOS 的“控制台”App；iOS 模拟器：`xcrun simctl spawn booted log stream`。
- release 包里 `debugPrint` 默认不输出，排查线上问题依赖项目自己的日志或崩溃上报。
- App 里的 WebView 页面的 `console.log` 不在这里：Android 用 `chrome://inspect`（App 需要开启 WebView 调试），iOS 用 Safari 的“开发”菜单（WebView 需要设置为可检查）。

## 网络请求

```bash
scripts/flutter_debug.py <VM 地址> http on       # 先打开记录，之后的请求才会被记下
#   ……在 App 里触发请求……
scripts/flutter_debug.py <VM 地址> http list     # 方法、状态码、耗时、大小、地址、id
scripts/flutter_debug.py <VM 地址> http show <id>   # 请求头、响应头、请求体和响应体、各阶段时间
scripts/flutter_debug.py <VM 地址> http off
```

- 只能看到走 `dart:io` `HttpClient` 的请求：`package:http` 默认的 `IOClient`、Dio 默认都是。用 `cronet_http`、`cupertino_http` 等原生网络库，或在原生代码里发的请求，这里看不到。
- 分块传输或压缩的响应没有 Content-Length，列表里大小显示 `?`，实际内容用 `http show` 看。
- WebSocket 和其他长连接：`socket on` → `socket list` 看每个连接的读写字节数。**只记录打开统计之后新建的连接**：已经连上的长连接，要先打开统计，再让 App 重连（例如切到后台再回来、切换账号或交易对）。看不到消息内容，只能看流量。
- 消息内容、原生层流量、WebView 流量：用系统代理（mitmproxy、Charles）抓包，需要在设备上装证书并让 App 信任；用完记得撤掉代理和证书。WebView 的请求也可以在 `chrome://inspect` 的 Network 面板里看。
- 响应里可能有令牌、个人信息。只在本机查看，不要贴到外部服务或提交里。

## 看界面和状态

- `flutter_debug.py <VM 地址> dump widgets`：完整的 widget 树。`dump render` / `layers` / `semantics` / `focus` 分别导出渲染树、图层树、语义树、焦点树。debug 和 profile 包都可用。输出很长，先存成文件，再搜索关键 widget。
- `flutter_debug.py <VM 地址> info`：列出所有可用的服务扩展，比如 `ext.flutter.debugPaint`（显示布局边界，仅 debug）、`ext.flutter.showPerformanceOverlay`。开关类扩展用 `enabled=true/false` 调用，用完要关掉。
- `flutter_debug.py <VM 地址> eval '<表达式>'`：在根库里求值，可以读顶层变量。它会执行代码，可能改变 App 状态，只做只读查询，除非用户同意。

## 截图和模拟操作

- 截图：
  - Android：`adb exec-out screencap -p > shot.png`；
  - iOS 模拟器：`xcrun simctl io booted screenshot shot.png`；
  - 也可以用 `flutter screenshot -d <设备id>`。
- 点击、滑动：`adb shell input tap X Y`；`adb shell input swipe X1 Y1 X2 Y2 300`；长按拖动用 `adb shell input motionevent DOWN X Y`，再发若干 `MOVE X Y`，最后 `UP X Y`。
- 坐标是设备物理像素（`adb shell wm size`）。截图被缩小显示时，要按比例换算回去。

## 多设备

- `flutter` 命令用 `-d <设备id>` 指定设备。
- 原生命令：`adb -s <序列号>`，或者 `export ANDROID_SERIAL=<序列号>`。连着两台以上设备（包括突然冒出来的模拟器）时，不指定的 adb 命令会全部报 `more than one device/emulator`，脚本表面上跑完了，其实什么都没做。

## 在真机上操作的规矩

- 设备上可能是用户自己的账号和真实数据（甚至真实资金）。每次只做一个操作，然后截图确认结果，再决定下一步；不要写盲点的循环脚本。不点下单、转账、删除这类不可撤销的按钮，除非用户明确要求。
- 设备可能被别的会话同时使用。发现 App 在你不知情的情况下被重装、界面跳到别处时，先停下来问。
- 用完恢复原状：停掉自己起的 `flutter run`；装过测试包的，告诉用户需要重新安装开发包、重新登录。
