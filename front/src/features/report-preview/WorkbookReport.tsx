/** 用真实 Excel 驱动报告概览、指标分组视图、样本筛选和本地基线对比。 */
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, FileSpreadsheet, GitCompareArrows, X } from 'lucide-react';
import { family, loadWorkbook, type Workbook } from './workbook';
import example from './synthetic-demo.xlsx?url';
import './preview.css';
import './workbook.css';
import { StartupAnalysis } from './StartupAnalysis';
import { MetricAnalysis } from './GroupedMetricPage';

const analysisModules = ['应用内点击','性能雷达 BD','内存','IO','自启与清理'];

import { Overview } from './Overview';

function WorkbookReport() {
  const [book,setBook] = useState<Workbook>();
  const [baseline,setBaseline] = useState<Workbook>();
  const [module,setModule] = useState('结果汇总');
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState('');
  const [retry,setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(example).then(response => { if (!response.ok) throw Error('读取示例报告失败'); return response.blob(); })
      .then(blob => loadWorkbook(blob,'synthetic-demo.xlsx')).then(result => { if (live) setBook(result); })
      .catch(err => { if (live) setError(String(err)); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [retry]);
  const choose = async (file: File | undefined, base: boolean) => {
    if (!file) return;
    setBusy(true); setError('');
    try { const result = await loadWorkbook(file,file.name);
      if (base) setBaseline(result);
      else { setBook(result); setModule('结果汇总');  }
    } catch { setError('读取失败。请选择包含「0.结果汇总」的动态模型 .xlsx 报告。'); }
    finally { setBusy(false); }
  };
  const fileControl = (base: boolean) => <label className="control file-control">{base ? <GitCompareArrows size={15}/> : <FileSpreadsheet size={15}/>}
    {base ? baseline ? '更换基线' : '对比另一份报告' : '打开报告'}<input type="file" accept=".xlsx" aria-label={base ? '选择基线报告' : '选择当前报告'} disabled={busy}
      onChange={e => { const file = e.target.files?.[0]; e.target.value=''; void choose(file,base); }} /></label>;
  const sheets = book?.sheets.filter(sheet => family(sheet.sheet) === module) ?? [];
  const metricAnalysis = analysisModules.includes(module);
  const modules = [...new Set(book?.sheets.map(sheet=>family(sheet.sheet)))]
    .filter(name=>name==='启动响应 / 耗时' || analysisModules.includes(name));
  const startupSource = module === '启动响应 / 耗时' ? sheets.find(sheet => sheet.data[0]?.includes('SpendTime') && sheet.data[0]?.includes('ResponseTime')) : undefined;
  return <div className="workbook"><header className="top"><strong className="product"><Activity size={19}/>动态模型报告</strong>
    <a className="text-link" href="?reports">服务端报告</a></header>
    <main><header className="report-title"><div><h1>{book?.name ?? '动态模型报告'}</h1><p>{book && `${book.sheets.length + 1} 张工作表 · ${book.metrics.length} 项汇总指标`}</p></div>
      <div className="actions">{fileControl(false)}</div></header>
      {busy && <p role="status">正在读取工作簿…</p>}{error && <p role="alert">{error} {!book && <button onClick={() => {setError('');setBusy(true);setRetry(retry+1);}}>重试</button>}</p>}
      {book && <>{baseline && <div className="compare-bar"><GitCompareArrows size={16}/><strong>本次 · {book.name}</strong><span>基线 · {baseline.name}</span>
        <button className="icon" aria-label="结束对比" onClick={() => setBaseline(undefined)}><X size={15}/></button></div>}
        <nav className="tabs" aria-label="报告模块">{['结果汇总',...modules].map(label =>
          <button key={label} aria-current={module === label ? 'page' : undefined} onClick={() => setModule(label)}>{label}</button>)}</nav>
        {startupSource && <StartupAnalysis source={startupSource} baseline={baseline?.sheets.find(s => s.sheet === startupSource.sheet)}/>}
        {metricAnalysis && <MetricAnalysis key={'analysis:' + module} book={book} baseline={baseline} module={module}/>}
        {module === '结果汇总' && <div className="overview"><Overview key={book.name + retry} book={book} baseline={baseline}/></div>}
        {module === '启动响应 / 耗时' && !startupSource && <p className="empty">报告缺少启动明细。</p>}
      </>}
    </main></div>;
}
createRoot(document.getElementById('root')!).render(<WorkbookReport/>);
