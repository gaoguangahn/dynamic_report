# 五表 JSON 存储与报告生成流程

五表方案已接入 v3 服务，旧接口和旧数据库独立保留。运行入口见[后端说明](../backend/README.md)，字段与限制见[接口契约](report_api_contract.md)。依据为 test_framework-agent 当前动态模型源码、metric_parser 2.0.8 和 docs/example.xlsx。具体指标与工作表对应关系见[Excel 对照](report_excel_alignment.md)，其中十二表方案仅作历史参考。下文类型草图和缓存方案为设计参考，实际首版使用 ReportDataset、ReportResult 和模块字典，网页整份加载。

## 1. 分工与数据流

```text
测试框架 capture → analyse → result/processor → 上传用例、轮次和会话
                                      ↓
                            五表库保存原始解析 JSON
                                      ↓
           读取指定报告绑定的任务 → 组装 ReportDataset
                                      ↓
                按模块生成有来源标识的明细 → 应用修改和排除
                                      ↓
                  模块统计 + 第 0 页 → ReportResult
                       ├─ Web 查询 → 明细、统计行、下钻、汇总
                       └─ Excel 写入 → 原报告的工作表与格式
```

只在测试端解析 Trace 和日志。服务端不需要手机、解析库、源文件路径或 Excel 模板作为查询数据源。首次开发用同一组本地 JSON 导入验证，之后在线上传复用同一组装逻辑。网页和 Excel 的共同边界是计算后的报告内容。

## 2. 抓取、解析与上传

框架相对路径均从 src/exfw/models/dynamic 起算。

| 时机 | 框架现状与推荐提交内容 |
|---|---|
| 创建任务 | runner 为整个批次生成一个 task_id，将同一份任务信息传给设备进程。各设备上传时幂等登记。任务名取 runner.name 或系统版本号。 |
| 注册设备 | 每台设备按任务 ID 与 SN 登记，提交系统版本与设备详情，获取 device_id。同一任务限制为一个型号。 |
| 轮开始 | capture/profile.yaml 启动 jank_log、events_log、adb_log、dmesg_log。实际解析以 analyse/profile.yaml 为准 |
| 用例开始及执行 | 采集 IOStat、ProcMemory、雷达及操作 Trace。保存 Trace 名和 description，记录 action_stats。应用启动、退出、点击、拍照按当前 profile 分派 |
| 用例结束 | 采集 IOMeasure、IOStat、雷达、ProcMemory。异步解析并保存 trace_name、scene 与解析数据。同一设备内按轮次和 case_id 等待 teardown 最终执行结果与解析结果均落盘，随后携带动作次数异步上传一次。 |
| 轮结束 | 保存 DumpsysMeminfo 与本轮日志。解析完成后立即通过独立轮次接口异步上传，空日志传空数组。 |
| 设备结束 | 等待解析和上传队列排空，核对用例与轮次，补传未确认项。pytest 会话汇总落盘后提交 duration、summary.total、summary.passed 及完成状态。 |
| 任务结束 | 校验设备结束状态、用例与轮次到齐情况，标识部分失败和缺失。事务内冻结输入，返回注册时已创建的原始报告 ID。重复结束请求返回同一报告 |

框架 result/processor.py 已经产出 trace_result、log_result。Trace 的 data 通常为列表，兼容单对象。日志 data 按方法名组织，一个文件可部分成功。原样保留成功、错误、阶段、来源文件名、时间、未知字段，按成功的子结果进入报告。缺失、失败和有效的 0 要区分。只采集、未配置解析的方法不自动出现在页面。

本地导入读取 task_result.json 定位各设备，用 session_result.json 和 parsed_results.json 按 local_run_id、轮次和 case_id 对齐并核对 nodeid。线上每次提交已组装的一条用例即可。兼容本地复数键 trace_results、log_results 和在线单数键，归一化后只存一套。场景、完整动作计数和设备会话摘要是必需上下文，详见 report/data/local_results.py、data_loader.py、data_transformer.py。

## 3. 五张表与边界

[独立 SQLite 建库稿](../backend/schema/report_json.sqlite.sql)只面向空库。[合成请求](examples/report_flow_requests.json)的各顶层字段代表不同请求，按照下表执行。样例从第 2 轮截取一个用例，示例主键仅用于串联阅读，客户端必须使用实际返回的 ID。

| 请求体 | 拟议路径（省略 /api/v3） | 返回与约束 |
|---|---|---|
| task | PUT /tasks/{task_id} | 任务 ID 由框架在并行调度前一次生成，与请求体 id 一致 |
| device | PUT /tasks/{task_id}/devices/{serial} | 返回设备 ID，按任务和 SN 去重 |
| case_result | PUT /devices/{device_id}/rounds/{round}/cases/{case_name} | 用例名按路径段编码，轮次及名称与正文一致，trace_result、log_result 映射到库中复数列 |
| round_result | PUT /devices/{device_id}/rounds/{round}/logs | 空列表代表该轮已提交且无日志，缺少该行代表未提交 |
| device_finish | PUT /devices/{device_id}/completion | 校验用例摘要和会话时长，返回未完成项 |
| task_finish | PUT /tasks/{task_id}/completion | 在同一写事务核对任务状态、冻结来源并返回原始 report_id |
| query、copy、save | 见第 5 节 | query 读取原始版，copy 在原始版上改值另存，save 在新副本上排除同一行，revision 从 1 变成 2 |

所有连接启用外键。写入用例、轮次或设备时由应用层在同一写事务确认任务仍为 running。覆盖报告的 SQL 同时限定 id、revision 和 parent_id IS NOT NULL，检查受影响行数。另存也要核对来源 revision，子报告继承规则版本，独立保存编辑集合。旧报告被再次覆盖时，子报告不会跟随变化。

| 表 | 建议字段 | 唯一性和查询 |
|---|---|---|
| tasks | id, model_code, task_name, status, started_at, finished_at | 索引 (model_code, started_at, id) |
| devices | id, task_id, serial, version_code, status, environment JSON, duration_seconds, case_total, case_passed | 唯一 (task_id, serial) |
| case_results | id, device_id, round, case_name, status, started_at, finished_at, action_stats JSON, trace_results JSON, log_results JSON | 唯一 (device_id, round, case_name)，基于同轮同名只执行一次的约定。参数化名称须完整 |
| round_results | id, device_id, round, log_results JSON | 唯一 (device_id, round) |
| reports | id, task_id, name, parent_id, excluded JSON, edits JSON, revision, rules_version, created_at, updated_at | 索引 (task_id, created_at, id)，每任务只允许一条 parent_id 为空的原始报告 |

每条 trace_results 直接保存 trace_name 和 scene，采集时间等上下文保留在框架本地。原始结果按用例或轮次保存，查询字段和外键独立建列。没有每指标一张表，也不把整次任务写成一个巨型 JSON。SQLite 用带 json_valid 和根类型约束的 TEXT。新增解析字段可直接存储，展示时再补映射和计算。

**任务注册即创建原始视图，查询和生成 Excel 均不依赖完成通知。** 任务进行中，按唯一键幂等写入，重复相同内容成功，冲突数据需显式修正。完成后同内容重试可确认成功，拒绝原位覆盖。第一版补传或重新解析创建独立任务。若必须保留同一任务下的多份原始输入，再引入不可变来源修订，不能只存哈希。

## 4. 后端数据类与前端契约

原框架已有 report/data/data_models.py 的 ReportDataset、ActionStatsSummary。沿用业务划分，后端使用 Python dataclass 组织内部对象，HTTP 边界使用 Pydantic 输出模型。前端仅依赖 JSON 契约，不导入后端代码。

| 层 | 数据类示意 | 责任 |
|---|---|---|
| 输入 | CaseInput、RoundInput、DeviceSession | 校验标识、状态、时间和 JSON 外层，保留未知解析内容 |
| 上下文 | TestInfo、ActionStatsSummary、ReportDataset | 汇集设备、轮次、用例、描述、动作分母和成功解析项，按来源分派 |
| 明细 | StartupRow、ClickRow、RadarRow、ProcMemoryRow、RoundMemoryRow、IOStatRow、IOMeasureRow、ProcessEvent | 按业务含义选字段、转单位、提供稳定 row_id。只有需要展示或参与计算的数据进入这些类 |
| 结果 | ReportResult、SummaryMetric、各模块结果 | 保存任务概况、指标键、标准、单位、数值、分子分母和必要的明细、分组结果、质量提示。复合值用数组表达 |
| 对外 | ReportOverview、DetailPage、GroupPage | 返回当前视图需要的列定义和记录，隐藏未使用的解析字段、文件路径和内部索引。Excel 写入器直接读取 ReportResult |

[点击响应完整示例](examples/report_projection_example.json) 是合成数据。原始 response_time 为 72，launching_dur 为 87.2，页面点击响应取 72。running_dur_ns 为 12500000，原表口径先截成 12 ms。编辑响应为 80.5 后，明细、分组均值、第 0 页和导出都使用 80.5，原始 JSON 不变。展示两位小数，存储不按展示精度截断。

### 最小数据类和函数边界

以下是类型草图。列名、排序、单位和可编辑性由模块定义一次，明细只传对应值。查询时不要把 Python 内部对象直接序列化给页面。

```python
@dataclass(frozen=True)
class ClickRow:
    row_id: str
    context: OperationContext  # 设备、轮次、用例、Trace、场景
    package: str
    activity: str
    type: str
    response_ms: float | None
    threads: ThreadTimes     # 六项线程状态，原始 ns 仍留在库里

@dataclass(frozen=True)
class RadarRow:
    row_id: str
    coverage_id: str         # 关联该日志的覆盖秒数，避免按条目重复计时
    context: CaseContext
    comment: str
    activity: str
    animation_type: str
    marks: tuple[int, ...]
    counts: tuple[int, ...]

@dataclass(frozen=True)
class SummaryMetric:
    key: str
    scene: str
    label: str
    unit: str | None
    value: float | tuple[float | None, ...] | None
    standard: str | None
    numerator: float | None = None
    denominator: float | None = None
    sample_count: int | None = None

def load_dataset(task_id: str) -> ReportDataset: ...
def calculate(dataset: ReportDataset, changes: ReportChanges, rules: ReportRules) -> ReportResult: ...
def query(result: ReportResult, request: ReportQuery) -> DetailPage | GroupPage: ...
def write_excel(result: ReportResult, output: BinaryIO) -> None: ...
```

例如 ClickRow.context 在 HTTP 输出中展平为设备、轮次和场景等列，threads 展平为 running_ms 等列。coverage_id 仅供计算。ReportResult 按模块保留带排除状态的明细和有效样本集合，summary 存有序 SummaryMetric 列表。页面查询和 Excel 固定分组都调用同一个模块统计函数，写入器只负责列映射、格式和工作表顺序。

### 各模块如何生成

| 模块 | 来源和关键口径 | 输出 |
|---|---|---|
| 报告概况 | 按设备会话取最大有效 duration，合计 passed 与 total 后求通过率。任务时长不当作雷达覆盖时长 | 第 0 页顶部设备信息和测试概况 |
| 启动 | startup_transition，包名、Activity、冷温热、场景、响应、耗时、6 项线程读数。按 report/configs/app_map.json 映射应用名 | 网页一个模块。工作表 1、2、3、3.1、4 用同一组明细的不同统计 |
| 点击 | click_transition 取 response_time。CameraPhoto 经 startup_transition 解析后路由至点击，兼容 thread_state 和 thread_states | 页 5、6，按用例、包名、Activity 等联合统计 |
| 雷达 | 按日志保留 time，按条目保留 Comment、Name、Type、Marks、Counts。归一化 Activity，匹配档位后累加。以动作次数和日志时长计算比率 | 页 7–9。展示 ANIMATOR、FLUENCY。普通 fling 和未启用的解析项保留原文 |
| 内存 | 用例 start/end 分开，数值字符串按字段解析。轮次 Dumpsys 与 Jank 计数按设备和轮次关联，不能重复摊到每个用例 | 页 10、11，分开快照、均值、计数 |
| IO | IOMeasure 按 FS、BLK、SCSI 汇总慢读分子和读数分母。IOStat 用 Timestamp 取设备边界，保留两端来源 | 页 12–14，设备差值再跨设备平均。精确比值与显示百分数分开 |
| 自启与清理 | 逐条解析启动、清理和 iAware 行，先匹配再统计进程、原因和高频段。保留原事件引用，不能只存最终次数 | 页 15，总量在上，进程统计和时间段可下钻到事件 |

原框架 report/report_generate.py 的六组 process_all_* 负责产生 sheets_data 和 summary_data。网站将纯计算从 Excel 写入中抽出，不依赖框架本机路径。将 summary_sheet.py 中的指标计算移到共享汇总模块。第 0 页按样例 106 项顺序、标准和值核对。第 0 页用总体标准差，分组页按各自原函数处理，如点击 Std 用样本标准差。无数据不生成虚假的统计值。退出动效等原样保存，未被样例展示的解析器不自动创建“其他采集”页。

**雷达例子。** 同一份 actionstats 日志可返回三个方法，time 只计一次，包括有覆盖时长但没有卡顿条目的日志。应用内滑动轻微卡顿次数取 FLUENCY 第 1 档（从 0 开始），除以 action_stats.swipe 合计再乘 100。样例为 7 / 2431 × 100 = 0.29。千小时率另用未舍入的 BD 秒数。排除一条 BD 记录只改变它贡献的各档计数，不能扣掉一次操作或整份日志覆盖。动作键与五种动效场景映射见 Excel 对照。

## 5. 报告查询、编辑与导出

服务仅提供 /api/v3 业务接口。上传侧依次登记任务、登记设备、按设备和轮次 PUT 用例或轮次日志、结束设备、结束任务。下表路径省略前缀。

| 操作 | 接口 | 返回或行为 |
|---|---|---|
| 目录与报告列表 | GET /tasks、GET /tasks/{task_id}/reports | 型号、任务名、报告名和修改数量。只查元数据 |
| 打开报告 | GET /reports/{id} | 报告名、revision、概况、汇总和模块清单 |
| 明细、分组、下钻 | POST /reports/{id}/query | module、view、filters、group_by、measures、methods、sort。下钻复用同一过滤和组键，选中具体指标时只返回有效样本 |
| 草稿预览 | POST /reports/{id}/preview | 传入 revision、完整排除和改值清单、当前查询条件。仅返回受影响的概况和当前视图，不写库。后续查询带相同草稿 |
| 保存 | PUT /reports/{id} | 按 revision 条件更新派生报告，冲突返回 409 并保留草稿 |
| 另存为 | POST /reports/{id}/copies | 报告名和完整草稿，复制规则版本，产生独立报告。原始报告保存走此流程 |
| 导出报告 | GET /reports/{id}/excel?revision=… | 固定已保存修订生成 xlsx，修订过期提示刷新。有草稿时先保存或另存 |

- 以用例或轮次主键、产物在已入库数组中的位置、方法名、条目路径生成不透明 row_id。允许同名 Trace，数组位置由后端确定，不要求测试框架上传额外样本编号。禁止使用排序后行号。
- 草稿按 row_id 和允许编辑的字段记录修改，校验归属、单位、有限值、计数整数及分子分母约束。先应用改值，再排除，再执行事件匹配和统计。原位显示被排除行供恢复，统计下钻仅保留有效行。派生均值、比例及身份字段不可直接修改。
- 局部筛选只影响当前视图，不改变全报告汇总或导出。保存只更新 reports，不复制用例 JSON。原始版只读。规则版本绑定统计逻辑、标准和应用映射，跨版本复现须保留旧规则实现或冻结结果。
- 从任务批量读取设备、用例和轮次，避免每用例一条 SQL。首次构建时按报告范围复用标准化明细。缓存使用任务、报告、修订及规则版本，草稿独立计算。优先缓存概况和按需加载的模块，依据真机任务体积、首屏时延和内存实测决定是否预取全量。
- 导出只提交报告标识和修订。后端调用固定的 Excel 写入函数，复用模块计算并按原工作表组织。不执行浏览器传入的脚本，不把网页已筛选的行作为导出源。框架本地的 BD 卡顿 Trace 归档依赖源文件，独立于网站报表导出。

## 6. 实施与验收顺序

从仓库根目录执行 `backend\.venv\Scripts\python backend/tools/check_report_json_schema.py`，用独立内存库验证建库稿和合成请求的字段、关联以及报告写入约束。该脚本不启动 HTTP 服务，不触碰演示库。

1. **输入对齐。** 用同一次运行的 task_result.json、各设备 session_result.json 和 parsed_results.json、Excel 做固定样本。核对设备、用例、轮次、失败记录、动作键和 BD 时间覆盖。缺失项记录差异，不从 Excel 总数反填。
2. **新库与适配。** 独立测试库建五表，先验证本地导入、重复上传、异步完成和冻结，框架已接入 v3，旧库不做迁移。
3. **先贯通启动和点击。** 从数据库到明细、分组、第 0 页、Excel。验收 CameraPhoto、同名多样本、缺失值、线程单位和标准差。再接雷达、内存、IO、自启与清理。
4. **接网页。** 使用 Excel 预览已有组件和版式，替换数据来源。比对列、维度、默认视图和排序，保留抽屉、改值、排除、恢复、覆盖与另存。隐藏对比入口。
5. **整体验收。** 同一输入逐项比对 106 个汇总项及原工作表。排除、恢复、修改后分别验证网页、导出和原始版。测一次真实任务的读取耗时、响应大小和峰值内存，再决定优化。现有 check_excel_reference.py 只能核对样例内部的 52 项非雷达值与 48 个雷达分子，不能替代同源验收。
