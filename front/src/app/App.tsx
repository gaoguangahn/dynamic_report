/** 组装目录、批次和报告工作台；URL 保留版本/批次身份以便刷新或分享当前入口。 */
import { useEffect, useState } from 'react';
import { Activity, ArrowLeft, ChevronRight, Menu, RefreshCw } from 'lucide-react';
import { useCursorPage, useResource } from '../shared/hooks/useResource';
import { Empty, ErrorState, Loading } from '../shared/ui/Feedback';
import { CatalogTree } from '../features/catalog/CatalogTree';
import { flattenVersions, loadCatalog, type SelectedVersion } from '../features/catalog/api';
import { loadRuns } from '../features/runs/api';
import { RunList } from '../features/runs/RunList';
import { ReportWorkspace } from '../features/reports/ReportWorkspace';

function locationFor(version: string, run?: string) {
  const url = new URL(window.location.href);
  url.searchParams.set('version', version);
  if (run) url.searchParams.set('run', run); else url.searchParams.delete('run');
  return url.pathname + url.search;
}

function readLocation() {
  const params = new URLSearchParams(window.location.search);
  return { version: params.get('version'), run: params.get('run') };
}

function VersionWorkspace({ selected, runId, navigate }: {
  selected: SelectedVersion; runId: string | null; navigate: (version: string, run?: string) => void;
}) {
  const page = useCursorPage();
  const version = selected.version.id;
  const runs = useResource(runId ? null : JSON.stringify([version, page.cursor]), signal => loadRuns(version, page.cursor, signal));
  return <>
    <div className="breadcrumb"><span>{selected.model.model_code}</span><ChevronRight size={12} /><strong>{selected.version.version_code}</strong></div>
    {runId ? <>
      <button className="button secondary back-to-list" onClick={() => navigate(version)}><ArrowLeft size={14} />返回报告列表</button>
      <a className="button secondary" href={`/report-preview.html?reports&run=${encodeURIComponent(runId)}`}>编辑报告版本与导出</a>
      <ReportWorkspace key={runId} runId={runId} versionId={version} />
    </> : <>
      <div className="workspace-title"><div><h1>{selected.version.version_code}</h1></div></div>
      {runs.error ? <ErrorState error={runs.error} onRetry={() => { page.index > 0 ? page.previous() : runs.retry(); }} />
        : !runs.data || runs.loading ? <section className="panel"><Loading label="正在加载报告列表…" /></section>
        : runs.data.items.length ? <RunList page={runs.data} open={id => navigate(version, id)} href={id => locationFor(version, id)}
          index={page.index} previous={page.previous} next={page.next} />
        : <section className="panel report-index"><div className="list-toolbar"><h2>报告列表</h2><span className="count-label">0 份报告</span></div>
          <Empty title="该版本暂无报告">上传测试结果后可在这里查看。</Empty></section>}
    </>}
  </>;
}

export function App() {
  const catalog = useResource('catalog', loadCatalog);
  const [location, setLocation] = useState(readLocation);
  const [drawer, setDrawer] = useState(false);
  const versions = flattenVersions(catalog.data || []);
  const selected = versions.find(value => value.version.id === location.version) ?? versions[0];
  const navigate = (version: string, run?: string) => {
    window.history.pushState(null, '', locationFor(version, run));
    setLocation(readLocation());
    setDrawer(false);
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    const onPopState = () => { setLocation(readLocation()); setDrawer(false); };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  return <div className="app-shell">
    <a className="skip-link" href="#main-content">跳转到报告内容</a>
    <header className="app-header"><div className="brand"><button className="mobile-menu icon-button" aria-label="打开版本目录" onClick={() => setDrawer(!drawer)}><Menu size={21} /></button><img src="/favicon.svg" alt="" /><div><strong>动态性能</strong><span>REPORT PLATFORM</span></div></div>
      <div className="header-section"><Activity size={16} /><span>报告工作台</span></div>
      <div className="header-right"><span className={`connection-dot ${catalog.error ? 'offline' : catalog.loading ? 'pending' : ''}`} /><span>{catalog.error ? '服务连接异常' : catalog.loading ? '正在连接服务' : '报告服务已连接'}</span><span className="local-label">本地工作区</span></div></header>
    {drawer && <button className="drawer-scrim" aria-label="关闭版本目录" onClick={() => setDrawer(false)} />}
    <aside className={`sidebar ${drawer ? 'drawer-open' : ''}`}><div className="sidebar-top"><div><span className="eyebrow">WORKSPACE</span><h2>测试报告</h2></div><button className="icon-button" aria-label="刷新版本目录" onClick={catalog.retry}><RefreshCw size={15} className={catalog.loading ? 'spin' : ''} /></button></div>
      {catalog.error ? <ErrorState error={catalog.error} onRetry={catalog.retry} /> : !catalog.data ? <Loading label="正在读取目录…" /> : <CatalogTree tree={catalog.data} selected={selected?.version.id ?? null} onSelect={id => navigate(id)} />}
    </aside>
    <main id="main-content" className="main-content">
      {selected ? <VersionWorkspace key={selected.version.id} selected={selected} runId={selected.version.id === location.version ? location.run : null} navigate={navigate} /> : catalog.error ? <section className="panel"><Empty title="等待报告服务连接">连接成功后可查看版本目录和测试报告。</Empty></section> : !catalog.loading && !versions.length ? <section className="panel"><Empty title="还没有可查看的系统版本">在后端登记目录和测试任务后刷新页面。</Empty></section> : <Loading label="正在准备报告工作台…" />}
    </main>
  </div>;
}
