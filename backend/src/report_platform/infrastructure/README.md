# SQLite 存储适配

`database.py` 管理连接和事务，`repository.py` 实现 application/ports.py；`migrations/001_initial.sql` 是首版运行库唯一建库入口。backend/schema 下的 SQL 仍是设计验证原型，不导入运行数据库。

首次启动只在空数据库上执行迁移，PRAGMA user_version=1；遇到已有未知表结构或不支持的版本则停止，不尝试自动覆盖。当前只有版本1，后续结构变化必须增加迁移。

每次请求使用独立连接，外键启用，写事务 BEGIN IMMEDIATE 保证幂等检查和落库原子性；读事务 BEGIN 获取一致快照。开启 WAL，业务执行时间与服务端创建/更新时间分开存储。

原始 Log/Trace 分列保存 JSON；运行库另外保存登记 registration 快照，供状态变化后的幂等登记重试使用。JSON 内产物身份由应用层校验，任务、轮次、用例名的唯一键由数据库兜底。

排查时先确认实际 --db 或 REPORT_DB_PATH，避免把验收临时数据库、设计原型和正式联调数据混用。生产部署的数据库引擎、认证与备份方案仍待确定。
