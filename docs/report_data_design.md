# 网站报告数据设计草案

当前目标以[五表 JSON 存储与报告生成流程](report_pipeline_plan.md)为准，包含[建库稿](../backend/schema/report_json.sqlite.sql)、[请求样例](examples/report_flow_requests.json)和[明细、草稿与统计结果样例](examples/report_projection_example.json)。以下早期设计保留作旧服务和迁移参考。

更新：2026-11-16。状态：总体设计，启动指标后端已实现；当前能力及限制见 [实现状态](implementation_status.md)，生产 DDL 与部署方案尚未定案。

本文件为总体入口。详细定义以以下配套文件为准（替代下文早期字段命名与待审查说明）：

- [工程结构与验证约定](project_structure.md)：单仓库 front/backend/docs 分工、分层和黑盒优先验收。
- [指标字段与统计规范](report_metric_catalog.md)：已启用模块的字段族、展示形式、旧实现差异及新统计规则。
- [上传与展示 API 契约](report_api_contract.md)：批次/设备登记、幂等上传、修订、查询、导出与缓存。
- [数据库设计](report_database_design.md)记录当前运行库和历史十二表草案。
- [运行库 DDL](../backend/src/report_platform/infrastructure/migrations/002_dynamic_model.sql)：SQLite 本地联调结构。
- [完整启动样例](examples/report_contract_example.json)：人工构造的上传及页面响应，不是真机响应。

新展示契约统一使用 source、dimensions、values、units、quality；例如 values.response_time 搭配 units.response_time=ms。下文 response_time_ms 等为早期说明性命名，不作为最终 API 字段。

## 1. 设计依据与边界

网站的报告内容以 `D:/dev/projects/test_framework-agent/src/exfw/models/dynamic/report` 为参考。数据库、上传契约和展示契约重新设计，测试框架可配合调整；旧接口仅用于了解来源及制定兼容策略，不作为新设计的硬约束。

已审查数据集组装、Trace/Log 路由、启动/点击处理器、雷达、内存/IO、IOStat、自启处理器及总览关键公式。具体字段与来源见指标规范；真实样本对照、解析器源单位和实机版本字段仍待核实。

## 2. 当前报告内容

根据 `ReportGenerator.generate_report` 的实际调用，报告覆盖：

| 模块 | 解析指标路由 | 网站设计方向 |
|---|---|---|
| Trace 启动 | startup_transition | 明细、响应汇总、Activity 耗时、启动类型耗时、包名耗时 |
| Trace 应用内点击 | click_transition | 点击明细及按应用/进程、Activity、用例汇总 |
| Log 性能雷达 | parse_radar_log | 原始桶明细、Activity/动画类型聚合 |
| Log 内存与 IO | parse_io_measure、parse_proc_memory、parse_dumpsys_meminfo、parse_jank_log | 快照、来源分离的内存日志、分层 IO 分布 |
| Log IOStat | parse_io_stat | 块设备累计快照及有效覆盖区间增量 |
| Log 自启 | parse_adb_log | 设备内事件、进程/原因统计及连续高频片段 |
| 结果汇总 | 各处理器的 summary_data 与 test_info | 测试上下文及跨模块汇总 |

目录中存在的其他 sheet 文件不能直接视为当前生成入口已启用的报告能力。

## 3. 三层数据契约（提案）

1. 上传层：批次、设备环境快照、稳定用例身份、执行状态、采集上下文和原始 Log/Trace 解析结果。保存来源单位、解析器版本、稳定结果标识；上传重试不增加样本。
2. 存储层：采用五张业务表。设备任务关联批次与版本；case_results 按任务、轮次、用例名去重，并保存分开的 log_result、trace_result JSON。
3. 展示层：服务端将原始结果转换为具名对象、明确单位的样本，并按筛选条件生成统计。页面和导出复用同一数据契约及统计实现。Excel 的二维行、合并单元格和列名不直接充当 API。

数据库保存原始可追溯数据，展示结果可重建；无需把所有展示字段变成数据库列。

## 4. 网站报告集合（提案）

报告元数据包含：schema_version、run_id、所选 task_ids、各任务 data_revision、转换器版本、统计版本、数据完整性状态和可用指标目录。

报告上下文包含：批次名称和时间、设备与系统快照、应用信息、用例与执行状态、操作统计、场景和采集记录。大体量样本按选定任务和指标分页读取，元数据不携带全部 JSON。

公共样本上下文包含：sample_id、result_id、task_id、case_name、round、artifact_id（可空）、serial、scene、package_name、app_version（可空）。sample_id 必须在相同数据修订内稳定，不能用当前页行号生成。应用版本缺失时应标记为未知，不能据此宣称跨版本对比条件一致。

公共统计结果包含：group_by、分组键、metric、unit、count、avg、stddev、min、max、p25、p50、p75。按需支持分布区间和高值样本引用；不同指标不强制拥有同一组统计。返回实际筛选条件及数据修订，以便复现和导出。

## 5. 首版启动样本（提案）

在公共上下文外增加以下具名字段：

| 展示字段 | 当前来源 | 约定 |
|---|---|---|
| trace_name | trace_name | 名称用于显示，独立 artifact_id 用于关联 |
| scene | scene / description / 本地 Trace 采集记录 | 新上传需要携带，不能依赖服务端读取 runner 本地目录 |
| package_name | new_package | 包名为分组键，应用展示名另行映射 |
| activity | new_activity | 与包名一起识别 Activity |
| startup_type | startup_type | cold、warm、hot、unknown；保留原始值供追溯 |
| response_time_ms | response_time | 当前报告按 ms 展示，须从解析器和样例验证源单位 |
| spend_time_ms | spend_time | 当前报告按 ms 展示，须从解析器和样例验证源单位 |
| thread_states_ms | thread_states | 来源为 ns，转换一次；新字段不沿用带 _ns 的旧显示名 |

thread_states_ms 使用 running、runnable、uninterruptible_sleep、interruptible_sleep、uninterruptible_io_sleep、uninterruptible_non_io_sleep 等键；最终映射由字段规范明确。原始线程状态保留在解析 JSON。

展示缺失数值使用 null；界面可显示“—”。不能用 0 或字符串“—”参与统计。各指标独立计算有效样本数量。

## 6. 启动展示与统计

- 明细：设备、轮次、用例、Trace、场景、包名、Activity、启动类型、响应、耗时、线程状态。
- 响应汇总：按包名，基础统计、响应区间分布、高值样本。
- 耗时汇总：按包名 + Activity，统计耗时及线程状态；另有包名汇总。
- 启动类型汇总：按包名 + Activity + cold/warm/hot；all 为全部有效样本的独立聚合，包含未知类型，不能与分类结果重复累加。
- 设备及轮次在筛选后默认合并统计；后续可增加显式分组，不应无提示改变原报告口径。
- 样本标准差使用 ddof=1，单样本为 0；无有效样本时 count=0，其他数值为 null。
- 新统计采用线性插值分位数、保留计算精度后展示舍入，线程状态保留小数 ms。详细算法及与旧报告的差异见指标规范第3节。

已发现的旧报告边界问题：响应分布实际判断为 (155,245]、(245,390]、(390,+∞)，最后一列标题却写 >=390。新设计必须用明确的区间边界生成标签，最终阈值需在统计规范中确定。

## 7. 测试框架需要配合的方向

- runner 生成整批 run_id，登记名称；每设备 task_id 归属批次并上传环境快照，目录按设备完整型号组织。
- 上传任务、轮次、含参数的用例名和执行状态；整轮日志使用保留名 __round_logs__。
- 将场景、Trace 采集上下文及报告使用的其他本地上下文纳入契约，具体清单继续从 build_test_info 和各处理器反查。
- 声明 payload schema、解析器版本及指标单位，上传应用版本（能够采集时）。
- 定义幂等更新、补传、重解析与 data_revision 的递增规则。

已完成已启用模块的报告字段清单、统计规则、上传/展示契约及五表 SQLite 运行库，并提供启动完整样例。启动指标后端已实现契约校验、转换、查询与统计，运行库迁移独立维护于 backend/src/report_platform/infrastructure/migrations。前端已通过真实接口完成启动报告闭环，下一阶段核对真实样例，再扩展其他模块。

## 8. 本轮验证与未决项

设计原型已通过示例身份关联、ns→ms 转换、五张业务表创建及关键拒绝约束检查（重复目录版本、重复结果、孤立任务、整轮操作统计、无效 JSON、错误 JSON 形状和删除被引用批次）。工具现归属 `backend/tools/validate_design.py`，验证只使用内存数据库，未修改框架或现有服务。这是设计校验，不是接口或页面黑盒验收。

后端首版已通过4组真实 HTTP 黑盒验收，前端已完成合成数据的浏览器验收，一键启动方式见 front/README.md。生产选型、认证部署、产品映射和实机版本字段仍未定；真实解析单位、雷达桶定义/覆盖时间、自启关联窗口需要补齐证据。真实设备数据端到端核对尚未完成。人工修正及可复现历史归档留在后续阶段，需要增加历史与审计存储。
