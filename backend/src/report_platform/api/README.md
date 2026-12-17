# HTTP 边界

`json_reports.py` 提供 /api/v3 任务、设备、用例和轮次上传，以及报告查询、修订和导出。请求模型拒绝未定义的顶层字段，解析结果内部允许扩展指标。场景直接读取 trace_result[].scene。

接口和样例见[上传与网站展示契约](../../../../docs/report_api_contract.md)。
