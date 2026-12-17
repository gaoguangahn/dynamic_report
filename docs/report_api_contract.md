# 上传与网站展示契约

## 五表服务 /api/v3

### 目录删除

- 任务目录返回设备数 `device_count`。报告列表中 `parent_id=null` 的记录是原始报告。
- `DELETE /tasks/{task_id}?original_id={原始报告ID}` 在一个事务内永久删除任务、设备、用例结果、轮次结果和全部报告。允许删除未结束任务，删除不停止测试端，重新登记会创建新任务。原始报告 ID 不匹配时返回 409。
- `DELETE /reports/{id}?revision={当前修订号}` 只删除指定副本。直接子版本转挂至其上一级，保留各自的完整修改集与修订号。删除原始报告或修订号过期返回 409。
- 两种删除成功均返回 204，无响应体。目标不存在返回 404。删除仅影响平台数据库，不删除测试机本地文件。

### 上传与展示

动态模型 runner 和直接启动 pytest 共用 YAML 的 `test_models.dynamic_model.analysis.enabled`、`test_models.dynamic_model.upload.enabled` 以及顶层 `execution.name`、`execution.output_dir`、`execution.rounds`。在框架 `server_config.py` 中修改 `REPORT_SERVER_URL`，默认 http://127.0.0.1:8000。

runner 向每个 pytest 子进程传递同一个 `--task-id`。外部调度平台也可传入统一 ID。各设备的启动时间可以不同，任务沿用首个注册时间。相同 ID 的型号和任务名必须一致。每个设备完成增量上传和补传后提交设备完成状态。指定 ID 时调度方可统一关闭任务，runner 已内置该调用。独立 pytest 未指定 ID 时自动生成 ID，开启上传后自行结束任务。

注册任务后即可打开原始报告。网页刷新、预览和生成 Excel 各自读取请求开始时已提交的数据，均不触发任务完成。上传中的设备先用已入库用例统计，设备完成后使用最终会话摘要。设备完成请求可携带 `result_order`，包含 `testbed` 和按解析文件顺序排列的 `rounds` 数组，每项包含 `round` 和用例名列表 `cases`。这部分仅用于还原本地工作簿的行序。缺失时按入库顺序及轮次排列。

用例上传时，`trace_result` 的每一项携带 `trace_name`（文件名）和可选的 `scene`（场景），与 `metric`、`success`、`data` 同级。同一文件的多个解析结果各自携带场景，缺失时显示为空。用例顶层不接受 `traces`，传入时返回 HTTP 422。

上传顺序、路由和字段见[五表报告流程](report_pipeline_plan.md)及[合成请求样例](examples/report_flow_requests.json)。启动后在后端 /docs 查看实际请求模型。任务完成后冻结，设备结束前须上传每轮 logs，空轮日志用空数组。设备总数、通过数不匹配时 completed 返回 409，partial 可保存不完整结果。

- GET /tasks 与 GET /tasks/{task_id}/reports 返回目录与报告列表。GET /reports/{id} 返回 header、metrics、tables、totals、warnings、versions 及修改集合。前端一次拿到报告，模块筛选、统计和抽屉在浏览器复用工作簿组件。
- POST /reports/{id}/query 可按模块名称查明细或用 startup、click 查询。均值类支持 Avg、Std、Min、Max、25%、50%、75%，合计类支持 Sum。专用的设备汇总使用 tables[].deviceRows。首版无分页或服务端排序。请求需 revision。可传 draft，修订需与查询一致。
- POST /reports/{id}/preview、PUT /reports/{id}、POST /reports/{id}/copies 提交 revision、excluded、edits，另存另带 name。行使用 tables[].rows[]._id，指标使用对应 measures 键。点击的 dur 是 response_time，线程字段保留 _dur_ns 列名，展示与修改单位均为 ms。原始版不能覆盖，修订冲突返回 409。
- GET /reports/{id}/excel?revision=1 下载对应已保存修订。规则版本 excel-1。网页的筛选条件不传给导出。
- POST /reports/{id}/excel 接收 revision、excluded、edits。直接用当前草稿生成 Excel，不保存版本。已保存的版本在任务关闭前也会纳入新增的用例。
