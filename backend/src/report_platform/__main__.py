"""启动仅供本地联调的后端服务；数据库路径和端口可以通过命令行指定。"""

import argparse
from pathlib import Path

import uvicorn

from .main import create_app


def main():
    parser = argparse.ArgumentParser(description='动态报告平台本地后端')
    parser.add_argument('--host', choices=['127.0.0.1', 'localhost', '::1'], default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8000)
    parser.add_argument('--db', type=Path, default=None, help='SQLite 文件路径，默认 backend/data/report_platform.sqlite')
    args = parser.parse_args()
    uvicorn.run(create_app(args.db), host=args.host, port=args.port)


if __name__ == '__main__':
    main()
