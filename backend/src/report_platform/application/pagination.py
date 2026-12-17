"""生成绑定查询条件和数据修订的游标，数据变化时要求客户端重新查询。"""

import base64
import binascii
import hashlib
import json

from report_platform.domain.errors import ReportError


def fingerprint(value) -> str:
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True,
                                     separators=(',', ':'), allow_nan=False).encode()).hexdigest()


def paginate(items: list, selection: dict, revisions: dict, cursor: str | None, limit: int) -> dict:
    query_hash, revision_hash = fingerprint(selection), fingerprint(revisions)
    offset = 0
    if cursor:
        try:
            state = json.loads(base64.b64decode(cursor.encode('ascii'), altchars=b'-_', validate=True))
            if not isinstance(state, dict) or set(state) != {'query', 'revision', 'offset'}:
                raise ValueError('invalid cursor fields')
            if state['query'] != query_hash:
                raise ReportError('CURSOR_QUERY_MISMATCH', '游标与查询条件不一致', 400)
            if state['revision'] != revision_hash:
                raise ReportError('REVISION_CHANGED', '数据已更新，请从第一页重新查询', 409)
            offset = state['offset']
            if type(offset) is not int or not 0 <= offset <= len(items):
                raise ValueError('invalid offset')
        except (ValueError, TypeError, KeyError, UnicodeError, binascii.Error) as exc:
            raise ReportError('INVALID_CURSOR', '游标格式无效', 400) from exc
    end = offset + limit
    next_cursor = None
    if end < len(items):
        next_cursor = base64.urlsafe_b64encode(json.dumps({
            'query': query_hash, 'revision': revision_hash, 'offset': end,
        }, separators=(',', ':')).encode()).decode()
    return {'items': items[offset:end], 'next_cursor': next_cursor, 'has_more': next_cursor is not None}
