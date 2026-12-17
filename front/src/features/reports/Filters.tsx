/** 以草稿表单组织应用、Activity、启动类型、轮次与用例筛选，提交后更新报告范围。 */
import { Filter, RotateCcw } from 'lucide-react';
import type { Aggregate, StartupType, Task } from '../../shared/api/contracts';
import { startupTypes } from '../../shared/format';
import { EMPTY_FILTERS, facetValues, type FilterDraft } from './model';

export function Filters({ draft, onChange, onApply, onReset, facets, tasks, disabled, dirty }: {
  draft: FilterDraft; onChange: (value: FilterDraft) => void; onApply: () => void; onReset: () => void;
  facets: Aggregate[]; tasks: Task[]; disabled: boolean; dirty: boolean;
}) {
  const packages = [...new Set([
    ...facetValues(facets, 'package_name'),
    ...tasks.flatMap(task => task.environment.applications?.map(app => app.package_name) || []),
    ...(draft.packageName ? [draft.packageName] : []),
  ])].sort();
  const activities = facetValues(facets, 'activity');
  const rounds = facetValues(facets, 'round').sort((a, b) => Number(a) - Number(b));
  const cases = facetValues(facets, 'case_name');
  const set = (key: keyof FilterDraft, value: string) => onChange({ ...draft, [key]: value });
  return <form className="filters" onSubmit={event => { event.preventDefault(); onApply(); }} aria-label="报告筛选条件">
    <div className="filter-title"><Filter size={15} /><strong>筛选条件</strong>{dirty && <span>待应用</span>}</div>
    <div className="filter-controls">
      <label>应用包名<select aria-label="应用包名" value={draft.packageName} disabled={disabled} onChange={e => set('packageName', e.target.value)}>
        <option value="">全部应用</option>{packages.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <label className="activity-filter">Activity<select aria-label="Activity" value={draft.activity} disabled={disabled} onChange={e => set('activity', e.target.value)}>
        <option value="">全部 Activity</option>{[...new Set([...activities, ...(draft.activity ? [draft.activity] : [])])].map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <label>启动类型<select aria-label="启动类型" value={draft.startupType} disabled={disabled} onChange={e => set('startupType', e.target.value as StartupType | '')}>
        <option value="">全部类型</option>{Object.entries(startupTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="round-filter">轮次<select aria-label="轮次" value={draft.round} disabled={disabled} onChange={e => set('round', e.target.value)}>
        <option value="">全部轮次</option>{[...new Set([...rounds, ...(draft.round ? [draft.round] : [])])].map(value => <option key={value} value={value}>第 {value} 轮</option>)}</select></label>
      <button className="button primary" type="submit" disabled={disabled}>应用筛选</button>
      <button className="button text-button" type="button" disabled={disabled || JSON.stringify(draft) === JSON.stringify(EMPTY_FILTERS) && !dirty} onClick={onReset}><RotateCcw size={14} />重置</button>
    </div>
    <details className="advanced-filter"><summary>更多条件</summary><label>用例<select aria-label="用例" value={draft.caseName} disabled={disabled} onChange={e => set('caseName', e.target.value)}>
      <option value="">全部用例</option>{[...new Set([...cases, ...(draft.caseName ? [draft.caseName] : [])])].map(value => <option key={value} value={value}>{value}</option>)}</select></label></details>
  </form>;
}
