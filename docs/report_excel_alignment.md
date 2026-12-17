# 从动态模型解析结果到网页报告

基准为 test_framework-agent 的 docs/example.xlsx、动态模型当前源码和 metric_parser 2.0.8。已核实本项目 front/src/features/report-preview/example.xlsx 与该文件字节相同。二者对应同一份样例，当前演示库是另一次合成测试。本文是对照结果与改造设计，未迁移运行库。

## 一、原始输入

框架使用 src/exfw/models/dynamic 下的 capture/profile.yaml 确定阶段，analyse/profile.yaml 确定启用的方法。解析库源码可在框架 .venv/Lib/site-packages/metric_parser 读取，vendor 保留安装包。当前 profile 启用 3 个不同的 Trace 方法和 9 个日志方法。采集到 events_log、dmesg_log 不代表当前配置解析了它们。

框架的 report/data/report_dataset.py 同时调用本地解析结果加载、用例状态加载、Trace 元数据读取和动作计数汇总。核对一份完整任务只需以下轻量数据，保持父子目录和关联键一致即可。

| 文件 | 使用的数据 |
|---|---|
| 任务根目录 task_result.json | 参测子任务索引、设备归属 |
| 各设备子目录 session_result.json | 用例状态、时间、extensions.dynamic_model.action_stats |
| 同目录 parsed_results.json | local_run_id、rounds[].round、round_logs、cases[].case_name、trace_results、log_results |
| 同次生成的 Excel | 逐项核对报告结果和显示格式 |

按 local_run_id 校验会话，再按轮次和 case_id 连接用例，核对 nodeid。导入时可以把外部身份映射为内部用例主键。场景直接从解析结果的 scene 取，保留设备、轮次、用例和 Trace 名的关联。无需将原始 Trace、日志文件上传到报告数据库。日志明细和设备标识可以一致脱敏。

- Trace 每个产物外层有 trace_name、scene、metric、success、data 和 trace_info 等。成功的 data 通常是操作列表，兼容单对象。一份 Trace 可产生多条操作。
- 日志的 metrics 是方法名列表，data 是以方法为键的对象，可能部分成功。一次 BD 解析的多个方法共用同一时间覆盖。轮次日志独立于用例。
- 当前平台 /api/v2 需要 artifact.metrics[].samples[].values。与以上原始结构有差异。建议在后端建立导入适配层，让框架直接交付解析结果和必要上下文。失败或缺失要记录，不能补零伪造有效样本。

## 二、按业务粒度存储

沿用 [12 表草案](../backend/schema/task_report.sqlite.sql) 的任务、设备、用例与九类指标划分。下列是需要补齐的投影规则和字段，不能直接照搬草案。报告、排除和改值独立于采集事实。

| 事实与粒度 | 来源、保留字段 | 网页与 Excel 关系 |
|---|---|---|
| operation_timing，每次操作 | startup_transition 保存 new_package、new_activity、startup_type、op_start、response_time、spend_time、thread_states。click_transition 保存 new_process、new_activity、startup_type、op_start、response_time、launching_dur、wmshell、thread_state。计时用 ms，线程用整数 ns。增加 source_metric 保留原解析类型 | 页 1–4、3.1、5–6。点击 dur 取 response_time，launching_dur 独立保留。CameraPhoto 经启动方法解析，按框架规则归点击。线程值按原报告逐条截为整数 ms 再统计 |
| operation_animation，每次动效 | 启动结果与 exit_animation 的 animator_fps、animation_frames、transaction_frames，退出另含 animator_time。按来源操作关联，帧序列存数组 | 样例未独立展示 Trace 动效。不要把 Trace 动效当成第 0 页的雷达动效 |
| radar_metrics，每个 BD 条目 | 原始方法、Comment、Name、Type、Marks、Counts、规范化 Activity、来源日志唯一键。文件级 time 保留秒数并按来源去重，空 data 也要保留覆盖时间 | 页 7–9。原表仅取 animation 和 fluency 两类，普通 fling 保留待用。ANIMATOR 按 Activity + Type，FLUENCY 按 Activity。Numbers 计条目，各档累加 Counts，分档边界不同不能按序号直接相加 |
| proc_memory，用例阶段 | /proc/meminfo、/proc/vmstat、压力与 memcg 等，数字文本转数值，缺失转空。保留 start/end | 页 10。新版采集器已经分开 proc_memory_start.txt 和 proc_memory_end.txt。旧样例只有 304 行，不能推断每条都有前后两次。第 0 页 7 个容量均值、2 个 refault 均值、2 个 kswapd 合计 |
| dumpsys_meminfo，设备轮次 | 轮结束 RAM、GPU、ZRAM 等快照，关联设备 + 轮次 | 页 11。轮次内存与用例内存分开，轮次清理计数按其来源关联 |
| io_measure，用例和层 | FS、BLK、SCSI 各层 10 项计数，保留 log_name。共享同一来源标识 | 页 12。慢读比例为慢读总数除以总读数，原表为 0–1 比值保留 6 位。网页可显示两位百分数并保留精确比值和分子分母 |
| io_stat，用例和阶段 | Timestamp、stage、原始计数器、块设备信息。若解析未返回块设备，不得凭空指定 | 页 13–14。按设备时间最早、最晚做差，再跨设备取均值。缺边界、计数器回退要标注，禁止负数混入有效均值 |
| jank_log，设备轮次 | logcat日志.lmkd、JLOG475、JLOG480 为计数，type_jank 为逐条耗时，类型和单位分开 | 不给未出现在样例中的解析项自动建网页页签 |
| system_events，设备轮次下的事件 | parse_adb_log 的 startup_res、kill_res、iaware_res 逐行解析为时间、进程、事件类、原因、拉起方、方式和原文。merge_res 不重复计算 | 页 15。先解析再匹配 iAware，再按进程和原因汇总。高频段按同进程相邻间隔不超过 300 秒、至少 5 次识别。排除后重新匹配和分段 |

关键实现见框架 report/data/data_transformer.py、report/sheets/trace/data_analyse、report/sheets/log/data_analyse、report/sheets/summary_sheet.py 和 report/utils/report_util.py。

## 三、第 0 页的计算契约

| Excel 行 | 项数 | 口径 |
|---|---:|---|
| 3–9 | 7 | 启动响应总数、均值、总体标准差、冷温热均值、按 155/245/390 ms 分档的百次率 |
| 10–17 | 8 | 启动耗时总数、均值、冷温热占比和均值与标准差、按 1/2/3 秒分档的百次率 |
| 18–25 | 8 | 点击响应总数、均值、冷温热占比和均值与标准差、三档百次率 |
| 26–70 | 45 | 启退、通控、桌面滑动、负一屏、下拉搜索。每场景一项动作总数、四项每千小时率、四项百次率 |
| 71–79 | 9 | 应用内滑动。轻微取第 1 档，明显取第 2、3 档，严重取第 4 档起，明显加严重取第 2 档起。档号从 0 开始 |
| 80–91 | 12 | 启动与点击各 6 项线程均值/总体标准差。注意原明细表的列顺序和汇总不同 |
| 92–97 | 6 | 三层慢读比例及 3 个扇区差值的跨设备均值 |
| 98–108 | 11 | 用例内存均值、累加值 |

第 0 页使用总体标准差。点击分组页 Std 使用样本标准差。样例 328 个启动响应的总体标准差为 12.60，若使用样本标准差则为 12.62。第 0 页标准、顺序、显示值、原始分子分母均须保留，0/0 是有效标准。

动作分母来自用例 action_stats。启退为 start_app（兼容 app_start）+ start_pkg + home，通控为 open_control + open_notification，另外四类依次为 home_slide、hiboard_slide、home_search_slide、swipe。现有平台 ActionStats 只声明 click、swipe、start_app、home，额外字段会被拒收。需要接收完整动作集合并保留缺失语义。BD 时长同一日志只计一次。排除单条卡顿记录默认仅重算分子，不能顺带扣减一次操作或整段覆盖时长。

## 四、查询与报告编辑

1. 目录只读型号、任务和报告元数据，避免当前打开列表就取整批 case_results 的 JSON。任务结束时生成原始报告，使用来源修订和统计规则版本定位。
2. 每类事实按用例或设备轮次外键建索引。读单任务先按 task_id 找设备与用例，再分表批量查询，避免启动、BD、IO 等多对多联查导致重复样本。设备轮次的事件按设备、轮次、类型和时间索引。先用真实任务行数和查询计划验证，再决定附加索引。
3. 报告编辑指向不可变的来源修订。查询时应用数值修改和排除，再重算关联场景。缓存键包含来源修订、报告修订及规则版本。旧快照只保存已投影的 tables，缺少分母和原始事件，不能由旧快照可靠补齐。应从原始解析重建新修订并保留旧报告。
4. 前端以现有 Excel 预览的模块、子页、默认维度和列顺序为准。两种来源共用同一展示模型和组件，保留明细、筛选、联合统计、右侧抽屉、排除和改值。报告打开先拿第 0 页和模块清单，常用明细按任务缓存，编辑只回传变化与受影响汇总。导出使用同一计算结果。
5. 任务概况从会话读取设备、时长、用例数与通过率，不能用跨表记录条数代替。解析器新增字段默认保留，进入报表需明确粒度、单位、分母和展示位置。

## 五、可重复的验收

在仓库根目录运行 `backend\.venv\Scripts\python backend/tools/check_excel_reference.py ..\test_framework-agent\docs\example.xlsx`。工具只读固定样例，独立复算 52 项非雷达值，另对 48 个雷达比率核对分子。IOStat 从第 14 页取设备差值，所以不证明原始时间边界选择正确。6 个动作分母、精确 BD 秒数、排除后的联动，以及第 15 页事件匹配仍需同一次运行的 JSON。该验证不是网站接口通过验收。
