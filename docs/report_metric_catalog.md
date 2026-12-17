# 报告指标与展示规范 v1 草案

本文件是新网站设计，非当前 API。来源根目录为 `D:/dev/projects/test_framework-agent/src/exfw/models/dynamic/report/`。依据实际生成入口、各已启用处理器、sheet 列定义及公共转换函数；未取得真实脱敏数据，解析器源单位仍需验证。禁止把推断单位当成已验证事实。

## 1. 页面与数据关系

目录树 → 版本下批次列表 → 批次概览 → 指标标签页。指标页共用设备、轮次、用例过滤；应用、Activity、启动类型仅适用于包含这些维度的样本。不适用的筛选项禁用，不能把没有应用归属的整轮内存日志冒充某应用的指标。

每个模块包含明细、聚合、质量状态。总览卡片可跳转到贡献样本。缺失、解析失败、被排除、无适用数据、真实零值分别表达。版本对比采用显式批次/设备集合，提供单位、统计版本、应用版本和用例集合一致性提示。

## 2. 指标清单与字段映射

公共上下文：run_id、task_id、record_id、case_id（可空）、case_execution_id（可空）、round、step_id（可空）、artifact_id、sample_id、captured_at（可空）、scene（可空）。设备 SN 从任务关联获取，不接受样本伪造父级归属。

### 2.1 启动 startup_transition

来源：`startup_processor.py`、`startup_sheet.py`。

| 旧字段 | 新展示字段 | 类型/单位 |
|---|---|---|
| new_package | package_name | string/null |
| new_activity | activity | string/null，保留原始名，另提供 normalized_activity |
| startup_type | startup_type | cold/warm/hot/unknown；额外保存 raw_startup_type |
| response_time | values.response_time | number/null；ms（待解析器验证） |
| spend_time | values.spend_time | number/null；ms（待解析器验证） |
| thread_states.*_dur_ns | values.thread_states.* | number/null；ns → ms，仅转换一次 |
| trace_name、scene/description | trace_name、scene | 场景当前也可能从本地 trace_records 补齐 |

线程状态固定顺序：running、runnable、uninterruptible_sleep、interruptible_sleep、uninterruptible_io_sleep、uninterruptible_non_io_sleep。未知新增状态在扩展字段保留，不静默丢失。

展示：启动明细；包名响应汇总；包名+Activity 的耗时/线程状态统计；增加启动类型分组；包名耗时汇总。all 是对全部有效样本聚合，包含 unknown，独立于分类统计。

### 2.2 点击 click_transition

来源：`click_processor.py`。

字段：new_process → process_name（不能无条件当作包名）；new_activity → activity；startup_type → transition_type；response_time → values.response_time；thread_state 或 thread_states → values.thread_states；Trace/场景/设备/轮次/用例同公共上下文。新上传显式提供 package_name；旧数据仅有进程名时使用已确认映射，否则 package_name=null。

展示：明细及 package_name/process_name + Activity + case_name 汇总，保留不同用例的语义。同任务同轮内用例名须唯一，有重名时在名称内带上模块或类。

特殊兼容：`data_transformer.py` 将名称包含 CameraPhoto 的 startup_transition 转成 click_transition。迁移适配器保留此规则并记录 source_metric、classification_rule；新上传显式声明场景类型，网站不靠文件名推断，两个分类不能重复计数。

### 2.3 性能雷达 parse_radar_log

来源：`radar.py`、`bd_jank/selection.py`。

子类：parse_animation_jank、parse_fluency_fling_jank、parse_fling_jank。记录至少保留 Name、Type、Marks、Counts、原始扩展字段，以及所属采集文件/时段。Name 去掉 @ 后缀、VRI- 前缀并展开相对 Activity 名得到 normalized_activity；原始名仍保存。

新展示为 histogram：category、animation_type、raw_name、normalized_activity、marks、counts、bucket_schema_id、coverage_id、coverage_seconds。桶的上下界及开闭由 bucket_schema 明确；Marks 不同的直方图不得按数组下标直接相加。Counts 与桶数量必须匹配，计数为非负整数。

展示：全部事件；流畅性按 Activity 分桶；动画按 Activity+Type 分桶。fling 当前只进明细，不自动算入 fluency 总览。启退动效限 Type 包含 HOME_TO_APP_ANIMATION 或 APP_TO_HOME_ANIMATION。

旧卡顿次数=sum(Counts[1:])。旧动画 slight=Counts[1]、obvious=Counts[2]、serious=sum(Counts[2:])，后两项重叠；新总览不把这些标签当作互斥分组，先显示原始桶和总卡顿，待阈值确认再启用严重等级卡片。

旧滑动分组：轻微=Counts[1]，明显=Counts[2]+Counts[3]，严重=sum(Counts[4:])；另有 >=58ms=sum(Counts[2:])。这些仅在桶定义匹配时可复用。

### 2.4 内存快照 parse_proc_memory

来源：`proc_memory.py`、`memory_io_sheet.py`。

完整展示字段族：

- /proc/meminfo：MemTotal、MemFree、MemAvailable、Active(anon)、Inactive(anon)、Active(file)、Inactive(file)、Unevictable、Mlocked、SwapTotal、SwapFree、Slab、SUnreclaim、DMA-BufUsed、DMA-BufCache。
- /proc/vmstat：direct_reclaim、compact_stall、compact_success、workingset_refault_anon/file、pgpgin/out、pswpin/out、kswapd_high/low_wmark_hit_quickly。
- /proc/pressure/memory：some/full 的 avg10、avg60、avg300。
- /dev/memcg/memory.psi_health_info：ProtectLru、hyperhold_out/in_times、hyperhold_out/in_comp_size、hyperhold_out/in_ori_size、zswapd_wake_up、zswapd_empty_round、zswapd_swapout。

新展示为 timestamped_snapshot：observed_at、stage、values（按原始 namespace 分组），每个指标由 catalog 提供 unit 和 kind（gauge/counter/ratio）。当前处理器仅按遍历顺序产生数组，网站只有时间已知时才绘制真实时间轴；否则显示轮次/采样序号。meminfo 旧汇总除以 1024，不代表所有扩展字段单位都相同；vmstat 等累计值禁止直接求和作为事件增量。

### 2.5 内存日志 parse_dumpsys_meminfo / parse_jank_log

来源：`dumpsys_meminfo.py`、`jank_log.py`、`memory_io.py`。

dumpsys 字段：FreeRAM、DMA-BUF_mapped/unmapped、GPU_dmabuf/private、UsedRAM_usedpss/kernel、ZRAM_physical_used/swap/total_swap。jank 保留 am_kill、lmkd、type_jank 原始列表，派生 type_jank_count=len(type_jank)。旧代码对 sn+loop 直接覆盖合并，网站分别展示来源和采样时间，避免同一轮多次采样丢失。

注意：dumpsys 处理器注释说“仅 loop_stop”，实际函数没有阶段过滤；新契约显式上传 stage，筛选依契约执行。

### 2.6 IOMeasure parse_io_measure

来源：`io_measure.py`、`memory_io_sheet.py`。

层级 fs、blk、scsi；每层 read_cnt、write_cnt、other_cnt、all_cnt，read/write 的 4~8ms、8~16ms、>16ms 桶。新结构 layer、operation、total_count、buckets、coverage_id。旧字段如 Latency-fs.read_cnt 映射到 fs/read/total_count。

旧总览慢读比例=sum(read>16ms)/sum(read_cnt)，是 0～1 比例，不是已经乘 100 的百分数。新 API 同时返回 numerator、denominator、scale=1、value，页面负责百分比格式化。只有不重叠的采集覆盖才能相加；缺失总数不当作 0。

### 2.7 IOStat parse_io_stat

来源：`io_stat.py`、`io_stat_sheet.py`。

已用于统计的字段：Timestamp、R-sectors、W-sectors、discard-sectors。其他解析键作为原始扩展字段保留。新展示 observed_at、stage=start/end/sample、block_device、counter_epoch、read_sectors、write_sectors、discard_sectors、sector_size_bytes（可空）。

旧统计按 SN 取最早/最晚 Timestamp 后相减。新统计按 task_id+block_device+counter_epoch+所选轮次/时间覆盖取成对样本；单条、不完整配对或负增量返回不可计算及原因，不能显示零 IO。sector_size 未验证时仅显示 sector，禁止猜测字节数。跨设备总量与每设备均值分开命名。

### 2.8 自启与清理 parse_adb_log

来源：`adb_log.py`。

旧输入 kill_res、startup_res、iaware_res 是日志行列表；新上传优先增加结构化 events，同时保留原始行与解析版本。事件字段 event_id、kind=process_kill/process_start/iaware_start、occurred_at（完整年份及偏移）、process_name、reason、request_code、allow、flag、target_name、caller、raw_line；不适用字段 null。

展示：启动和清理事件明细、按进程及原因计数、重复进程比例、冷温分类、高频片段。旧重复次数指“启动/清理次数>1 的进程的全部事件数”，不是超出第一次的次数，网站分别命名 repeated_process_event_count 与 extra_event_count。

旧高频算法为相邻事件间隔≤300秒的连续链且至少5条，不是任意300秒滑窗。v1 保留此定义，名称为“连续高频片段”；按 task_id+process_name 隔离。旧代码将多设备混合、用当前年份补日志时间、所谓最近 iAware 匹配实际取最早未消费前序记录；新设计拒绝跨设备关联，使用事件完整时间，最近未消费前序匹配加可配置最大间隔，并记录 match_rule_version。最大间隔未确定前仅展示未关联事件。

## 3. 统一统计 v1（新方案）

- 仅有限数值参加统计；bool、NaN、Infinity、空串和“-”不算数值。缺失值=null，count 是该指标有效值数量；另返回 excluded_count、invalid_count。
- Avg=sum/n；标准差统一样本标准差 ddof=1，单样本为0；n=0 时 count=0，其余 null。总览与详情复用同一算法。旧 summary_sheet 的 _avg_and_std 是总体标准差，需要明确迁移差异。
- 分位数采用线性插值：排序后位置 (n-1)*q，在相邻值间插值；不平均设备或分组的分位数。服务端保存未舍入结果，展示默认2位小数，比例默认6位；导出说明精度。
- 新响应区间 [155,245)、[245,390)、[390,+∞) ms；耗时区间 [1000,2000)、[2000,3000)、[3000,+∞) ms。明确与旧启动明细 (lower,upper] 的差异，采用新 statistics_version。
- all 包含 unknown，包括点击；可单独筛选未知。未知不得默认为 cold。旧总览组合 cold/warm/hot 漏 unknown 的行为不沿用。
- 线程状态按 ns/1e6 保留精度后统计；旧报告先截断到整数 ms 的偏差写入核对说明。
- rate 返回 numerator、denominator、denominator_kind、scale、value、coverage；分母缺失或0时 value=null。真实零事件且采集成功、分母有效时 value=0。
- 百次操作=事件数/同范围操作次数*100；千小时=事件数/(有效 device-seconds/3600)*1000。时间覆盖按设备取区间并集后跨设备相加，不用整批墙钟时间代替设备暴露时间。未证明日志 time 单位和覆盖前不启用千小时值。
- 操作分母需要与筛选范围一致。整轮日志无法按包名/Activity 切分时，相关率显示不可计算，不能用全轮操作次数给某应用计算比率。
- 只有 scope=case 的记录保存一次完整 case_execution 的 action_stats；step 和 round 不重复保存同份操作计数。完整执行统计不从解析成功样本数推导。
- 总览参考阈值作为可版本化配置；未确认 S/A/B 意义前仅展示参考值，不自动评优。

## 4. 核对用例

1. 同名方法不同 nodeid、同设备不同批次不得合并；混合版本批次只加载选中版本下任务。
2. [100,200,null] → count=2、avg=150、stddev≈70.710678、p25=125、p50=150、p75=175。
3. 响应 [155,245,390] 各落一个新区间；unknown 样本仍进 all。
4. 1500000ns →1.5ms，不能再除1e6；缺失线程状态不当作0。
5. Marks 不同不得合并 Counts；同 coverage 不重复累计时长或 IO 数。
6. IOStat 单快照、设备重启负差、缺少块设备身份时必须给出质量提示。
7. 两设备同进程日志不产生跨设备高频片段；跨年日志时间可重建。
8. 包名筛选后无同范围操作分母时不显示百分率。

以上是后续实现的验收场景，本轮仅完成设计与契约样例校验，未宣称已通过报告端到端验证。
