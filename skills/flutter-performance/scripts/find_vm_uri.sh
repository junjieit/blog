#!/usr/bin/env bash
# 用法：find_vm_uri.sh [flutter run 的日志文件]
# 找出可以直接用 HTTP 访问的 VM service 地址。
# 1. 给了日志：取 `flutter run` 打印的第一个 http://127.0.0.1:端口/令牌=/。
# 2. 没有日志（App 是别人在终端里用 flutter run 起的）：DDS 地址带鉴权码，
#    但 DDS 进程的启动参数 --vm-service-uri= 里就是设备端原始地址（端口已转发到本机），
#    直接用它即可。只在本机使用，不要把地址或令牌贴到别处。
set -u
if [ $# -ge 1 ] && [ -f "$1" ]; then
  grep -oE 'http://127\.0\.0\.1:[0-9]+/[^ /]+=/' "$1" | head -1
  exit
fi
# 正则要求端口后紧跟 /，这样不会匹配到 grep 自己的命令行参数。
ps -eo args | grep -oE -- '--vm-service-uri=http://[0-9.]+:[0-9]+/[^ ]*' | sed 's/^--vm-service-uri=//' | sort -u
