---
name: flutter-performance
description: 排查和优化 Flutter App 的卡顿、掉帧、CPU 高、耗电或页面慢时使用；覆盖真机 profile 包测量、VM service 采样与按 widget 拆分耗时、同脚本 A/B 对比，以及已验证有效的优化套路（出屏不重建、精确监听、动画只改绘制、重绘边界、去掉 saveLayer）。用户说“卡”“掉帧”“性能优化”“耗电”，或要证明某个性能改动有效时使用。
---

# Flutter 性能排查与优化

核心原则：**先测清楚哪里花了时间，再动手；改完用同一套脚本证明变好了。** 凭感觉改，经常改在不是瓶颈的地方。

## 何时使用

- 用户反馈某个页面卡、掉帧、发热、耗电，或要求“优化一下性能”。
- 准备提交性能相关的改动，需要给出改前改后的数据。
- 页面里嵌了 WebView、图表、实时行情这类持续刷新的内容（WebView 部分另见 `embedded-webview`）。

## 步骤

1. **先确认测试条件。** 不要用 debug 包判断卡不卡：debug 下 Dart 是 JIT 加调试检查，耗时被放大好几倍，而原生部分（WebView、GPU）几乎不受影响，比例会失真，容易把方向带偏。测量用 profile 包，体验以 release 为准。用户说的“卡”常来自 debug 包，先问清楚。
2. **征得同意再上真机。** 装 profile 包会覆盖设备上的 App，清掉登录态；设备可能被其他会话共用、可能有真实资金。先说明影响，用户同意后再装；之后提醒用户怎么恢复原来的调试会话。
3. **定义场景和指标。** 把要测的情况写成可重复的脚本：闲置、滚动、切页签、长按拖动等，每个场景 15 秒左右，用 `adb shell input tap/swipe/motionevent` 驱动。每个场景记录：UI 帧和 BUILD / LAYOUT / PAINT 的 p50、p90，超过 16ms 的帧数，进程和线程 CPU。
4. **粗分：按进程和线程看 CPU。** `scripts/android_cpu.sh <包名> 15`。分清是 Dart UI 线程、raster 线程，还是 WebView 渲染进程在忙，决定下一步往哪查。
5. **细分：连 VM service 拆耗时。** 用 `scripts/find_vm_uri.sh` 拿地址，再用 `scripts/flutter_vm.py`：
   - `frames 15`：不插桩的帧耗时，要汇报的数字从这里来；
   - `cpu 15 --only package:<包名>`：项目代码里哪个函数最耗时；
   - `widgets 15`、`heavy-frame 15 --root <Widget名>`：哪个 widget 在重建、一帧里时间花在哪；
   - `presence 15`：闲置时是什么在持续触发新帧；
   - `repaint-sources 15`：整页重画是谁引起的；`savelayer 15`：哪些 render object 发起了 saveLayer。
   用法和读数陷阱见 `references/measure.md`。
6. **对症修改。** 先套用 `references/fix-patterns.md` 里的套路，一次只改一类问题，改动要能对应到上一步找到的耗时。
7. **同脚本 A/B。** 基线包和改后包跑同一套脚本，比较每帧的 p90 和超过 16ms 的帧数。基线用独立的 `git worktree` 打包，不要在共享工作区里 stash（见 `shared-git-worktree`）。数据源本身在变化（行情、推送）时，总量只能作参考，要看每帧耗时，或按事件数归一化。
8. **补测试，并证明测试有效。** 给行为加 widget 测试（例如“出屏时不刷新、回到屏幕显示最新”）。然后临时去掉优化再跑一次，测试必须失败；恢复后确认改动确实还原了。

## 校验

- 改前改后的数据来自同一台设备、同一套脚本、同为 profile 包，并写明测量时的条件（数据源是否活跃、帧数）。
- 格式化、静态分析、相关单元测试和 widget 测试通过。
- 换组件结构的改动，额外核对尺寸和点击区域没变（见 `references/fix-patterns.md` 的“结构替换”一节）。

## 注意

- 插桩模式（`widgets`、`heavy-frame`、`presence`）会把耗时放大很多，只用来找“是谁”，不要把插桩下的毫秒数当结论。
- 只谈重建次数、出帧次数时，debug 包的数据也可用；谈耗时一律用 profile 包。
- 想测得更严，用低端真机跑 profile 包，而不是靠 debug 模式的放大。
- 测完把设备恢复原状：停掉自己起的 `flutter run`，告诉用户需要重新安装开发包。
