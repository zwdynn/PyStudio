@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [x] 没有找到 Node.js，请先安装 https://nodejs.org
  pause
  exit /b 1
)

echo 正在以「局域网模式」启动 PyStudio 运营后台...
echo 启动后把打印出的「局域网」地址发给合作者即可。
echo 注意：同一网络下能访问此地址的人都会看到登录页，密码是唯一防线。
echo.

node server.js --lan

echo.
echo 服务已退出。
pause
