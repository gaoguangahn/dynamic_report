# 联调数据库

仅在独立测试环境中导入演示数据。先在 [后端配置](../backend/ecosystem.config.js) 的 args 末尾添加 `'--db', 'data/demo-two-tasks.v3.sqlite'`，再按[部署说明](../README.md)启动。空库不预填数据。导入方式见[后端说明](../backend/README.md)。
