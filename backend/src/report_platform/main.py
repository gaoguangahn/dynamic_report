"""组装本地开发 API、存储和错误响应；应用启动时初始化独立报告数据库。"""

from contextlib import asynccontextmanager
import logging
import os
from pathlib import Path
import sqlite3
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from .api.json_reports import router as json_router
from .infrastructure.json_store import JsonStore
from .domain.errors import ReportError

logger = logging.getLogger(__name__)


def create_app(database_path: Path | None = None) -> FastAPI:
    default_path = Path(__file__).resolve().parents[2] / 'data' / 'report_platform.sqlite'
    source = Path(database_path or os.environ.get('REPORT_DB_PATH', default_path))
    json_store = JsonStore(source)

    @asynccontextmanager
    async def lifespan(application):
        json_store.initialize()
        yield

    application = FastAPI(title='动态模型报告平台 API', version='0.1.0', lifespan=lifespan)
    application.state.json_store = json_store
    application.include_router(json_router)

    def error_response(request, status, code, message, details=None):
        identity = getattr(request.state, 'request_id', str(uuid4()))
        return JSONResponse(status_code=status, content={'error': {
            'code': code, 'message': message, 'details': details, 'request_id': identity,
        }}, headers={'X-Request-ID': identity})

    @application.middleware('http')
    async def request_identity(request: Request, call_next):
        request.state.request_id = str(uuid4())
        response = await call_next(request)
        response.headers['X-Request-ID'] = request.state.request_id
        return response

    @application.exception_handler(ReportError)
    async def business_error(request, exc):
        return error_response(request, exc.status, exc.code, exc.message, exc.details)

    @application.exception_handler(RequestValidationError)
    async def validation_error(request, exc):
        # 不将整份上传数据或不能 JSON 序列化的异常对象放进错误响应。
        details = [{'location': list(error['loc']), 'message': error['msg'], 'type': error['type']}
                   for error in exc.errors()]
        return error_response(request, 422, 'VALIDATION_ERROR', '请求参数未通过校验', details)

    @application.exception_handler(HTTPException)
    async def http_error(request, exc):
        return error_response(request, exc.status_code, f'HTTP_{exc.status_code}', str(exc.detail))

    @application.exception_handler(sqlite3.OperationalError)
    async def storage_error(request, exc):
        logger.exception('数据库操作失败 request_id=%s', request.state.request_id)
        return error_response(request, 503, 'STORAGE_UNAVAILABLE', '存储暂时不可用，请稍后重试')

    @application.exception_handler(Exception)
    async def unexpected_error(request, exc):
        logger.exception('未处理的服务错误 request_id=%s', request.state.request_id)
        return error_response(request, 500, 'INTERNAL_ERROR', '服务内部错误，请根据 request_id 查看日志')

    @application.get('/health', tags=['服务'])
    def health():
        return {'status': 'ok', 'version': '0.1.0'}

    return application
