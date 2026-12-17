"""五表 v3 上传与报告接口，允许解析器扩充原始 JSON 内层字段。"""
from datetime import timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Request, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, FiniteFloat, field_serializer

from ..domain.errors import ReportError
from ..application import json_reports as service
from ..infrastructure import json_store as repo
from ..infrastructure.excel.export import export

router=APIRouter(prefix='/api/v3',tags=['任务报告'])
Text=Annotated[str, Field(min_length=1,max_length=512,pattern=r'\S')]
Count=Annotated[int,Field(strict=True,ge=0)]
Status=Literal['completed','partial','failed','cancelled']


class Input(BaseModel):
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)

    @field_serializer('started_at','finished_at',check_fields=False)
    def utc(self,v):
        return v.astimezone(timezone.utc).isoformat(timespec='microseconds') if v else None


class Task(Input):
    id: Text
    model_code: Text
    task_name: Text
    started_at: AwareDatetime


class Device(Input):
    serial: Text
    version_code: str | None=None
    environment: dict=Field(default_factory=dict)


class Logs(Input):
    round: int=Field(ge=1)
    log_result: list[dict]


class Case(Logs):
    case_name: Text
    status: Text
    started_at: AwareDatetime | None=None
    finished_at: AwareDatetime | None=None
    action_stats: dict[str,Count] | None=None
    trace_result: list[dict]


class RoundOrder(Input):
    round: int=Field(ge=1)
    cases: list[Text]


class ResultOrder(Input):
    testbed: str
    rounds: list[RoundOrder]


class DeviceEnd(Input):
    result_order: ResultOrder | None=None
    duration_seconds: float=Field(ge=0)
    case_total: Count
    case_passed: Count
    status: Status


class TaskEnd(Input):
    status: Status
    finished_at: AwareDatetime


class Draft(Input):
    revision: int=Field(ge=1)
    excluded: list[str]
    edits: dict[str,dict[str,FiniteFloat]]=Field(default_factory=dict)


class Copy(Draft):
    name: str=Field(min_length=1,max_length=80)


class Query(Input):
    revision: int
    module: str
    view: Literal['details','groups']='details'
    filters: dict[str,list]=Field(default_factory=dict)
    group_by: list[str]=Field(default_factory=list)
    measures: list[str]=Field(default_factory=list)
    methods: list[str]=Field(default_factory=list)
    draft: Draft | None=None


def check(ok):
    if not ok:
        raise ReportError('INPUT','路径标识、时间或数量与正文不符')


@router.put('/tasks/{task}')
def task_put(request:Request,task:str,data:Task):
    check(task==data.id)
    with request.app.state.json_store.connect(True) as db:
        old=db.execute('SELECT started_at FROM tasks WHERE id=?',(task,)).fetchone()
        fields=data.model_dump(exclude={'id'})
        if old:
            # 分别启动的设备有各自的会话开始时间，任务沿用首台设备登记的时间。
            fields['started_at']=old['started_at']
        else:
            fields['status']='running'
        result=repo.put(db,'tasks',{'id':task},fields)
        repo.ensure_original(db,task)
        return result


@router.put('/tasks/{task}/devices/{serial}')
def device_put(request:Request,task:str,serial:str,data:Device):
    check(serial==data.serial)
    with request.app.state.json_store.connect(True) as db:
        t=repo.one(db,'SELECT status FROM tasks WHERE id=?',task)
        check('_result_order' not in data.environment)
        fields=dict(environment=repo.encode(data.environment),version_code=data.version_code)
        if not db.execute('SELECT id FROM devices WHERE task_id=? AND serial=?',(task,serial)).fetchone():
            fields['status']='running'
        return repo.put(db,'devices',dict(task_id=task,serial=serial),fields,t['status']=='running')


def upload(store,device_id,n,data,case_name=None):
    check(n==data.round)
    key=dict(device_id=device_id,round=n)
    fields=dict(log_results=repo.encode(data.log_result))
    if case_name is not None:
        check(case_name==data.case_name and case_name!='__round_logs__')
        check(not data.started_at or not data.finished_at or data.started_at<=data.finished_at)
        key['case_name']=case_name
        fields.update(data.model_dump(include={'status','started_at','finished_at'}))
        fields.update(action_stats=repo.encode(data.action_stats) if data.action_stats is not None else None,
                      trace_results=repo.encode(data.trace_result))
    with store.connect(True) as db:
        d=repo.device(db,device_id)
        return repo.put(db,'case_results' if case_name else 'round_results',key,fields,
                        d['status']==d['task_status']=='running')


@router.put('/devices/{device_id}/rounds/{n}/cases/{case_name:path}')
def case_put(request:Request,device_id:int,n:int,case_name:str,data:Case):
    return upload(request.app.state.json_store,device_id,n,data,case_name)


@router.put('/devices/{device_id}/rounds/{n}/logs')
def round_put(request:Request,device_id:int,n:int,data:Logs):
    return upload(request.app.state.json_store,device_id,n,data)


@router.put('/devices/{device_id}/completion')
def device_end(request:Request,device_id:int,data:DeviceEnd):
    check(data.case_passed<=data.case_total)
    with request.app.state.json_store.connect(True) as db:
        return repo.finish_device(db,device_id,data.model_dump())


@router.put('/tasks/{task}/completion')
def task_end(request:Request,task:str,data:TaskEnd):
    with request.app.state.json_store.connect(True) as db:
        return repo.finish_task(db,task,data.model_dump())


@router.get('/tasks')
def tasks(request:Request):
    with request.app.state.json_store.connect() as db:
        return repo.catalog(db)


@router.get('/tasks/{task}/reports')
def reports(request:Request,task:str):
    with request.app.state.json_store.connect() as db:
        return repo.listing(db,task)


@router.delete('/tasks/{task}', status_code=204)
def delete_task(request: Request, task: str, original_id: int):
    with request.app.state.json_store.connect(True) as db:
        repo.delete_task(db, task, original_id)
    return Response(status_code=204)


@router.delete('/reports/{rid}', status_code=204)
def delete_report(request: Request, rid: int, revision: int):
    with request.app.state.json_store.connect(True) as db:
        repo.delete_report(db, rid, revision)
    return Response(status_code=204)


@router.get('/reports/{rid}')
def read(request:Request,rid:int):
    return service.view(request.app.state.json_store,rid)


@router.post('/reports/{rid}/preview')
def preview(request:Request,rid:int,data:Draft):
    return service.view(request.app.state.json_store,rid,data)


@router.post('/reports/{rid}/query')
def query(request:Request,rid:int,data:Query):
    check(not data.draft or data.draft.revision==data.revision)
    return service.query(request.app.state.json_store,rid,data)


@router.put('/reports/{rid}')
def save(request:Request,rid:int,data:Draft):
    return service.save(request.app.state.json_store,rid,data)


@router.post('/reports/{rid}/copies')
def copy(request:Request,rid:int,data:Copy):
    return service.save(request.app.state.json_store,rid,data,data.name)


@router.get('/reports/{rid}/excel')
def download(request:Request,rid:int,revision:int):
    return workbook(request,rid,revision)


@router.post('/reports/{rid}/excel')
def draft_excel(request:Request,rid:int,data:Draft):
    """直接用当前排除和修改集合生成 Excel，不保存草稿或冻结任务。"""
    return workbook(request,rid,data.revision,data)


def workbook(request,rid,revision,draft=None):
    result,_,_=service.render(request.app.state.json_store,rid,revision,draft)
    return Response(export(result),media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    headers={'Content-Disposition':f'attachment; filename="report-{rid}-r{revision}.xlsx"'})
