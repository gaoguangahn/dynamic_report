@echo off
chcp 65001 >nul
rem 独立启动前端，参数依次为监听地址、网页端口和后端根地址。
setlocal
node "%~dp0serve.mjs" "%~1" "%~2" "%~3"
exit /b %ERRORLEVEL%
