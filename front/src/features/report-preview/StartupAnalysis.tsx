/** 启动工作表保留原始设备、场景和 Trace，复用各模块的统计与下钻。 */
import { useMemo } from 'react';
import type { Sheet } from 'read-excel-file/browser';
import { GroupedView } from './GroupedMetricPage';
import type { Dataset } from './metricDatasets';
import { show } from './workbook';

function startup(sheet?: Sheet): Dataset | undefined {
  if (!sheet) return;
  const [header,...rows] = sheet.data;
  return {
    name:'启动分析', dims:['Package','StartType','Activity','SN','Loop','Case','Scene'],
    initial:'SpendTime', measures:['ResponseTime','SpendTime',...header.map(String).filter(c=>c.endsWith('_dur_ns'))], method:'均值',
    rows:rows.map(row => Object.fromEntries(header.map((name,i)=>[String(name),show(row[i])]))),
  };
}

export function StartupAnalysis({source,baseline}:{source:Sheet;baseline?:Sheet}) {
  const current = useMemo(()=>startup(source),[source]);
  const base = useMemo(()=>startup(baseline),[baseline]);
  return <section className="sheet metric-page"><GroupedView current={current} base={base} comparing={!!baseline}/></section>;
}
