"""定义跨应用用例共用的错误，不绑定具体 HTTP 响应类型。"""

from typing import Any


class ReportError(Exception):
    def __init__(self, code: str, message: str, status: int = 422, details: Any = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.details = details
