# 双设备模拟数据

`dataset.py` 建立同一版本的两台设备、三轮测试和整轮日志，固定种子复现业务数据。指标值沿用旧解析器字段及单位，产物外层遵循 [HTTP 契约](../../../docs/report_api_contract.md)。

`http_client.py` 管理生成过程的独立回环服务。`../create_demo_db.py` 通过公开接口登记、写入及验证启动查询、原始 Trace/Log 回读和重复上传，再以 SQLite backup 导出快照。命令、默认库位置和场景见 [联调数据说明](../../../docs/demo_database.md)。
