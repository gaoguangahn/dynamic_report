# 动态模型数据库

当前 v3 采用[五表 JSON 存储与报告生成流程](report_pipeline_plan.md)，运行 DDL 见 [005_report_json.sql](../backend/src/report_platform/infrastructure/migrations/005_report_json.sql)。下文十二表和旧服务的版本表仅用于回看历史设计。

## 早期十二表草案

新版以完整设备型号和自定义任务名为目录入口。同一型号可重复使用任务名，由任务 ID 区分每次测试。系统版本保存在参测设备的环境快照里。

共 12 张业务表，完整字段见 [SQLite 建表稿](../backend/schema/task_report.sqlite.sql)。三张基础表为 `test_tasks`、`task_devices`、`case_results`。六张用例级指标表以 `case_result_id` 关联用例，分别保存操作计时、操作动效、性能雷达、IO 快照、IO 分层延迟和系统内存快照。三张轮次级指标表以 `task_device_id + round` 关联参测设备的轮次，分别保存整轮内存数据、Jank 指标和系统事件。

- 参测设备在任务内按 SN 唯一。用例按参测设备、轮次和用例名唯一。
- 两张 IO 表使用固定数值列。IOStat 按块设备和采集阶段区分前后读数，IOMeasure 按层保存延迟区间计数。
- `proc_memory` 保留实际采到的阶段。原文件可能只保留结束快照，缺少开始数据时按缺失处理。
- `jank_log` 用类型区分整轮次数与逐条耗时。系统事件的 `details` 存 JSON 对象，可放 Activity 或原始日志行，时间和数值按解析结果选填。
- 各模块独立读取指标，后端组装一份报告。网页一次加载结构化数据，筛选和切换在内存中完成。已完成任务可复用报告快照，补传或重新解析后更新。快照是派生数据，12 张表计数针对业务数据。

## 报告版本与样本排除

当前五表运行库已接入 [003_versions.sql](../backend/src/report_platform/infrastructure/migrations/003_versions.sql)，启动时幂等建三张表。下方「目标库增量」仅描述未来切换至 12 表后的建议。

- report_versions 按 run_id 分配 version_no。第一次打开保存 V0。用例 ID、设备序列号和结果内容哈希组成 source_revision 的输入。来源变化后打开会冻结另一份原始版，编号继续递增。每个来源仅原始版保存压缩的明细快照，派生版记录 parent_id 并复用快照。
- report_exclusions 以 version_id 和 sample_id 为联合主键。样本身份由服务端在生成快照时确定，页面只回传 _id。校验排除范围、分配版本号、写入完整集合使用同一写事务。
- 当前没有账号权限模块。rules_revision 固定为 1，读取时使用当前统计代码重算。未来修改口径前需按修订保留算法或冻结汇总，才能复现旧口径。

同一次测试可保存多份报告。report_changes 按 version_id 保存 revision 和 edits。旧报告没有此行时修订为 0，数值修改为空。覆盖时先核对修订，再在一个写事务里替换排除集合与修改值并增加修订号。另存时复制完整修改集合，后续编辑互不影响。

### 编辑、恢复和导出

1. 左侧按型号和任务展示，右侧列出该任务全部报告。混合型号批次在多个型号下指向同一批次，报告包含整个批次。
2. 排除以明细行为单位。明细保留原行，统计和导出忽略整行。双击可改已有数值，提交时校验样本、字段和非负有限值。采集快照不变，恢复单元格时移除对应覆盖项。
3. 原始报告保留为对照，首次保存需要为副本命名。其他报告可覆盖保存或另存。覆盖前的编辑状态不再单独存档，需要保留时用另存为。
4. 网页预览和 Excel 按同一顺序先应用改值，再过滤排除行并重算。筛选不影响导出。草稿仅在当前页面保留。

### 目标库增量

| 表 | 建议字段与约束 |
|---|---|
| report_versions | id 主键，task_id 关联 test_tasks，version_no 在任务内唯一（0 为原始版），name，parent_version_id 可空，source_revision，rules_revision，created_by，created_at |
| report_exclusions | version_id 关联 report_versions，source_kind 为受限的指标来源类型，source_id 为该类型内的记录 ID，三列联合主键，可选 reason |

每版保存完整的排除集合，读取无需递归追溯父版本。source_kind 由服务端白名单映射到来源表，禁止把客户端参数拼入 SQL。跨表记录归属由服务端沿用例或设备关联校验，父版本须同任务同来源修订。按版本读取清单，按来源类型分别过滤。原始版清单为空。

两张增量表以原始数据及统计规则可追溯为前提。可冻结已完成任务，补传或重新解析时另存一份不可变的原始快照，所有基于它的版本共用。修订号本身无法还原被覆盖的数据，现有可刷新的报告缓存也不能代替历史快照。若规则不能保留旧实现，应一并留存当时的汇总结果或生成文件。

现有五表库每个用例可含多条样本，不能仅用 case_results.id 定位待排除行。接入前需提供在同一来源修订内稳定的 sample_id，或迁移到目标明细表。排除不使用显示行号、排序位置或可重复的 Trace 名。IOStat 若需支持重算，必须保留采集时间和设备边界。仅有预汇总结果的 Excel 预览不支持可靠重算。

## 现有运行库

SQLite 运行库使用五张业务表。当前 DDL 见 [002_dynamic_model.sql](../backend/src/report_platform/infrastructure/migrations/002_dynamic_model.sql)，上传及查询见 [HTTP 契约](report_api_contract.md)。

| 表 | 字段与关系 |
|---|---|
| device_models | model_code 主键，例如 BVL-AN00；创建和更新时间 |
| software_versions | id；model_code 外键；version_code 为完整版本；同型号下版本唯一；创建和更新时间 |
| test_runs | run_id；name、note、status、起止时间；registration、data_revision；创建和更新时间 |
| device_tasks | task_id；run_id、version_id 外键；serial、status、起止时间；environment、registration、data_revision；创建和更新时间 |
| case_results | 自增整数 id；task_id、round、case_name 三列唯一；execution、action_stats、log_result、trace_result、content_hash、updated_at |

版本归属在设备任务上，一个批次可包含多个版本。前端型号和软件版本直接显示编码。模型、版本和批次目录查询不读取性能 JSON。

## 测试结果

- 一条记录是某设备任务某轮的一个用例。整轮日志使用保留用例名 __round_logs__，此类记录无 action_stats。
- id 是首次入库顺序。执行时间看 execution.started_at。重传和重解析复用该 id。
- 两个解析 JSON 数组按产物、指标和样本分层。samples[].values 保留旧解析字段，产物元信息保存采集阶段、范围、解析器版本及单位。
- content_hash 同时用于重复请求判断和结果 ETag。更新通过 If-Match 校验，结果与批次/任务 data_revision 在同一事务更新。registration 保存首次登记内容，以便状态变化后仍识别登记重试。
- SQLite JSON 列是带类型检查的 TEXT。时间保存为 UTC RFC3339。外键使用 RESTRICT。

## 迁移

版本 1 运行库由启动程序在一个事务内升级。迁移保留批次、设备、软件版本 ID、旧结果整数 ID 和解析数据，剥离已废弃的目录、用例及登记字段。旧库存在步骤结果、非法用例名，或折叠后出现结果/版本唯一键冲突时，迁移回滚。旧测试服务的 /api/v1 与这里的平台运行库各自独立。
