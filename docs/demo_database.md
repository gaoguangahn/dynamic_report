# 联调数据库

运行 `node front/tools/dev.mjs` 后，后端自动初始化 `backend/data/demo-two-tasks.v3.sqlite`。空库不预填数据。需要合成数据时，在仓库根目录运行 `backend/.venv/Scripts/python backend/tools/upload_report.py --demo`，通过 v3 接口写入。

指定其他数据库时设置 `REPORT_DB_PATH`，路径直接指向目标 SQLite 文件。详见[后端说明](../backend/README.md)。
