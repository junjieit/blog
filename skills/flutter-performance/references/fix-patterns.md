# 优化套路

每一条都附有“什么情况下适用”和“要注意的坑”。动手前，先用测量结果确认你的问题属于哪一类。

凡是会改变用户看到的东西（动画、刷新频率、显示内容、交互方式）的方案，都只作为选项连同测得的代价交给用户决定；其余优化都要保证效果和原来一致。

## 一、找出持续出帧的来源

- **怎么找。** 用 `flutter_vm.py presence` 看闲置时哪些名字出现在每一帧里。常见来源：数字滚动或翻牌动画、呼吸灯、脉冲点、循环的加载动画、倒计时、不停刷新的实时数据。
- **怎么汇报。** 对每个来源说明：它是什么、每秒触发多少帧、测得的代价（UI 线程和 raster 线程各占多少 CPU、会不会和手势争抢线程造成掉帧）、用户是否看得到。
- **可选方案，按对可见效果的影响从小到大排：**
  1. 效果不变，换更便宜的实现：只改绘制不改布局、加重绘边界、去掉不必要的离屏图层（见第五节）。
  2. 效果不变，只在看不见时暂停：滚出视口、被遮挡、App 在后台时停掉（见第三节）。
  3. 改变效果：缩短动画、降低频率、改成原地替换数字（配等宽数字 `FontFeature.tabularFigures()` 防止宽度跳动）、去掉动画。这些往往是产品或设计有意为之，只能由用户决定。
- **例外：明显的 bug 可以直接修**，但要告诉用户改了什么。例如数据已经加载完了，骨架屏闪光还在后面播放；或者动画挂在一个已经看不见的组件上。

## 二、减少重建

- **把快变的值放到最小的 widget 里。** 一个大组件监听了整个行情对象，任何字段变化都会导致整块重建。把最新价、倒计时这类每秒都变的值拆成独立的小 widget，由它们自己去监听。
- **只监听用到的字段。** 用 `select` 只取需要的部分。注意比较方式：Riverpod 3 用 `!=` 判断要不要通知。selector 每次返回新对象，等于没有 select。
- **共用一个数据流时，跳过无关更新。** 例如盘口和成交走同一个流：只显示档位的组件不该因为成交更新而重建。写一个有状态的 selector，相关字段没变时返回上一次的同一个对象：

  ```dart
  class DepthSelector {
    AsyncValue<Book>? _last;
    AsyncValue<Book> call(AsyncValue<Book> feed) {
      final last = _last;
      if (last != null && _sameDepth(last, feed)) return last; // 只比较 identical(列表) 和状态字段
      return _last = feed;
    }
  }
  // ref.watch(bookProvider.select(_depth.call));
  ```

  这依赖一个约定：数据层在内容变化时会换成新的列表，而不是原地修改。要把这个约定写在注释里。
- **派生数据按版本缓存，并保持对象不变。** 排序、合并这类派生结果，在源数据没变时返回同一个列表。下游就能用 `identical()` 直接跳过比较，而不必逐项比对。缓存要有明确的失效点：每个写入路径都要让版本号加一。

## 三、看不见就别干活

- **隐藏页签延迟创建。** `Visibility(maintainState: true)` 和 `Offstage` 仍然会布局子树。里面的 WebView、平台视图、重型列表在 App 启动时就会创建。可以改为第一次显示时才构建，之后保活。代价是用户第一次打开这个页签时要等它加载：把节省的内存和启动开销、增加的首次等待时间一起告诉用户，由用户取舍。

  ```dart
  class _LazyTab extends State<LazyTab> {
    late bool _shown = widget.visible;
    @override
    void didUpdateWidget(LazyTab old) { super.didUpdateWidget(old); if (widget.visible) _shown = true; }
    @override
    Widget build(BuildContext context) => !_shown
        ? const SizedBox.shrink()
        : Visibility(visible: widget.visible, maintainState: true, child: widget.child);
  }
  ```

- **滚出视口的组件不重建。** 判断组件的 RenderBox 和所在滚动视口（`Scrollable.maybeOf(context)` 的 render object）有没有交集：
  - 在三个时机检查：滚动时；组件 build 后（上方内容变化也会挪动它）；**不在屏时每一帧结束后**。键盘收起、窗口变大、上方内容变矮都不会改变滚动位置，只靠滚动监听会漏。帧后检查用 `addPostFrameCallback`，不要主动请求新帧。
  - 不在屏时，`build` 里照常监听（保持订阅，避免断流、闪加载态），然后直接返回上次构建的 widget 实例。同一个实例会让 framework 跳过整棵子树。所有监听语句都要写在提前返回之前。
  - 回到屏幕时 `setState` 一次，立刻显示最新数据。
- **被隐藏页签里的监听。** Riverpod 3 会自动暂停 `TickerMode` 为关闭状态（如 `Visibility(maintainState)` 隐藏）的 widget 里的 `ref.watch`，不用自己处理。用其他状态管理方案时，先确认它的行为。
- **只处理看得见的部分。** 比如数据有上千条，界面只显示 13 行：分组、排序、格式化都只做 13 行，并且只监听正在显示的那个数据流。

## 四、让每次更新更便宜

- **绘图坐标用 double。** 条宽、比例、位置这类绘图坐标用 double。金额、数量、校验照常用 Decimal。在 `build` 里做 Decimal 除法（会先求有理数），在中端机上能吃掉一大半构建时间。
- **格式化结果提到循环外面。** 精度、小数位这类每行都一样的值只算一次，不要在每行里重新解析字符串。
- **行组件要简单。** 每次更新都会重建的行，不要放 `ConsumerWidget`、多层 `Stack` / `Positioned` / `Align`；点击回调从父组件传进来，背景条用 `CustomPaint` 画。
- **文本有固定成本。** 在中端机上，每个变化的数字重新排版约 0.3ms。一次更新几十个数字就是几十毫秒，这是逐个文本渲染的固有成本。到了这一步，剩下的手段（减少显示的行数、降低刷新频率、合并多次更新）都会改变用户看到的内容：把“每次更新耗时多少、多久更新一次”告诉用户，由用户决定是否接受。
- **大数据解析、签名等重计算放到 isolate。** 例如几十 KB 以上的 JSON、加密签名，用 `Isolate.run`，并保留 isolate 不可用时的同步兜底。

## 五、动画和绘制

- **动画只改绘制，不改布局。** 用 `FractionallySizedBox`、`AnimatedContainer` 改宽高，每帧都要重建并重新布局整行。改用 `Transform`（例如 `Matrix4.diagonal3Values(scaleX, 1, 1)` 配合 `alignment`）或 `FadeTransition`，动效不变、每帧只重画。对应 Web 上的 CSS `transform`。
  - 测试里量宽度要改用 `tester.getRect(finder).width`（会算上变换），`getSize` 拿到的是变换前的布局尺寸。
- **重绘边界。**
  - 频繁更新的区域（行情列表、计时器）外面套 `RepaintBoundary`，它更新时不会连带整页重画。
  - 每个独立播放动画的小元素各自套 `RepaintBoundary`，动画帧只重画这一小块，不连带旁边的文字。
  - 整页都放在一个 `SliverToBoxAdapter` 里时，没有任何天然的边界，最容易出现“一个小数字变了，整页都重画”。
  - 边界也有成本（多一层合成），加了要测：用 `heavy-frame --phase PAINT --median` 确认重画范围确实缩小了。
- **减少 saveLayer。** `Opacity`、`ColorFilter`（例如给 SVG 图标上色用 `srcIn`）、`ShaderMask`、带抗锯齿的 clip 都可能触发离屏图层，raster 线程会一直偏高。替换后的画面必须和原来一致（截图对比）；做不到完全一致时，先让用户确认。
  - 用 `savelayer` 子命令找出是谁发起的。
  - 能把透明度合并进颜色或渐变的就合并；SVG 在解析时直接替换颜色，而不是绘制时加滤镜。

## 六、结构替换要核对尺寸（容易踩的坑）

换布局组件时，尺寸规则可能悄悄改变：

- 子节点全是 `Positioned.fill` 的 `Stack` 会撑满父约束；换成 `CustomPaint(child: Row(...))` 后，`CustomPaint` 跟随子节点尺寸，而 `Row` 在交叉轴上只给宽松约束，结果只有文字那么高。背景条变细、行与行之间出现空隙、点击区域缩小。
- 修复：用 `SizedBox.expand` 或 `CrossAxisAlignment.stretch` 让它撑满。
- 换结构后加测试断言：行高、点在行边缘也能触发点击。再用“改前的提交”跑同一个测试，确认数值没变。

## 七、平台视图（WebView、地图等）

- Android 上 texture 合成和 Hybrid Composition 哪个更流畅，必须实测，不能凭理论判断。Hybrid Composition 下 Flutter 渲染和原生视图共用线程，实测可能更差。测量结果和选择理由写进代码注释，避免后人反复改来改去。
- 被遮挡、被隐藏、被滚出视口的平台视图，停止向它推送数据；回来时一次补齐差量。
- WebView 页面里的持续动画（呼吸灯、脉冲点）会让页面一直重绘。测出代价告诉用户，是否关闭由用户决定。十字光标、拖动这类高频事件，页面侧用 `requestAnimationFrame` 节流，原生侧只重建显示这条信息的小组件，并用值相等跳过重复更新。
- 同一个“和上次一样就不发”的判断，不要在页面和原生两边各做一份：一边单方面清状态（页面被遮挡、重载）后，两边的记录就对不上了，表现为“再操作没反应”或“旧内容清不掉”。
