/** 按完整工作表分组，统计结果与下钻共用同一组有效记录。 */
import { numeric, type Dataset, type RecordRow } from './metricDatasets';
import { stats } from './previewData';

const titles: Record<string,string> = {
  sn:'设备', SN:'设备', loop:'轮数', Loop:'轮数', case:'用例', Case:'用例', Package:'包名',
  Name:'窗口名', Type:'类型', stage:'采集阶段', Scene:'场景', dur:'点击响应 (ms)',
  StartType:'启动类型', SpendTime:'耗时 (ms)', ResponseTime:'响应 (ms)',
};
export function title(field: string) {
  return titles[field] ?? field;
}

export function groupRows(data: Dataset | undefined, dims: string[], filters: Record<string,string>) {
  const groups = new Map<string,RecordRow[]>();
  const conditions = Object.entries(filters).filter(([,v])=>v);
  for (const row of data?.rows ?? []) {
    if (conditions.some(([key,value]) => row[key] !== value)) continue;
    const key = JSON.stringify(dims.map(d => row[d] ?? '—'));
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(row);
  }
  return groups;
}

// 原始字段只用于取数。启动和点击处理器写入 Excel 前已将线程时长从 ns 换算为 ms。
const capacity=(field:string)=>field.startsWith('/proc/meminfo · ');
export function metricTitle(field:string, method?:string) {
  const label=field.split(' · ').at(-1)!;
  if (label.endsWith('_dur_ns')) return label.slice(0,-3)+' (ms)';
  if (capacity(field)) return label+(method==='内存均值'?' (MiB)':' (KiB)');
  if (field.startsWith('dumpsys meminfo · ')) return label+' (KiB)';
  return title(label);
}
export const quantiles:Record<string,number> = {P25:.25,P50:.5,P75:.75,P95:.95};
export function summarize(rows: RecordRow[] = [], field: string, ratio?: Dataset['ratio']) {
  let total = 0, slow = 0;
  const valid: RecordRow[] = [];
  const values: number[] = [];
  for (const row of rows) {
    if (ratio && field===ratio.field) {
      const n = numeric(row[ratio.numerator]), d = numeric(row[ratio.denominator]);
      if (n === null || d === null || d <= 0 || n < 0 || n > d) continue;
      total += d;
      slow += n;
    } else {
      const value = numeric(row[field]);
      if (value === null) continue;
      values.push(value);
    }
    valid.push(row);
  }
  const s = stats(values);
  const results: Record<string,number|null> = {
    高值:s.max, 样本数:valid.length, 最小值:s.min, P25:s.p25, P75:s.p75, 均值:s.avg, P50:s.p50, P95:s.p95, 最大值:s.max, 标准差:s.stddev,
    设备汇总:rows.length===1 ? values[0] : null,
    原表汇总:rows.length===1 ? values[0] : null,
    内存均值:s.avg===null ? null : s.avg/(capacity(field)?1024:1),
    合计:values.reduce((a,b)=>a+b,0),
    慢读比例:field===ratio?.field ? (total ? 100*slow/total : null) : values.reduce((a,b)=>a+b,0),
  };
  // 同一列只排序一次，单元格和详情复用未舍入的统计值。
  return (method:string) => ({valid, value:valid.length || method==='样本数' ? results[method] : null, total, slow});
}
export type Result = ReturnType<ReturnType<typeof summarize>>;
export type Selection = { name:string; field:string; 本次:Result; 基线:Result; side:'本次'|'基线'; method:string };

// 示例报告采用中点取偶，232.625 显示为 232.62。仅在输出端舍入。
const rounding = {roundingMode:'halfEven',maximumFractionDigits:2} as const;
const decimal = new Intl.NumberFormat('en-US',{...rounding,minimumFractionDigits:2,useGrouping:false});
export function numberText(value:number|string|undefined){
  if(value===undefined || value==='')return '—';
  const n=Number(value);
  return Number.isFinite(n) && !Number.isInteger(n)?decimal.format(n):String(value);
}
export function display(value:number|null, field:string, method:string, diff=false) {
  if (value===null) return '—';
  const percent = method!=='整组' && method!=='样本数' && ((method==='慢读比例' && field.startsWith('慢读比例')) || /占比|^比例$/.test(field));
  const sign = diff && value>0 ? '+' : '';
  return sign + (percent ? numberText(value)+(diff?' 个百分点':'%') : numberText(value));
}


