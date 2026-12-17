# 动态模型报告平台

用于 Android 动态性能测试。浏览器按型号、任务查看已上传的指标，支持筛选、统计、排除明细、修改数值、另存版本和生成 Excel。测试框架与网页共用同一套 /api/v3 接口。

## 用 Docker Compose 部署

适用于支持 Linux 容器的服务器，需要 Git、Docker Engine 和 Docker Compose v2。首次构建需要能访问 Docker Hub、GHCR、PyPI 和 npm，服务器无需单独安装 Python 或 Node.js。

```bash
git clone https://github.com/gaoguangahn/dynamic_report.git
cd dynamic_report
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:7001/health
curl -fsS http://127.0.0.1:7001/api/v3/tasks
```

健康检查返回包含 `"status":"ok"` 的 JSON。首次启动自动建表，任务列表返回 `[]` 属于正常情况。打开 [报告首页](http://127.0.0.1:7001/) 查看任务，或在 [Excel 预览](http://127.0.0.1:7001/report-preview.html) 体验合成样例和本地文件预览。

### 开放给内网测试机

默认仅服务器本机能访问。**应用尚未实现登录与写入权限控制。** 只对可信测试机和用户开放，使用防火墙白名单或带认证的内网网关。跨不可信网络时在网关启用 HTTPS，避免直接暴露公网。

把仓库根目录的 `.env.example` 复制为 `.env`，填写服务器实际持有的内网 IPv4 地址和可用端口。以下地址仅为示例。

```ini
REPORT_BIND=192.168.1.20
REPORT_PORT=7001
```

执行 `docker compose up -d`。在测试机访问 `http://192.168.1.20:7001/health`，并用同一地址的根路径打开网页。绑定内网 IP 后，健康检查也应使用该 IP。前端容器提供静态页面，并将 /api/ 和 /health 转给后端。只需开放网页端口。后端容器的 8000 端口不对宿主机发布。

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
- 没有设备时可在开发机安装后端依赖后，运行 `backend/.venv/bin/python backend/tools/upload_report.py --demo --url http://127.0.0.1:7001`。这会向目标数据库写入合成任务，请只在测试环境使用。

## 更新和备份

SQLite 位于后端容器的 /data/report.sqlite，由 Compose 命名卷 report-data 持久保存。保持相同的项目目录名和 Compose 项目名，换目录可能关联到一个新的空卷。不要执行 `docker compose down -v`，该选项会删除数据卷。

在仓库根目录备份数据库到宿主机，文件名使用当前时间。以下命令使用 Bash。

```bash
mkdir -p backups
docker compose exec -T backend python -c "import sqlite3; src=sqlite3.connect('/data/report.sqlite'); dst=sqlite3.connect('/tmp/report-backup.sqlite'); src.backup(dst); dst.close(); src.close()"
docker compose cp backend:/tmp/report-backup.sqlite "backups/report-$(date +%Y%m%d-%H%M%S).sqlite"
```

更新代码并重新部署前，先确认备份已复制到宿主机。

```bash
git pull --ff-only
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 backend front
```

停止服务用 `docker compose stop`，恢复用 `docker compose start`。服务配置为退出后自动重启，手动停止后保持停止。

## 无 Docker 的开发与部署

后端使用 Python 3.12、uv 和 SQLite，前端使用 Node.js 24 和 pnpm 11.25.0。两个目录分别安装依赖。以下命令从仓库根目录开始。

```bash
cd backend
uv sync --frozen
cd ../front
pnpm install --frozen-lockfile
pnpm build
cd ..
node front/tools/dev.mjs
```

开发入口为 http://127.0.0.1:5173 ，联调库默认在 backend/data/demo-two-tasks.v3.sqlite。生产部署可只复制 front/dist 到静态服务器，按[前端说明](front/README.md)配置同源代理，并按[后端说明](backend/README.md)指定固定的数据库路径。部署时不要启动 Vite 开发服务。

## 排查

| 现象 | 检查项 |
|---|---|
| 无法连接 | 检查 REPORT_BIND 是否是服务器本机 IP、端口占用及内网访问规则 |
| 网页正常但接口 502 | 执行 `docker compose ps` 和 `docker compose logs backend` 检查后端健康与数据库目录权限 |
| 上传 413 | 检查网关和 front/nginx.conf 的请求体限制，默认单请求 100 MB |
| 上传 409 | 检查是否复用了已关闭的任务 ID，或相同标识下上传了不同的用例数据 |
| 更新后列表为空 | 核对 Compose 项目名、挂载卷和数据库路径，确认测试机连接的是同一服务 |

接口字段见[上传与展示契约](docs/report_api_contract.md)，请求示例见[报告流程 JSON](docs/examples/report_flow_requests.json)。docs 中的早期交接和设计稿仅供追溯。
