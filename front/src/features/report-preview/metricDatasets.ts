/** 将工作表转换成对应统计口径的记录，保留用于核对的来源字段。 */
import { family, sections, show, type Workbook } from './workbook';
export type RecordRow = Record<string,string>;
export interface Dataset {
  name: string;
  dims: string[];
  measures: string[];
  rows: RecordRow[];
  method: '均值' | '合计' | '明细' | '原表汇总' | '设备汇总' | '内存均值' | '慢读比例';
  deviceRows?: RecordRow[];
  initial?: string;
  defaultFields?:string[];
  defaultDims?:string[];
  // 维度在前，指标居中，文件名与时间等追溯字段置后。
  context?:string[];
  tail?:string[];
  overview?: boolean;
  // 每条源记录贡献一次，统计时显示 Numbers，明细不重复显示常量。
  rowCount?: string;
  ratio?: { field: string; numerator: string; denominator: string };
}
export function numeric(text?:string) {
  if (!text) return null;
  const match = /^(-?\d[\d,]*(?:\.\d+)?)(?:%|K(?:\s*\(.*\))?)?$/.exec(text.trim());
  const value = match ? Number(match[1].replaceAll(',','')) : NaN;
  return Number.isFinite(value) ? value : null;
}
export function datasets(book:Workbook | undefined, module:string): Dataset[] {
  const result:Dataset[] = [];
  let deviceRows:RecordRow[] | undefined;
  for (const sheet of book?.sheets.filter(s => family(s.sheet) === module) ?? []) {
    for (const part of sections(sheet)) {
      const cols = part.cols;
      const rows = part.rows.map(cells => Object.fromEntries(cols.map((c,i) => [c,show(cells[i])])));
      const add = (name: string, dims: string[], measures: string[], method: Dataset['method'], data = rows,
        options: Pick<Dataset, 'initial' | 'overview' | 'rowCount' | 'ratio' | 'defaultFields' | 'defaultDims' | 'context' | 'tail'> = {}) => {
        if (measures.length || method==='明细') result.push({name, dims, measures, method, rows:data, defaultFields:measures, ...options});
      };
      if (module === '应用内点击' && cols.includes('dur') && cols.includes('Trace')) {
        add('点击响应',['Case','Package','Activity','SN','Loop','Scene','Type'],['dur',...cols.filter(c=>c.endsWith('_dur_ns'))], '均值',rows,{
          defaultDims:['Case','Package','Activity'],context:['SN','Loop','Case','Type','Package','Activity','Scene'],tail:['Trace'],
        });
      } else if (module === '性能雷达 BD' && cols.includes('Comment')) {
        // 整理表仅提供桶名称。筛选、分组和下钻始终基于同一批 BD 原始记录。
        for (const category of new Set(rows.map(r=>r.Comment))) {
          const kind = category==='ANIMATION_JANK_FRAME' ? 'ANIMATOR'
            : category==='FLUENCY_FLING_JANK_FRAME' ? 'FLUENCY' : undefined;
          const header = kind && book?.sheets.find(s=>s.sheet.includes(kind+'整理'))?.data[0];
          const labels = header ? header.map(String).filter(c=>/^Number(?:\(|>)/.test(c)) : [];
          const data = rows.filter(r=>r.Comment===category);
          const bins = cols.filter(c=>/^Count \d+$/.test(c) && data.some(row=>numeric(row[c])!==null));
          const fields = bins.map(c=>labels[Number(c.slice(6))] ?? c);
          const dims = ['Activity',...(data.some(r=>r.Type!=='—')?['Type']:[])];
          const records = data.map(row=>({
            ...row, Activity:row.Name, Numbers:'1',
            ...Object.fromEntries(bins.map((c,i)=>[fields[i],row[c]]))
          }));
          add(kind==='ANIMATOR'?'动效 ANIMATOR':kind==='FLUENCY'?'滑动 FLUENCY':category,
            [...dims,'sn','loop','case'],['Numbers',...fields],'合计',records,{
              defaultDims:dims, context:['sn','loop','case',...dims],rowCount:'Numbers',
            });
        }
      } else if (module === '内存') {
        const dims = cols.filter(c => ['sn','loop','case'].includes(c));
        const measures = cols.filter(c => !dims.includes(c));
        const counts = measures.filter(c=>/ · (am_kill|lmkd|kswapd_high_wmark_hit_quickly|kswapd_low_wmark_hit_quickly)$/.test(c));
        const snapshots=measures.filter(c=>!counts.includes(c));
        add(dims.includes('case') ? '用例内存快照' : '轮次内存日志',dims,snapshots,dims.includes('case')?'内存均值':'明细',rows,
          {initial:snapshots.find(c=>c.endsWith('MemAvailable')),
            defaultFields:dims.includes('case') ? snapshots.filter(c=>/ · (MemFree|MemAvailable|Active\(anon\)|Inactive\(anon\)|Active\(file\)|Inactive\(file\)|Slab|workingset_refault_anon|workingset_refault_file)$/.test(c)) : snapshots,
            defaultDims:[]});
        add(dims.includes('case')?'kswapd 计数':'轮次清理计数',dims,counts,dims.includes('case')?'合计':'明细',rows,{defaultDims:[]});
      } else if (module==='IO' && cols.includes('R-sectors-start')) {
        // 原始工作表没有 Timestamp，不能用行号重建每台设备的测试边界。
        deviceRows=rows;
      } else if (module === 'IO' && cols.includes('stage')) {
        const dims=['sn','loop','case','stage'];
        add('IOStat',dims,cols.filter(c=>!dims.includes(c)),'设备汇总',rows,{
          initial:'R-sectors',defaultDims:['sn'],
          defaultFields:cols.filter(c=>c.endsWith('sectors'))
        });
      } else if (module === 'IO' && cols.some(c => c.startsWith('Latency-'))) {
        for (const layer of ['fs','blk','scsi']) {
          const prefix = 'Latency-' + layer + ' · ';
          const measures = cols.filter(c => c.startsWith(prefix));
          const numerator = prefix + 'read(>16ms)', denominator = prefix + 'read_cnt';
          const ratio = measures.includes(numerator) && measures.includes(denominator)
            ? { field: '慢读比例（>16 ms）', numerator, denominator } : undefined;
          add('IOMeasure · '+layer.toUpperCase(),['sn','loop'],measures,ratio?'慢读比例':'明细',rows,{ratio,defaultDims:[],tail:['log_name']});
        }
      } else if (module === '自启与清理') {
        if (cols.includes('被拉起进程名')) {
          add('进程启动',['被拉起进程名','拉起方式','拉起方','自启原因'],['自启次数'],'原表汇总');
        } else if (cols.includes('清理次数')) {
          const byProcess = cols.includes('进程名');
          add(byProcess?'进程清理':'清理原因',cols.filter(c => ['进程名','清理原因'].includes(c)),cols.filter(c=>c==='清理次数'||c==='比例'),'原表汇总');
        }
        else if (cols.some(c => c.includes('时间段'))) {
          const time = cols.find(c => c.includes('时间段'))!;
          let process = '—';
          const data = rows.map(r => {
            if (r['进程名'] !== '—') process = r['进程名'];
            return {...r,'进程名':process};
          });
          add(time,['进程名'],[],'明细',data,{tail:[time],initial:time});
        } else if (rows.length === 1) {
          add(cols[0],[],cols.filter(c => numeric(rows[0][c]) !== null),'合计',rows,{overview:true});
        }
      }
    }
  }
  if (deviceRows?.length) {
    const io=result.find(d=>d.method==='设备汇总');
    if (io) io.deviceRows=deviceRows;
    else result.push({name:'IOStat',dims:['sn'],rows:deviceRows,method:'原表汇总',
      measures:Object.keys(deviceRows[0]).filter(c=>c!=='sn')});
  }
  return result;
}
