# 动态模型报告平台

用于 Android 动态性能测试。浏览器按型号、任务查看已上传的指标，支持筛选、统计、排除明细、修改数值、另存版本和生成 Excel。测试框架与网页共用同一套 /api/v3 接口。

## Windows 首次部署

网页由 Node.js 独立提供，默认端口 7002。Python 后端负责上传、查询和 Excel 导出，默认端口 7001。两者可以分别安装、更新和重启。后端自动创建 SQLite 文件，DBeaver 可以随时关闭。

下载代码后，在项目根目录打开 PowerShell。也可以将 front 和 backend 分别部署到不同电脑。

```powershell
git clone https://github.com/gaoguangahn/dynamic_report.git
cd dynamic_report
```

后端需要 uv 和 Python 3.12。只部署后端时完成这一步即可。

```powershell
cd backend
uv sync --frozen --no-dev
cd ..
```

前端使用 Node.js 24 和 pnpm 11.25.0。缺少 pnpm 时运行 `npm install -g pnpm@11.25.0`。也可以在开发机构建后将 front/dist 和 front/tools 复制到前端服务器，运行时只需要 Node.js。

```powershell
cd front
pnpm install --frozen-lockfile
pnpm build
cd ..
```

## 分开启动

在项目根目录打开两个 PowerShell 窗口，各运行一条命令。把示例 IP 换成服务器实际内网 IPv4 地址。两个脚本都不带参数时默认仅本机访问。按 Ctrl+C 可单独停止对应服务。

**窗口一运行后端**，测试框架直接上传到 7001。浏览器访问 http://192.168.1.20:7001/health 应返回 ok。

```powershell
.\backend\tools\start_windows.cmd 192.168.1.20 7001
```

**窗口二运行前端**，浏览器打开 http://192.168.1.20:7002/ 查看报告。第三个参数是后端根地址，分机部署时替换为后端电脑的实际地址。

```powershell
.\front\tools\start_windows.cmd 192.168.1.20 7002 http://192.168.1.20:7001
```

前端通过同源路径 /api/v3/ 转发请求。后端停机时网页仍可打开，查询和保存等操作需等后端恢复。前端停机不影响测试框架上传。

**当前平台没有登录和写入权限控制。** Windows 防火墙只向可信使用者开放前端端口，只向前端服务器和可信测试机开放后端端口。SQLite 无需开放端口或共享文件夹。

## 用 DBeaver 查看 SQLite

1. 启动服务后，复制后端窗口中 SQLite 后面的完整文件路径。默认文件是仓库下的 `backend\data\report_platform.sqlite`。
2. 在服务器的 DBeaver 中选择「新建数据库连接」→「SQLite」，浏览并选中这个已存在的文件。首次连接如提示下载驱动，按提示安装。
3. 测试连接并完成，展开「表」。如果没有看到下列五张表，先刷新并核对路径，无需手动建表。

| 表 | 内容 |
|---|---|
| tasks | 型号与测试任务 |
| devices | 任务下的测试设备 |
| case_results | 各设备每轮用例的解析结果 |
| round_results | 各设备按轮采集的解析结果 |
| reports | 保存的报告版本与编辑记录 |

建议日常只读查询，修改报告请用网页的排除、编辑和另存为功能。避免在 DBeaver 中长时间保留未提交的写事务。

需要把数据库放在仓库外时，启动命令的第三个参数填写本地绝对路径。服务账号需要目录写权限。后续启动始终使用同一路径，指定新文件会创建空库。

```powershell
.\backend\tools\start_windows.cmd 192.168.1.20 7001 "D:\ReportData\report_platform.sqlite"
```

## 接入测试框架

在 [测试框架](https://github.com/gaoguangahn/test-frame) 的 `src/exfw/models/dynamic/server_config.py` 里修改服务根地址，客户端会追加 /api/v3。

```python
REPORT_SERVER_URL = "http://192.168.1.20:7001"
```

将下面的字段合并到测试项目的 project.yaml，保留实际的 testbeds 和用例配置。每次新测试使用不同的 name，避免覆盖结果目录。

```yaml
execution:
  name: "启动性能测试-001"
  output_dir: outputs
  rounds: 1

test_models:
  dynamic_model:
    analysis:
      enabled: true
    upload:
      enabled: true
```

- 本地 runner 为多个设备分配同一任务 ID。外部调度平台可分别运行 `pytest tests/dynamic --testbed device_a --task-id 10086`，同一次测试使用相同的 ID、任务名和型号，每台设备选择各自的测试床。新任务请换新 ID。
- 网页注册后即可查看任务。上传中点击“刷新数据”查看新结果。“生成报告”按当时已上传的数据和当前编辑生成 Excel，无需结束任务。需要保留排除和编辑操作时使用“保存”或“另存为”。
- 没有设备时可在开发机安装后端依赖后，运行 `backend/.venv/Scripts/python.exe -X utf8 backend/tools/upload_report.py --demo --url http://127.0.0.1:7001`。这会向目标数据库写入合成任务，请只在测试环境使用。

## 备份和更新

1. 暂停上传，正常停止后端并断开 DBeaver 连接。将数据库保存在单独的备份位置。下例在仓库根目录执行，使用自定义路径时替换源文件。

```powershell
New-Item -ItemType Directory -Force .\backups
Copy-Item .\backend\data\report_platform.sqlite ".\backups\report-$(Get-Date -Format yyyyMMdd-HHmmss).sqlite"
```

2. 在仓库根目录运行 `git pull --ff-only`。只更新后端时在 backend 重新执行 `uv sync --frozen --no-dev`，使用原参数重启后端。只更新前端时在 front 重新安装依赖并构建，重启前端。保持 API 契约一致。数据库和备份不随 Git 提交，换电脑时单独复制数据库。
3. 打开任务列表核对原有任务。若为空，先核对窗口中的数据库路径和测试框架上传地址。上传返回 409 时检查是否复用了已关闭的任务 ID 或重复上传了内容不同的用例。

## 开发与接口

开发时可在仓库根目录运行 `node front/tools/dev.mjs`，访问 http://127.0.0.1:5173 。开发入口默认使用独立的 `backend/data/demo-two-tasks.v3.sqlite`。参阅[前端说明](front/README.md)和[后端说明](backend/README.md)。

接口字段见[上传与展示契约](docs/report_api_contract.md)，请求示例见[报告流程 JSON](docs/examples/report_flow_requests.json)。docs 中的早期交接和设计稿仅供追溯。
