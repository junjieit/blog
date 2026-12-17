#!/usr/bin/env bash
# 用法：android_cpu.sh <包名> [秒数=15] [前几行=14]
# 统计窗口期内 App 进程、它最忙的线程，以及 WebView 渲染进程（sandboxed_process）
# 的 CPU 占用。100% 等于占满一个核。多台设备时先 export ANDROID_SERIAL=<序列号>。
# 线程名：新版 Flutter 的 Dart UI 跑在 platform 线程上，线程名是包名被截断后的样子
# （例如 hange.example.app）；1.raster 是 raster 线程；CrRendererMain 是 WebView 主线程。
set -u
pkg=${1:?包名}; secs=${2:-15}; top=${3:-14}
snap() {
  adb shell "
    app=\$(pidof $pkg)
    [ -z \"\$app\" ] && exit 1
    for p in \$app \$(pgrep -f sandboxed_process); do
      set -- \$(cut -d' ' -f14,15 /proc/\$p/stat 2>/dev/null) 0 0; echo \"P:\$p \$(( \$1 + \$2 ))\"
      for t in /proc/\$p/task/*; do
        n=\$(tr ' ' _ < \$t/comm 2>/dev/null); set -- \$(cut -d' ' -f14,15 \$t/stat 2>/dev/null) 0 0
        [ \"\$p\" = \"\$app\" ] && k=T || k=R
        echo \"\$k:\${t##*/}/\$n \$(( \$1 + \$2 ))\"
      done
    done" 2>/dev/null
}
a=$(snap) || { echo "$pkg 没有在运行" >&2; exit 1; }
sleep "$secs"; b=$(snap)
# jiffies 按 100 Hz 计：每秒 100 个 jiffy 等于一个核满载。
join <(sort <<<"$a") <(sort <<<"$b") |
  awk -v s="$secs" '{d=$3-$2; if (d>0) printf "%6.1f%%  %s\n", d/s, $1}' | sort -rn |
  awk -v n="$top" '/ P:/ || c++ < n'
echo "（P: 进程合计，T: App 线程，R: WebView 渲染进程的线程）"
