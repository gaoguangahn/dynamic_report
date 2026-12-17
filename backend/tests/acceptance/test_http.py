"""通过独立服务进程和真实 HTTP 验收五表报告流程，不导入后端内部实现。

从 backend 目录运行：.venv/Scripts/python.exe -m unittest discover -s tests/acceptance -v
仅使用临时数据库，结束时关闭服务并清理临时产物。
"""

import json
from pathlib import Path
import socket
import subprocess
import sys
import time
import unittest
from uuid import uuid4
from urllib.error import HTTPError
from urllib.request import Request, build_opener, ProxyHandler

BACKEND = Path(__file__).resolve().parents[2]


class HttpAcceptance(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        output_root = (BACKEND / 'outputs' / 'acceptance').resolve()
        output_root.mkdir(parents=True, exist_ok=True)
        # 沿用工作区目录权限，避免 Windows 沙箱拒绝访问 tempfile 创建的私有目录。
        cls.workdir = output_root / f'report-http-{uuid4().hex}'
        cls.workdir.mkdir()
        cls.addClassCleanup(cls.remove_workdir)
        cls.database = cls.workdir / 'report.sqlite'
        cls.log_path = cls.workdir / 'server.log'
        cls.opener = build_opener(ProxyHandler({}))
        cls.start_server()

    @classmethod
    def remove_workdir(cls):
        for entry in cls.workdir.iterdir():
            try:
                entry.unlink()
            except PermissionError:
                # Windows 上日志可能仍被外部读取；保留该日志供排查。
                if entry != cls.log_path:
                    raise
        if not any(cls.workdir.iterdir()):
            cls.workdir.rmdir()

    @classmethod
    def start_server(cls):
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        cls.base = f'http://127.0.0.1:{port}'
        cls.log = cls.log_path.open('ab')
        cls.process = subprocess.Popen(
            [sys.executable, '-m', 'report_platform', '--port', str(port), '--db', str(cls.database)],
            cwd=BACKEND, stdout=cls.log, stderr=subprocess.STDOUT,
            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
        )
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            if cls.process.poll() is not None:
                break
            try:
                if cls.opener.open(cls.base + '/health', timeout=.5).status == 200:
                    return
            except OSError:
                time.sleep(.1)
        cls.stop_server()
        raise RuntimeError(cls.log_path.read_text(encoding='utf-8', errors='replace'))

    @classmethod
    def stop_server(cls):
        if cls.process.poll() is None:
            cls.process.terminate()
            try:
                cls.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                cls.process.kill()
                cls.process.wait(timeout=5)
        cls.log.close()

    @classmethod
    def tearDownClass(cls):
        cls.stop_server()

    def call(self, method, path, payload=None, expected=200, headers=None):
        body = json.dumps(payload, ensure_ascii=False).encode() if payload is not None else None
        request = Request(self.base + path, data=body, method=method,
                          headers={'Content-Type': 'application/json', **(headers or {})})
        try:
            response = self.opener.open(request, timeout=5)
        except HTTPError as exc:
            response = exc
        with response:
            raw = response.read()
            value = json.loads(raw) if raw else None
            self.assertEqual(response.status, expected, value)
            self.assertIn('X-Request-ID', response.headers)
            if expected >= 400:
                self.assertEqual(value['error']['request_id'], response.headers['X-Request-ID'])
            return value, response.headers

    def test_single_database(self):
        paths=self.call('GET','/openapi.json')[0]['paths']
        self.assertTrue(all(p=='/health' or p.startswith('/api/v3/') for p in paths))
        self.assertTrue(self.database.exists())
        self.assertFalse(self.database.with_suffix('.v3.sqlite').exists())

    def test_json_pipeline(self):
        """验证新库的公开 HTTP 输入、草稿、报告修订与原工作簿。"""
        from openpyxl import load_workbook
        from io import BytesIO

        flow=json.loads((BACKEND.parent/'docs/examples/report_flow_requests.json').read_text(encoding='utf8'))
        def api(method,path,data=None,code=200):
            return self.call(method,'/api/v3/'+path,data,expected=code)[0]
        task='tasks/demo-01'
        api('PUT',task,flow['task'])
        second=dict(flow['task'],started_at='2026-12-16T00:00:02Z')
        self.assertTrue(api('PUT',task,second)['duplicate'])
        api('PUT',task,dict(second,model_code='OTHER'),409)
        device=api('PUT',task+'/devices/SN-01',flow['device'])['id']
        base=f'devices/{device}'
        case=base+'/rounds/2/cases/test_chat'
        api('PUT',case,dict(flow['case_result'],traces=[]),422)
        api('PUT',case,flow['case_result'])
        # 不提交设备、任务完成通知，原始视图和 Excel 都应立即可用。
        self.assertTrue(any(t['run_id']=='demo-01' for t in api('GET','tasks')))
        live,=api('GET',task+'/reports')
        path=f"reports/{live['id']}"
        current=api('GET',path)
        self.assertEqual(current['header']['用例总数'],1)
        self.assertEqual(current['metrics'][16]['value'],72)
        row_id=current['tables'][0]['rows'][0]['_id']
        url=self.base+'/api/v3/'+path+'/excel'
        def generate(excluded):
            payload=json.dumps(dict(excluded=excluded,edits={},revision=1)).encode()
            req=Request(url,data=payload,headers={'Content-Type':'application/json'})
            with self.opener.open(req,timeout=10) as response:
                return load_workbook(BytesIO(response.read()))
        self.assertEqual(generate([]).worksheets[0]['D19'].value,72)
        self.assertNotEqual(generate([row_id]).worksheets[0]['D19'].value,72)
        self.assertEqual(api('GET',path)['excluded'],[])
        self.assertEqual(len(api('GET',task+'/reports')),1)
        api('PUT',base+'/completion',flow['device_finish'],409)
        api('PUT',base+'/rounds/2/logs',flow['round_result'])
        api('PUT',base+'/completion',flow['device_finish'])
        rid=api('PUT',task+'/completion',flow['task_finish'])['report_id']
        self.assertEqual(rid,live['id'])
        self.assertEqual(api('PUT',task+'/completion',flow['task_finish'])['report_id'],rid)
        self.assertTrue(api('PUT',case,flow['case_result'])['duplicate'])
        api('PUT',case,dict(flow['case_result'],status='failed'),409)
        path=f'reports/{rid}'
        report=api('GET',path)
        self.assertEqual(len(report['metrics']),106)
        self.assertEqual(report['metrics'][16]['value'],72)
        self.assertEqual(report['metrics'][73]['value'],33.33)
        self.assertEqual(report['tables'][0]['rows'][0]['Scene'],'打开会话')
        key=report['tables'][0]['rows'][0]['_id']
        self.assertEqual(api('POST',path+'/query',flow['query'])['rows'][0]['values']['response_ms'],72)
        draft=dict(excluded=[],revision=1,edits={key:{'dur':80.5}})
        self.assertEqual(api('POST',path+'/preview',draft)['metrics'][16]['value'],80.5)
        api('PUT',path,draft,409)
        child=api('POST',path+'/copies',dict(draft,name='副本'))
        target='reports/'+str(child['id'])
        with self.opener.open(self.base+'/api/v3/'+target+'/excel?revision=1',timeout=8) as response:
            book=load_workbook(BytesIO(response.read()))
        self.assertEqual(book.worksheets[0]['D19'].value,80.5)
        self.assertEqual(next(s for s in book if s.title.startswith('5.'))['I2'].value,80.5)
        api('PUT',target,dict(draft,excluded=[key]))
        api('PUT',target,draft,409)
        api('GET',target+'/excel?revision=1',None,409)
        self.assertEqual(api('GET',path)['metrics'][16]['value'],72)
        self.assertEqual(len(api('GET',task+'/reports')),2)

        # 删除中间版本不影响下游快照；原始报告和已更新的版本受保护。
        grandchild=api('POST',target+'/copies',dict(draft,revision=2,name='最终版'))
        final_path='reports/'+str(grandchild['id'])
        api('DELETE',path+'?revision=1',None,409)
        api('DELETE',target+'?revision=1',None,409)
        api('DELETE',target+'?revision=2',None,204)
        api('GET',target,None,404)
        self.assertEqual(api('GET',final_path)['metrics'][16]['value'],80.5)
        self.assertEqual(api('GET',task+'/reports')[0]['parent_id'],rid)
        api('DELETE',task+f'?original_id={rid}',None,204)
        api('GET',final_path,None,404)
        self.assertFalse(any(t['run_id']=='demo-01' for t in api('GET','tasks')))

        # 即使运行中的任务被重新注册，旧请求也不能操作新的设备或任务。
        api('PUT',task,flow['task'])
        replacement=api('PUT',task+'/devices/SN-01',flow['device'])['id']
        self.assertNotEqual(device,replacement)
        api('PUT',case,flow['case_result'],404)
        api('DELETE',task+f'?original_id={rid}',None,409)
        new,=api('GET',task+'/reports')
        api('DELETE',task+'?original_id='+str(new['id']),None,204)

if __name__ == '__main__':
    unittest.main(verbosity=2)
