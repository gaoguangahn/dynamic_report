@echo off
chcp 65001 >nul
rem 从任意工作目录启动 Windows 报告服务，参数依次为监听地址、端口和 SQLite 文件。
setlocal
pushd "%~dp0.." || exit /b 1
set "BIND=%~1"
if not defined BIND set "BIND=127.0.0.1"
set "PORT=%~2"
if not defined PORT set "PORT=7001"
set "DB=%~3"
if not defined DB set "DB=%CD%\data\report_platform.sqlite"
if not exist ".venv\Scripts\python.exe" (
    echo 请先在 backend 目录运行 uv sync --frozen --no-dev
    popd
    exit /b 1
)
echo SQLite "%DB%"
echo http://%BIND%:%PORT%/
".venv\Scripts\python.exe" -X utf8 -m report_platform --host "%BIND%" --port "%PORT%" --db "%DB%" --web-dir "..\front\dist"
set "RESULT=%ERRORLEVEL%"
popd
exit /b %RESULT%
