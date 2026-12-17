"""通过 v3 HTTP 导入本地动态模型结果，或用 --demo 写入独立的合成任务。"""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, ProxyHandler, build_opener


def timestamp(value):
    if isinstance(value,(int,float)):
        return datetime.fromtimestamp(value,timezone.utc).isoformat()
    return value


def load(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def demo():
    from demo_data.dataset import build_dataset
    run=build_dataset()['runs'][0]
    sessions=[]
    for d in run['tasks']:
        device=d['payload']
        cases=[]
        rounds=[]
        for record in d['results']:
            logs=[]
            for f in record['log_result']:
                data={m['metric']:m['samples'][0]['values'] for m in f['metrics']}
                for name,block in data.items():
                    if 'jank' in name and 'data' in block:
                        for item in block['data']:
                            marks=[0,25,58,84,133,167,250,500,750,1000,1667] if 'fluency' in name else [0,50,84,134,167,250,500,1000]
                            item.update(Marks=marks,Counts=item['Counts']+[0]*(len(marks)-len(item['Counts'])))
                    if name=='parse_proc_memory':
                        block.update({'/proc/meminfo.MemFree':352324,'/proc/vmstat.kswapd_high_wmark_hit_quickly':'2',
                                      '/proc/vmstat.kswapd_low_wmark_hit_quickly':'1'})
                logs.append(dict(log_name=f['name'],stage=f['stage'],success=True,data=data,metrics=list(data)))
            payload=dict(round=record['round'],log_result=logs)
            if record['case_name']=='__round_logs__':
                rounds.append(payload)
                continue
            traces=[]
            for t in record['trace_result']:
                for m in t['metrics']:
                    traces.append(dict(trace_name=t['name'],scene=t.get('scene') or '',metric=m['metric'],success=True,
                                       data=[x['values'] for x in m['samples']]))
            cases.append(dict(payload,case_name=record['case_name'],action_stats=record['action_stats'],
                              trace_result=traces,**{k:record['execution'][k] for k in
                              ('status','started_at','finished_at')}))
        sessions.append(({k:device[k] for k in ('serial','version_code','environment')},cases,rounds,
                         dict(case_total=len(cases),case_passed=sum(c['status']=='passed' for c in cases),
                              duration_seconds=900,status='completed')))
    return dict(id='demo-json',model_code=device['model_code'],task_name='动态模型双设备 · 模拟测试',
                started_at=run['payload']['started_at']),sessions,run['finished_at']


def local(root,task_id,name,model):
    root=root.resolve()
    runner=load(root/'task_result.json')
    sessions=[]
    starts=[]
    stops=[]
    for task in runner['tasks']:
        path=Path(task['output_dir'])
        if path.is_absolute():
            if not path.is_relative_to(root):
                path=root/path.relative_to(runner['output_dir'])
        else:
            path=root/path
        if not path.resolve().is_relative_to(root):
            raise ValueError('设备目录必须在任务目录下')
        session=load(path/'session_result.json')
        parsed=load(path/'parsed_results.json')
        info=load(path/'main_device_info.json') if (path/'main_device_info.json').exists() else {}
        env=info.get('detail') or {}
        sn=info.get('serial') or task.get('main_serial') or next(
            (d['serial'] for d in session.get('devices',[]) if d.get('name')=='main'),None)
        local_id=session.get('extensions',{}).get('dynamic_model',{}).get('local_run_id')
        if not sn or (local_id and parsed.get('local_run_id')!=local_id):
            raise ValueError(f'{path.name} 设备或会话关联失败')
        actual=env.get('model') or info.get('model')
        if actual and actual!=model:
            raise ValueError(f'{sn} 设备型号与任务不一致')
        cases=[]
        rounds=[]
        by_round={r['round']:r for r in parsed['rounds']}
        complete=True
        for r in session['rounds']:
            n=r['round']
            results=by_round.get(n,{})
            samples={c['case_id']:c for c in results.get('cases',[])}
            if results:
                rounds.append(dict(round=n,log_result=results.get('round_logs') or []))
            for c in r['cases']:
                p=samples.pop(c['case_id'],None)
                if p and p.get('nodeid')!=c.get('nodeid'):
                    raise ValueError(f'{sn} 第 {n} 轮用例关联不一致')
                complete=complete and bool(p)
                p=p or {}
                ext=c.get('extensions',{}).get('dynamic_model') or {}
                start,stop=c.get('started_at'),c.get('stopped_at')
                if start is not None:
                    starts.append(start)
                if stop is not None:
                    stops.append(stop)
                cases.append(dict(round=n,case_name=p.get('case_name') or c['case_name'],
                    status=c.get('status') or c.get('outcome') or 'unknown',
                    started_at=timestamp(start),finished_at=timestamp(stop),action_stats=ext.get('action_stats'),
                    trace_result=p.get('trace_results') or [],log_result=p.get('log_results') or []))
            if samples:
                raise ValueError(f'{sn} 存在未关联的解析用例')
        if set(by_round)-{r['round'] for r in session['rounds']}:
            raise ValueError(f'{sn} 存在未关联的轮次')
        summary=session['summary']
        complete=complete and len(cases)==summary['total'] and sum(c['status']=='passed' for c in cases)==summary['passed']
        env['model']=env.get('model') or info.get('model') or ''
        order=dict(testbed=path.name,rounds=[dict(round=r['round'],cases=[c['case_name'] for c in r['cases']])
                                              for r in parsed['rounds']])
        sessions.append((dict(serial=sn,version_code=env.get('system_version'),environment=env),cases,rounds,
                        dict(result_order=order,case_total=summary['total'],case_passed=summary['passed'],duration_seconds=session['duration'],
                             status='completed' if complete else 'partial')))
    return dict(id=task_id,model_code=model,task_name=name,started_at=timestamp(min(starts))),sessions,timestamp(max(stops))


def upload(url,source):
    opener=build_opener(ProxyHandler({}))
    def put(path,data):
        req=Request(url.rstrip('/')+'/api/v3/'+path,method='PUT',data=json.dumps(data,allow_nan=False).encode(),
                    headers={'Content-Type':'application/json'})
        try:
            with opener.open(req,timeout=30) as response:
                return json.load(response)
        except HTTPError as err:
            raise RuntimeError(f'{path} {err.code} {err.read().decode()}') from err
    task,sessions,end=source
    base='tasks/'+quote(task['id'],safe='')
    put(base,task)
    for device,cases,rounds,finish in sessions:
        did=put(base+'/devices/'+quote(device['serial'],safe=''),device)['id']
        target=f'devices/{did}'
        for case in cases:
            put(target+f"/rounds/{case['round']}/cases/"+quote(case['case_name'],safe=''),case)
        for r in rounds:
            put(target+f"/rounds/{r['round']}/logs",r)
        put(target+'/completion',finish)
    status='completed' if all(s[-1]['status']=='completed' for s in sessions) else 'partial'
    return put(base+'/completion',dict(status=status,finished_at=end))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url',default='http://127.0.0.1:8000')
    group=parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--demo',action='store_true')
    group.add_argument('--directory',type=Path)
    for field in ('task-id','name','model'):
        parser.add_argument('--'+field)
    args=parser.parse_args()
    if args.directory and not all((args.task_id,args.name,args.model)):
        parser.error('本地目录导入需提供 --task-id、--name 和 --model')
    print(upload(args.url,demo() if args.demo else local(args.directory,args.task_id,args.name,args.model)))
