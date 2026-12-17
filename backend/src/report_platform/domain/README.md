# 报告领域计算

`startup.py` 将已校验的原始启动 Trace 转为网页样本，提供筛选、分组聚合和总览。`statistics.py` 定义共用统计及区间分布，`errors.py` 提供业务错误。

输入是存储端口返回的设备快照和结果对象，不读取 runner 本地目录。场景、应用快照与源单位必须随上传保存。转换仅执行一次，原始值不回写。

线程状态以显式单位换算至 ms，保留小数精度；固定六种状态，额外状态仍保留。未知启动类型归 unknown 并参加整体聚合。缺失值为 null，各指标独立计算 count。分位数线性插值，标准差 ddof=1，单样本为0；不提前舍入。

流水线顺序是原始结果 → 稳定样本身份与具名字段 → 筛选 → 聚合 → 应用层分页。统计不能对分页子集执行。相同数据修订中的排序为 task_id、结果整数 id、artifact_id、metric、sample_key。

新上传显式分类，目前不执行按 CameraPhoto 文件名改指标的旧兼容规则；旧数据迁移适配器另行实现。时间筛选为 [start,end)，没有 captured_at 的样本不参与时间范围查询。

排查数值先确认源 unit_map、原始 JSON 和当前 transform/statistics_version，再核对筛选集合。完整字段与口径见 [指标规范](../../../../docs/report_metric_catalog.md)。
