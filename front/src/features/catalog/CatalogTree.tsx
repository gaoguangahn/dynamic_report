/** 展示可搜索、可折叠的型号→版本导航；版本选择由应用入口管理。 */
import { useState } from 'react';
import { ChevronDown, ChevronRight, Search, Smartphone } from 'lucide-react';
import type { ModelNode } from './api';
import { Empty } from '../../shared/ui/Feedback';

export function CatalogTree({ tree, selected, onSelect }: { tree: ModelNode[]; selected: string | null; onSelect: (id: string) => void }) {
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const term = search.trim().toLowerCase();
  const toggle = (id: string) => setCollapsed(old => { const next = new Set(old); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const models = tree.map(model => ({
    ...model,
    versions: model.versions.filter(version => model.model_code.toLowerCase().includes(term)
      || version.version_code.toLowerCase().includes(term)),
  })).filter(model => !term || model.versions.length > 0);
  return <>
    <div className="sidebar-heading"><span>版本目录</span><span className="subtle">{tree.length} 个型号</span></div>
    <label className="tree-search"><Search size={15} /><input aria-label="搜索型号或版本" value={search} onChange={e => setSearch(e.target.value)} placeholder="搜索型号或版本" /></label>
    <nav className="catalog-tree" aria-label="设备型号版本目录">
      {models.map(model => {
        const expanded = !!term || !collapsed.has(model.model_code);
        return <div className="model-node" key={model.model_code}>
          <button className="tree-folder model" onClick={() => toggle(model.model_code)} aria-expanded={expanded}>
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}<Smartphone size={14} />
            <span>{model.model_code}</span><small>{model.versions.length}</small>
          </button>
          {expanded && <div className="version-branch">{model.versions.map(version => <button key={version.id}
            className={`tree-version ${selected === version.id ? 'selected' : ''}`} aria-current={selected === version.id ? 'page' : undefined}
            title={version.version_code} onClick={() => onSelect(version.id)}><span className="version-dot" /><span>{version.version_code}</span>
            {selected === version.id && <span className="active-dot" />}</button>)}</div>}
        </div>;
      })}
      {term && models.length === 0 && <Empty title="没有匹配的版本">试试型号编码或版本号。</Empty>}
      {!tree.length && <Empty title="暂无版本目录">登记设备型号和版本后将在这里显示。</Empty>}
    </nav>
    <div className="sidebar-note"><div className="connection-dot" /><div><strong>版本与设备独立归属</strong><p>混合批次按当前版本匹配设备</p></div></div>
  </>;
}
