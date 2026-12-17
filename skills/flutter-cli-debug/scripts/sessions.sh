#!/usr/bin/env bash
# 用法：sessions.sh [Android 包名]
# 列出本机正在运行的 Flutter 调试会话，以及能直接访问的 VM service 地址：
# 1. flutter run / flutter attach 进程：PID（热重载信号发给它）、工作目录、模式、设备、启动参数；
# 2. DDS 进程（dart development-service）：它的 --vm-service-uri 就是可直接访问的原始地址。
#    父进程不是 flutter_tools 的 DDS 是残留：`flutter run` 已经退出，地址多半已失效；
# 3. 给了包名时：每台 adb 设备上这个 App 是否在运行。
# 只读，不发信号、不改任何东西。地址里的令牌只在本机使用。
set -u
# 只认可执行文件是 dart / dartvm 的进程：命令行里正好带有这些字符串的 shell 不算。
tools=""
for pid in $(pgrep -f 'flutter_tools.snapshot (run|attach)'); do
  exe=$(tr '\0' '\n' < /proc/$pid/cmdline 2>/dev/null | head -1)
  case "${exe##*/}" in dart|dartvm|dartaotruntime) tools="$tools $pid" ;; esac
done
echo "== flutter run / attach 会话"
if [ -z "$tools" ]; then
  echo "（没有）"
else
  for pid in $tools; do
    args=$(tr '\0' ' ' < /proc/$pid/cmdline 2>/dev/null | sed 's/.*flutter_tools.snapshot //')
    cwd=$(readlink /proc/$pid/cwd 2>/dev/null)
    mode=debug
    case "$args" in *--profile*) mode=profile ;; *--release*) mode=release ;; esac
    device=$(grep -oE -- '(-d|--device-id)[ =][^ ]+' <<<"$args" | head -1 | sed -E 's/^(-d|--device-id)[ =]//')
    started=$(ps -o lstart= -p $pid 2>/dev/null)
    echo "PID $pid  模式 $mode  设备 ${device:-默认}  目录 $cwd"
    echo "    启动于 $started"
    echo "    参数 $args" | cut -c1-220
  done
fi
echo
echo "== VM service（来自 DDS 进程）"
found=0
while read -r pid ppid args; do
  # 只认真正的 dart DDS 进程；grep 自身、或正好带这些字符串的 shell 命令不算。
  case "$args" in dart\ development-service*|*/dart\ development-service*) ;; *) continue ;; esac
  uri=$(grep -oE -- '--vm-service-uri=http://[0-9.]+:[0-9]+/[^ ]*' <<<"$args" | sed 's/^--vm-service-uri=//')
  [ -z "$uri" ] && continue
  found=1
  parent=$(tr '\0' ' ' < /proc/$ppid/cmdline 2>/dev/null)
  case "$parent" in
    *flutter_tools.snapshot*) owner="属于会话 PID $ppid" ;;
    *) owner="残留（父进程不是 flutter_tools，App 可能已不在运行）" ;;
  esac
  echo "$uri   DDS PID $pid  $owner"
done < <(ps -eo pid=,ppid=,args=)
[ $found -eq 0 ] && echo "（没有）"
if [ $# -ge 1 ] && command -v adb >/dev/null; then
  echo
  echo "== 设备上的 $1"
  for serial in $(adb devices | awk 'NR > 1 && $2 == "device" {print $1}'); do
    model=$(adb -s "$serial" shell getprop ro.product.model 2>/dev/null | tr -d '\r')
    pid=$(adb -s "$serial" shell pidof "$1" 2>/dev/null | tr -d '\r')
    if [ -n "$pid" ]; then echo "$serial ($model)：运行中，PID $pid"; else echo "$serial ($model)：没有运行"; fi
  done
fi
