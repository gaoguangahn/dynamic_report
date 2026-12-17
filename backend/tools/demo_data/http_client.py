"""管理演示建库用的独立本机服务，通过公开 HTTP 写入并读取数据。"""

from contextlib import contextmanager
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener, ProxyHandler

BACKEND = Path(__file__).resolve().parents[2]


class DemoClient:
    def __init__(self, base_url: str):
        self.base_url = base_url
        self.opener = build_opener(ProxyHandler({}))

    def call(self, method: str, path: str, body=None, headers=None):
        request = Request(self.base_url + path, method=method,
                          data=json.dumps(body, ensure_ascii=False).encode() if body is not None else None,
                          headers={'Content-Type': 'application/json', **(headers or {})})
        try:
            with self.opener.open(request, timeout=10) as response:
                return json.load(response)
        except HTTPError as exc:
            raise RuntimeError(f'{method} {path} 返回 HTTP {exc.code}: {exc.read().decode()}') from exc


@contextmanager
def running_backend(database: Path, workdir: Path):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    client = DemoClient(f'http://127.0.0.1:{port}')
    log_path = workdir / 'server.log'
    with log_path.open('wb') as log:
        process = subprocess.Popen(
            [sys.executable, '-B', '-m', 'report_platform', '--port', str(port), '--db', str(database)],
            cwd=BACKEND, stdout=log, stderr=subprocess.STDOUT,
            env={**os.environ, 'PYTHONUTF8': '1'},
            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
        )
        try:
            deadline = time.monotonic() + 15
            while time.monotonic() < deadline:
                if process.poll() is not None:
                    raise RuntimeError(f'建库服务提前退出，请查看 {log_path}')
                try:
                    if client.call('GET', '/health')['status'] == 'ok':
                        break
                except (URLError, OSError):
                    time.sleep(.1)
            else:
                raise RuntimeError(f'建库服务未按时启动，请查看 {log_path}')
            yield client
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=5)
