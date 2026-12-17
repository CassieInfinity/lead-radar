#!/bin/bash
# LeadRadar 线索雷达 — macOS 双击启动
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "[缺少 Node.js] 本工具需要先安装 Node.js 才能运行。"
  echo "请打开 https://nodejs.org 下载 LTS 版本安装，装完后重新双击本文件。"
  echo ""
  read -p "按回车关闭…"
  exit 1
fi

echo "正在启动 LeadRadar，浏览器会自动打开 http://127.0.0.1:8640/"
(sleep 2 && open "http://127.0.0.1:8640/") &
node server.js
