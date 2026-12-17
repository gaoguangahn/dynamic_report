# 当前实现与后续接入

当前首页已接入 [v3 五表服务](report_api_contract.md)。设备与任务登记、逐用例和轮次上传、冻结、报告列表、查询、草稿、另存与覆盖以及 Excel 导出已贯通。启动及本地导入见[后端说明](../backend/README.md)。网页仍整份读取，草稿按全量重算，真实任务的性能和同源数值一致性待验证。下文为历史阶段记录。

## 已实现范围

后端本地开发版本：Python 3.12 + FastAPI + Pydantic，SQLite 存储，独立 backend/.venv 和 uv.lock。目录分层及中文注释依项目约定执行。

已实现显式目录登记、批次/设备任务登记、解析结果上传与完整替换、状态更新、目录和批次读取、启动明细/聚合/总览、过滤、修订校验和分页。运行库使用五表迁移版本 2；登记快照用于保护幂等登记，原始结果和展示计算分离。

启动报告查询基于 startup_transition Trace。其他指标支持原始上传和回读。启动上传明确声明单位，非负有限数值限0～1e18，源单位支持ns/us/ms/s；带 _ns 后缀的线程字段必须声明ns。不靠 Trace 文件名自动改分类。缺失值=null，unknown 参加总览。执行状态与解析状态分开。

## 公开接口

| 方法/路径（均在 /api/v2 下） | 当前支持 |
|---|---|
| PUT /catalog/models/{model_code}、/versions/{id} | 显式目录登记，重试幂等 |
| GET /catalog/models、/versions?model_code= | 轻量目录读取 |
| PUT /runs/{id}、/runs/{id}/tasks/{task_id} | 批次及设备任务登记 |
| PATCH /runs/{id}、/tasks/{id} | status、finished_at；需要 If-Match |
| GET /runs?version_id=&cursor=&limit= | 按实际关联版本查批次，包含匹配任务集合 |
| GET /runs/{id} | 批次和设备上下文；ETag/304 |
| PUT /tasks/{task_id}/results | 首次、重复上传和带 If-Match 的完整替换 |
| GET /tasks/{task_id}/results | 用 round、case_name 回读原始结构及 ETag |
| POST /reports/query | startup；detail、aggregate、overview |

当前实际请求结构以运行服务 /openapi.json 为准。设计文档中的导出及其他模块是后续契约，不应当作已存在的接口。

## 首版边界

- 仅回环地址本机联调；未建设用户认证和生产部署。
- 设备注册前须显式登记准确目录；完整版本 code 支持空格、斜杠、括号。环境快照提供 system_version 时须与 version_code 一致。
- task_ids 用于选择设备；筛选支持 rounds、case_names、package_names、activities、startup_types、time_range，时间范围为[start,end)。不支持的筛选或模块返回422，不忽略。
- 状态 PATCH 目前只修改状态/结束时间，任务名称、备注、环境重分类编辑后续扩展。
- 报告完整性 partial 表示已知尚在执行/存在解析失败等情况；unknown 表示执行完成但尚无上传清单可证明齐全。没有 complete 承诺。
- 修订响应基于读事务快照；即使随后发生补传，单响应仍一致。下一页和 expected_revisions 会阻止跨修订拼接。
- 小批次查询加载选定设备任务 JSON 后转换，聚合在分页之前完成；批次列表当前在内存切页，未来数据量增长时改为数据库 keyset 查询。
- 当前只保存最新解析结果；无人工审核、历史版本存储或历史报告重建能力。

## 验证与后续顺序

验收使用独立服务进程与真实 HTTP，不导入业务内部实现；覆盖4组场景，执行命令见 backend/README.md。最初的 Windows 沙箱临时目录访问失败发生在服务启动前，使用允许本地进程与文件访问的执行环境后通过验收。

真实数据接入仍需取得一组脱敏启动解析结果，验证新上传契约的字段/源单位；测试框架的批次/任务/产物身份、场景和应用快照上传需要按新契约调整。前端首版已实现，其他指标、导出、版本对比依次接入。

已提供 tools/load_demo.py 通过 HTTP 装载合成样例，便于不依赖手机先联调页面；其结果不能代替真实数据口径验证。

默认联调库为 backend/data/demo-two-tasks.sqlite，含 1 个型号、1 个版本、1 个批次、2 个设备任务、30 条结果、24 条启动样本和 12 类原始指标。生成器经真实 HTTP 验证目录、启动筛选与分页、原始 Trace/Log 回读和幂等。详见 [模拟数据库说明](demo_database.md)。

## 前端首版验收记录（2026-11-17）

以下场景使用当时的演示库。当前前端目录入口为设备型号，默认数据为上述双设备批次。

React + TypeScript + Vite，pnpm-lock.yaml 固定依赖，前端依赖与缓存独立维护。代码按 app、features/catalog、features/runs、features/reports、shared 分层；文件头及复杂模块说明采用中文。

已实现目录搜索和折叠、带总数的版本报告列表、独立报告详情、按版本匹配设备、应用/Activity/类型/轮次/用例筛选、启动概览、分组统计、游标明细及线程详情。启动模块内可切换响应、耗时、明细、汇总和分组维度。其他六个指标模块已列出入口，数据接口待接入。

子查询使用同一 expected_revisions，范围变化取消旧请求并清空旧分页；遇到数据修订冲突提示刷新。当前仅页面内存保留结果，不使用 IndexedDB。URL 保留版本与批次身份，不是归档筛选快照。

一键启动入口为 front/tools/dev.mjs，默认连接演示库，仅监听回环地址；退出时关闭本次启动的两个进程。前端独立 dev/preview 均通过 /api 代理连接后端；生产代理部署另行配置。本轮未注册或发布云端 Site。

已完成 TypeScript 和生产构建，以及真实浏览器黑盒验收：

- 默认批次24条样本、23条有效响应，缺失值没有按0参与统计。
- 相机+冷启动筛为2条，取消一台设备后变为1条。
- 明细翻到第2页后改变筛选，正确回到第1页；线程详情显示6种状态及小数ms。
- unknown 类型可单独筛出1条，并参与整体统计。
- 混合版本批次只加载当前版本匹配的1台设备，共12条样本。
- 空版本、等待上传、部分解析与执行失败场景均有对应反馈；批次分页正常。
- 窄屏390px可展开目录、搜索型号、选择版本；页面没有整体水平溢出。
- 浏览器验收期间没有捕获到 console error。桌面及窄屏截图存于 front/outputs，不进入 Git。

人工验收记录与可重现步骤见 [前端验收记录](frontend_acceptance.md)。尚未实现导出、对比、其他指标页面、人工修正和归档，也尚未用实机结果做端到端口径核对。

## 普通终端开发环境

Node.js 24.22.3 LTS 安装于 D:\dev\runtimes\node\node-v24.22.3-win-x64，统一入口位于 D:\dev\bin。npm 11.19.1 随运行时提供，pnpm 11.25.0 安装于 D:\dev\tools\pnpm，与前端 packageManager 声明一致；不依赖 Codex 专用 PATH。

npm 下载缓存为 D:\dev\cache\npm；pnpm 包存储为 D:\dev\cache\pnpm\store，元数据缓存为 D:\dev\cache\pnpm\cache；uv 使用既有 UV_CACHE_DIR=D:\dev\cache\uv。项目 node_modules 和 .venv 仍分别放前后端目录。共享缓存不是项目运行依赖目录，不能用它替代 node_modules 或虚拟环境。

安装入口与官方下载校验流程见 front/tools/setup-node.ps1。D:\dev\README.md 已同步运行时、命令入口及缓存位置；没有修改用户/系统 PATH，也没有覆盖原有命令入口。

已使用仅包含系统/用户 PATH 的 cmd 验证 node/npm/npx/pnpm 命令；node 定位到 D:\dev\bin\node.exe。通过原启动命令检查页面和 React 模块均返回 HTTP 200，后端代理正常读取2个演示产品；检查结束已关闭本次服务。前端依赖已重新链接至共享 pnpm store，不需要更换 Python 虚拟环境。
