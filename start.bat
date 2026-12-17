@echo off
chcp 65001 >nul
title LeadRadar 线索雷达
cd /d %~dp0

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo.
  echo [缺少 Node.js] 本工具需要先安装 Node.js 才能运行。
  echo 请打开 https://nodejs.org 下载 LTS 版本安装，一路下一步即可。
  echo 装完后重新双击本文件。
  echo.
  pause
  exit /b 1
)

echo 正在启动 LeadRadar，浏览器会自动打开 http://127.0.0.1:8640/
start /b cmd /c "timeout /t 2 >nul & start http://127.0.0.1:8640/"
node server.js
pause
