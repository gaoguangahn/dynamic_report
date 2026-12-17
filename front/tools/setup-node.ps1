# 配置 D:\dev 下共享的 Node、npm、pnpm 和命令入口；校验官方下载包，不覆盖已有入口。
[CmdletBinding()]
param(
    [string]$DevRoot = 'D:\dev',
    [ValidatePattern('^\d+\.\d+\.\d+$')][string]$NodeVersion = '24.22.3',
    [ValidatePattern('^\d+\.\d+\.\d+$')][string]$PnpmVersion = '11.25.0'
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$devPath = [IO.Path]::GetFullPath($DevRoot)
$binPath = Join-Path $devPath 'bin'
$runtimeRoot = Join-Path $devPath 'runtimes\node'
$folderName = "node-v$NodeVersion-win-x64"
$runtimePath = Join-Path $runtimeRoot $folderName
$nodePath = Join-Path $runtimePath 'node.exe'
$pnpmRoot = Join-Path $devPath 'tools\pnpm'
$npmCache = Join-Path $devPath 'cache\npm'
$pnpmCache = Join-Path $devPath 'cache\pnpm'
$pnpmState = Join-Path $devPath 'data\pnpm'
$downloadPath = Join-Path $devPath "temp\node-setup-v$NodeVersion"

# 入口统一由 bin 维护；已有文件可能是用户配置，不能安装时直接覆盖。
foreach ($name in @('node.exe', 'npm.cmd', 'npx.cmd', 'pnpm.cmd')) {
    if (Test-Path -LiteralPath (Join-Path $binPath $name)) {
        throw "入口已存在，请先检查已有配置：$(Join-Path $binPath $name)"
    }
}
if (Test-Path -LiteralPath $runtimePath) { throw "目标版本目录已存在：$runtimePath" }
if (Test-Path -LiteralPath (Join-Path $pnpmRoot 'package.json')) { throw "pnpm 工具目录已有配置：$pnpmRoot" }
if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') { throw '此脚本当前只处理 Windows x64，不能直接用于其他架构。' }
foreach ($directory in @($binPath, $runtimeRoot, $npmCache, $pnpmCache, $pnpmState, $downloadPath, $pnpmRoot)) {
    New-Item -ItemType Directory -Path $directory -Force | Out-Null
}
$archiveName = "$folderName.zip"
$archivePath = Join-Path $downloadPath $archiveName
$releaseUrl = "https://nodejs.org/dist/v$NodeVersion"
$hashText = (Invoke-WebRequest -Uri "$releaseUrl/SHASUMS256.txt" -UseBasicParsing).Content
$hashPattern = '^([a-fA-F0-9]{64})\s+\*?' + [regex]::Escape($archiveName) + '\s*$'
$expectedHash = $null
foreach ($line in ($hashText -split "`n")) {
    if ($line -match $hashPattern) { $expectedHash = $Matches[1].ToUpperInvariant(); break }
}
if (-not $expectedHash) { throw '官方下载清单中未找到对应 ZIP 的 SHA256。' }
if (-not (Test-Path -LiteralPath $archivePath)) {
    Write-Output "Downloading $releaseUrl/$archiveName"
    Invoke-WebRequest -Uri "$releaseUrl/$archiveName" -OutFile $archivePath -UseBasicParsing
}
if ((Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash -ne $expectedHash) {
    throw 'Node ZIP 的 SHA256 不匹配，停止安装。'
}
Set-Content -LiteralPath (Join-Path $downloadPath 'SHASUMS256.txt') -Value $hashText -Encoding utf8
Expand-Archive -LiteralPath $archivePath -DestinationPath $runtimeRoot
if ((& $nodePath --version) -ne "v$NodeVersion") { throw 'Node 解压后的版本不正确。' }
$npmCli = Join-Path $runtimePath 'node_modules\npm\bin\npm-cli.js'
& $nodePath $npmCli install --prefix $pnpmRoot "pnpm@$PnpmVersion" --ignore-scripts --no-audit --no-fund --cache $npmCache --registry https://registry.npmjs.org
if ($LASTEXITCODE -ne 0) { throw 'pnpm 安装失败；未写入 bin 入口。' }
$pnpmPackage = Get-Content -LiteralPath (Join-Path $pnpmRoot 'node_modules\pnpm\package.json') -Raw | ConvertFrom-Json
if ($pnpmPackage.version -ne $PnpmVersion) { throw 'pnpm 安装后的版本不正确。' }
$pnpmEntry = 'node_modules\pnpm\' + $pnpmPackage.bin.pnpm.Replace('/', '\')

# 硬链接提供真正的 node.exe，支持工具的原生子进程查找；不把各版本目录加入 PATH。
New-Item -ItemType HardLink -Path (Join-Path $binPath 'node.exe') -Target $nodePath | Out-Null
$batchPrefix = @(
    '@echo off',
    'setlocal',
    ('set "REPORT_NODE_RUNTIME=%~dp0..\runtimes\node\' + $folderName + '"'),
    'set "PATH=%REPORT_NODE_RUNTIME%;%PATH%"'
)
foreach ($tool in @('npm', 'npx')) {
    $content = $batchPrefix + @(
        'if not defined npm_config_cache set "npm_config_cache=%~dp0..\cache\npm"',
        'if not defined npm_config_prefix set "npm_config_prefix=%~dp0..\tools\npm"',
        ('"%REPORT_NODE_RUNTIME%\node.exe" "%REPORT_NODE_RUNTIME%\node_modules\npm\bin\' + $tool + '-cli.js" %*'),
        'exit /b %errorlevel%'
    )
    Set-Content -LiteralPath (Join-Path $binPath "$tool.cmd") -Value $content -Encoding ascii
}
$pnpmContent = $batchPrefix + @(
    'if not defined PNPM_CONFIG_STORE_DIR set "PNPM_CONFIG_STORE_DIR=%~dp0..\cache\pnpm\store"',
    'if not defined PNPM_CONFIG_CACHE_DIR set "PNPM_CONFIG_CACHE_DIR=%~dp0..\cache\pnpm\cache"',
    'if not defined PNPM_CONFIG_STATE_DIR set "PNPM_CONFIG_STATE_DIR=%~dp0..\data\pnpm"',
    ('"%REPORT_NODE_RUNTIME%\node.exe" "%~dp0..\tools\pnpm\' + $pnpmEntry + '" %*'),
    'exit /b %errorlevel%'
)
Set-Content -LiteralPath (Join-Path $binPath 'pnpm.cmd') -Value $pnpmContent -Encoding ascii
$npmVersion = & (Join-Path $binPath 'npm.cmd') --version
if ($LASTEXITCODE -ne 0) { throw 'npm 入口验证失败。' }
$pnpmInstalled = & (Join-Path $binPath 'pnpm.cmd') --version
if ($LASTEXITCODE -ne 0 -or $pnpmInstalled -ne $PnpmVersion) { throw 'pnpm 入口验证失败。' }
$readme = Join-Path $devPath 'README.md'
$record = @"

## Node.js / npm / pnpm（2026-11-17）

- Node.js $NodeVersion LTS：$runtimePath；Windows x64 ZIP 来自 nodejs.org，已按官方 SHASUMS256.txt 校验 SHA256。
- bin/node.exe 为该版本 node.exe 的硬链接；bin/npm.cmd、bin/npx.cmd、bin/pnpm.cmd 为统一命令入口。没有修改 PATH，也未覆盖现有入口。
- npm $npmVersion 随 Node 提供；pnpm $pnpmInstalled 安装于 $pnpmRoot，供项目锁定版本使用。
- npm 缓存：$npmCache；npm 全局包前缀：$(Join-Path $devPath 'tools\npm')。已有显式 npm 环境变量优先保留。
- pnpm 包存储：$(Join-Path $pnpmCache 'store')；元数据缓存：$(Join-Path $pnpmCache 'cache')；状态：$pnpmState。
- uv 继续使用已配置的 UV_CACHE_DIR=$(Join-Path $devPath 'cache\uv')；项目依赖仍分别放项目 .venv 和 node_modules。
- 下载归档与校验清单：$downloadPath；前端普通终端启动：node front/tools/dev.mjs。
"@
Add-Content -LiteralPath $readme -Value $record -Encoding utf8
Write-Output "Node: $(& $nodePath --version)"
Write-Output "npm: $npmVersion; pnpm: $pnpmInstalled"
Write-Output "npm cache: $npmCache"
Write-Output "pnpm cache: $pnpmCache"
Write-Output "SHA256: $expectedHash"
