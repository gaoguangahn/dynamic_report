# 应用用例

`service.py` 负责目录/批次/任务登记、结果上传、状态更新和启动报告查询。`ports.py` 定义存储接口，`pagination.py` 管理绑定查询和修订的分页游标。

上传流程：API 校验结构 → 开启写事务 → 校验 URL 身份与任务归属 → 检查内容指纹/If-Match → 校验用例执行与产物唯一性 → 保存原始数据 → 同步递增结果、设备任务和批次修订 → 提交。任一步失败整体回滚，重复内容不更新修订。

登记时保留不可变 registration 快照，幂等重试与此快照比较；后续状态 PATCH 不会让原登记请求被误判为内容冲突，也不会被重试重置。

查询流程：同一读事务获取任务、批次修订和解析结果 → 调用领域转换与筛选 → 对完整选定样本集合统计 → 最后分页。响应表示事务读快照，分页/expected_revisions 会拒绝与后续修订混用。

排查顺序：先看 HTTP 错误 code 和 request_id；身份冲突查看 scope、case_execution_id、artifact_id；修订冲突重新读取批次/结果，不能直接去掉 If-Match 强行覆盖。错误涉及指标数值时查 domain/startup.py，涉及落库时查 infrastructure。

完整接口与边界见 [API 契约](../../../../docs/report_api_contract.md)。当前任务 completed 只代表执行终态；没有预期结果清单时，报告完整性返回 unknown，不承诺上传齐全。
