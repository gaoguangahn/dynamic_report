"""独立启动报告 API 和 SQLite 存储，不依赖前端构建产物。"""

import argparse
from pathlib import Path

import uvicorn

from .main import create_app


def main():
    parser = argparse.ArgumentParser(description='动态报告平台')
    parser.add_argument('--host', default='127.0.0.1', help='默认仅本机访问，内网部署时填写服务器内网 IP')
    parser.add_argument('--port', type=int, default=7001)
    parser.add_argument('--db', type=Path, default=None, help='SQLite 文件路径，默认 backend/data/report_platform.sqlite')
    args = parser.parse_args()
    uvicorn.run(create_app(args.db), host=args.host, port=args.port)


if __name__ == '__main__':
    main()
