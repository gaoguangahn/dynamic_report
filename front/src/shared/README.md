# 前端共享边界

api/client.ts 统一超时、取消、HTTP 错误和 request_id；api/contracts.ts 描述当前公开 DTO，不复制数据库结构。hooks/useResource.ts 根据显式查询键管理请求，键变化立即隐藏旧数据并取消旧请求。

新调用必须把影响结果的任务、筛选、游标和修订纳入查询键，不能只更换 loader 函数。useCursorPage 只维护游标历史，父组件通过 key 在查询范围变化时重新创建分页组件。

format.ts 负责单位和日期展示；反馈组件处理加载、空数据与重试。共享层不依赖具体业务页面，也不实现服务端统计算法。
