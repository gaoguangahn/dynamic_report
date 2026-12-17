/** 组织第 0 页和各指标明细页，所有请求使用同一批次和设备修订。 */
import { useState } from 'react';
import { CheckCheck, RefreshCw, Smartphone } from 'lucide-react';
import type { Sample } from '../../shared/api/contracts';
import { useResource } from '../../shared/hooks/useResource';
import { Empty, ErrorState, Loading } from '../../shared/ui/Feedback';
import { loadRun } from '../runs/api';
import { loadAggregates } from './api';
import { EMPTY_FILTERS, queryContext, startupGroups, toFilters, type MetricView, type StartupGroup } from './model';
import { dateTime, statuses } from '../../shared/format';
import { Filters } from './Filters';
import { SummarySheet } from './SummarySheet';
import { DetailsTable, SummaryTable } from './ReportTable';
import { SampleDialog } from './SampleDialog';

const OVERVIEW = '0. 结果汇总';
const STARTUP = '启动响应 / 耗时';
const MODULES = [OVERVIEW, STARTUP, '启动退出动效', '应用内点击响应', '性能雷达 BD', '内存', 'IO', '自启动'];
const TASK_LIMIT = 20;

export function ReportWorkspace({ runId, versionId }: { runId: string; versionId: string }) {
  const resource = useResource(runId, signal => loadRun(runId, signal));
  const [selectedTasks, setSelectedTasks] = useState<string[] | null>(null);
  const [draft, setDraft] = useState({ ...EMPTY_FILTERS });
  const [applied, setApplied] = useState({ ...EMPTY_FILTERS });
  const [view, setView] = useState<'detail' | 'summary'>('detail');
  const [group, setGroup] = useState<StartupGroup>('package');
  const [module, setModule] = useState(OVERVIEW);
  const [metric, setMetric] = useState<MetricView>('both');
  const [sample, setSample] = useState<Sample | null>(null);
  const [refreshEpoch, setRefreshEpoch] = useState(0);
  const run = resource.data;

  // 摘要固定使用当前版本的默认设备。数据表的设备与筛选调整不改变首页口径。
  const matched = run?.tasks.filter(task => task.version_id === versionId) || [];
  const defaultTasks = matched.slice(0, TASK_LIMIT);
  const tasks = selectedTasks === null ? defaultTasks : matched.filter(task => selectedTasks.includes(task.task_id));
  const isStartup = module === STARTUP;
  const isOverview = module === OVERVIEW;
  const canQuery = isStartup && run && !resource.loading;
  const context = canQuery && tasks.length ? queryContext(run, tasks, toFilters(applied)) : null;
  const facetContext = canQuery && tasks.length ? queryContext(run, tasks, {}) : null;
  const overviewContext = isOverview && run && !resource.loading && defaultTasks.length ? queryContext(run, defaultTasks, {}) : null;
  const reportKey = context ? JSON.stringify([context, refreshEpoch]) : null;
  const facets = useResource(facetContext ? JSON.stringify([facetContext, refreshEpoch]) : null,
    signal => loadAggregates({ ...facetContext!, group_by: ['package_name', 'activity', 'startup_type', 'round', 'case_name'] }, signal));
  const overview = useResource(overviewContext ? JSON.stringify([overviewContext, refreshEpoch]) : null, async signal => {
    const [overall, byType] = await Promise.all([
      loadAggregates({ ...overviewContext!, view: 'overview' }, signal),
      loadAggregates({ ...overviewContext!, group_by: ['startup_type'] }, signal),
    ]);
    return { overall, byType: byType.items };
  });

  const refresh = () => {
    setSample(null);
    resource.retry();
    setRefreshEpoch(value => value + 1);
  };
  const toggleTask = (id: string) => {
    const current = tasks.map(task => task.task_id);
    if (current.includes(id)) setSelectedTasks(current.filter(value => value !== id));
    else if (current.length < TASK_LIMIT) setSelectedTasks([...current, id]);
    setSample(null);
  };

  if (resource.error) return <ErrorState error={resource.error} onRetry={refresh} />;
  if (!run) return <section className="panel"><Loading label="正在读取批次和设备环境…" /></section>;
  const dirty = JSON.stringify(draft) !== JSON.stringify(applied);

  return <div className="report-workspace">
    <div className="workspace-title detail-title"><div><h1>{run.name}</h1><p className="mono">{run.run_id}</p></div>
      <div className="detail-meta"><span className={`status-badge ${run.status}`}><i />{statuses[run.status]}</span><span>{dateTime(run.started_at)}</span>
        {run.tasks.some(task => task.environment.synthetic) && <span className="demo-badge">模拟数据</span>}
        {(isStartup || isOverview) && <button className="button secondary" disabled={resource.loading} onClick={refresh}><RefreshCw size={14} />刷新报告</button>}
      </div>
    </div>
    <nav className="module-nav" aria-label="报告模块">{MODULES.map(label =>
      <button key={label} aria-pressed={label === module} onClick={() => { setModule(label); setSample(null); }}>{label}</button>)}</nav>
    {!isStartup && !isOverview ? <section className="panel"><Empty title={`${module}尚未接入`}>启动响应和耗时可查询，其他指标的原始数据已可上传和回读。</Empty></section>
      : !matched.length ? <section className="panel"><Empty title="当前批次没有匹配版本的设备">请选择此版本下的其他测试报告。</Empty></section>
      : isOverview ? (
        overview.error ? <ErrorState error={overview.error} onRetry={refresh} />
          : !overview.data || overview.loading ? <section className="panel"><Loading label="正在读取结果汇总…" /></section>
          : <SummarySheet run={run} tasks={defaultTasks} matchedCount={matched.length}
            overview={overview.data.overall} byType={overview.data.byType} />
      ) : <>
        <section className="panel results-panel" aria-label="启动数据">
          <div className="results-heading">
            <div className="view-switch" role="group" aria-label="数据视图">
              <button type="button" aria-pressed={view === 'detail'} onClick={() => setView('detail')}>样本明细</button>
              <button type="button" aria-pressed={view === 'summary'} onClick={() => setView('summary')}>统计汇总</button>
            </div>
            <label>指标<select value={metric} onChange={event => setMetric(event.target.value as MetricView)}>
              <option value="both">响应和耗时</option><option value="response_time">仅响应</option><option value="spend_time">仅耗时</option>
            </select></label>
            {view === 'summary' && <label>汇总维度<select value={group} onChange={event => setGroup(event.target.value as StartupGroup)}>
              {Object.entries(startupGroups).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
            </select></label>}
          </div>
          <div className="results-filters">
            <details className="device-filter">
              <summary>设备 {tasks.length} / {matched.length}</summary>
              <div className="device-list">
                <button type="button" className="all-devices" onClick={() => { setSelectedTasks(null); setSample(null); }}>
                  <CheckCheck size={14} />{matched.length > TASK_LIMIT ? '选择前 20 台' : '全选'}
                </button>
                {matched.map(task => {
                  const checked = tasks.some(value => value.task_id === task.task_id);
                  return <label className={`device-chip ${checked ? 'checked' : ''}`} key={task.task_id}>
                    <input type="checkbox" aria-label={`设备 ${task.serial}`} checked={checked}
                      disabled={resource.loading || (!checked && tasks.length >= TASK_LIMIT)} onChange={() => toggleTask(task.task_id)} />
                    <Smartphone size={14} /><span>{task.serial}</span>
                  </label>;
                })}
              </div>
              {run.tasks.length !== matched.length && <p className="scope-note">批次共 {run.tasks.length} 台设备，当前版本匹配 {matched.length} 台。</p>}
              {matched.length > TASK_LIMIT && <p className="scope-note">单次最多选择 {TASK_LIMIT} 台设备。</p>}
            </details>
            <Filters draft={draft} onChange={setDraft} onApply={() => { setApplied({ ...draft }); setSample(null); }}
              onReset={() => { setDraft({ ...EMPTY_FILTERS }); setApplied({ ...EMPTY_FILTERS }); setSample(null); }}
              facets={facets.data?.items || []} tasks={tasks} disabled={resource.loading || !tasks.length} dirty={dirty} />
            {view === 'summary' && <p className="table-context">按已应用的筛选条件统计全部匹配样本。时间单位 ms，缺失值不计入对应指标。</p>}
          </div>
          {resource.loading ? <Loading label="正在刷新报告…" />
            : !tasks.length ? <Empty title="请选择至少一台设备">在表格上方的设备筛选中选择设备。</Empty>
            : facets.error ? <ErrorState error={facets.error} onRetry={refresh} />
            : context && (view === 'summary'
                ? <SummaryTable key={reportKey + ':' + group} context={context} metric={metric} group={group} onRefresh={refresh} />
                : <DetailsTable key={reportKey} context={context} metric={metric} onSample={setSample} onRefresh={refresh} />)}
        </section>
        {sample && <SampleDialog sample={sample} metric={metric} onClose={() => setSample(null)} />}
      </>}
  </div>;
}
