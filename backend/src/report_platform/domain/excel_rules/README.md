# 动态模型报告计算

这里的模块从测试框架 report 目录已启用的统计函数适配而来。仅依赖 Python 标准库，工作表排版放在 infrastructure/excel，运行时不导入外部测试框架。

1. report_dataset.py 读取设备会话、操作次数和用例描述，分派 Trace 和日志，为冻结输入分配行标识。
2. report_result.py 按字段校验并应用修改。明细保留排除行，传给统计函数的有效集合去除排除行。设备 IO 边界、雷达覆盖时长和事件匹配各自处理。
3. startup_processor 和 click_processor 负责明细及固定维度的统计。numeric 模块提供分位数插值。summary.py 使用总体标准差，分组 Std 使用样本标准差。
4. radar、memory_io、io_stat 和 adb_log 产生模块结果。出现口径差异时先检查动作分母、BD 分档、采集阶段、KiB 和 ns 单位、缺失值与统计范围。
5. application/json_reports.py 生成 HTTP 数据，infrastructure/excel/export.py 生成工作簿。接口见[契约](../../../../../docs/report_api_contract.md)。已有规则版本为 excel-1，发布其他口径前需要保留旧规则或旧报告结果。
