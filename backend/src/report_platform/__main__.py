"""启动报告 API，可在同一端口提供已构建的前端页面。"""

import argparse
from pathlib import Path

import uvicorn
from fastapi.staticfiles import StaticFiles

from .main import create_app


def main():
    parser = argparse.ArgumentParser(description='动态报告平台')
    parser.add_argument('--host', default='127.0.0.1', help='默认仅本机访问，内网部署时填写服务器内网 IP')
    parser.add_argument('--web-dir', type=Path, help='前端构建目录，省略时只提供 API')
    parser.add_argument('--port', type=int, default=8000)
    parser.add_argument('--db', type=Path, default=None, help='SQLite 文件路径，默认 backend/data/report_platform.sqlite')
    args = parser.parse_args()
    app = create_app(args.db)
    if args.web_dir is not None:
        if not all((args.web_dir / page).is_file() for page in ('index.html', 'report-preview.html')) or not (args.web_dir / 'assets').is_dir():
            parser.error('找不到前端构建产物，请先在 front 目录运行 pnpm build 并检查 --web-dir')
        # 放在 API 和健康检查之后，避免根路径静态服务截获接口请求。
        app.mount('/', StaticFiles(directory=args.web_dir, html=True), name='web')
    uvicorn.run(app, host=args.host, port=args.port)


if __name__ == '__main__':
    main()
