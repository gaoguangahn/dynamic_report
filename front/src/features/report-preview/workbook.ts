/** 读取 Excel 的缓存值，保留工作表行序、复合指标、缺失值和多层表头。 */
import readWorkbook, { type Row, type Sheet } from 'read-excel-file/browser';

export const show = (value: unknown) => value == null || value === '' ? '—' : String(value);
const keyOf = (scene: string, metric: string) => JSON.stringify([scene.trim(), metric.trim()]);
export interface Metric { scene: string; label: string; standard: string; value: string; raw: string; key: string }
export async function loadWorkbook(file: Blob, name: string) {
  const sheets = await readWorkbook(file);
  const summary = sheets.find(sheet => /^0[.．]/.test(sheet.sheet));
  const header = summary?.data.findIndex(row => row.includes('测试场景') && row.includes('测试指标'));
  if (!summary || header == null || header < 0) throw new Error('工作簿缺少「0.结果汇总」的场景和指标表头。');
  let scene = '';
  const metrics: Metric[] = [];
  for (const [group, label, standard, value, raw] of summary.data.slice(header + 1)) {
    if (group) scene = String(group);
    if (label && scene) metrics.push({ scene, label: String(label), standard: show(standard), value: show(value), raw: show(raw), key: keyOf(scene, String(label)) });
  }
  const [info, ...devices] = summary.data.slice(0,header).flat().filter(Boolean).join('\n').split(/\r?\n/);
  return { name, metrics, devices, info: info || '', sheets: sheets.filter(sheet => sheet !== summary) };
}
export type Workbook = Awaited<ReturnType<typeof loadWorkbook>>;
export function family(name: string) {
  if (/启动响应|启动耗时/.test(name)) return '启动响应 / 耗时';
  if (/点击/.test(name)) return '应用内点击';
  if (/BD|ANIMATOR|FLUENCY/i.test(name)) return '性能雷达 BD';
  if (/内存/.test(name)) return '内存';
  if (/IO/i.test(name)) return 'IO';
  if (/自启|清理/.test(name)) return '自启与清理';
  return name;
}

export function sections(sheet: Sheet) {
  // 自启页是多段独立表格，以空行分隔；各段拥有自己的表头。
  const blocks: Row[][] = [[]];
  for (const row of sheet.data) {
    if (row.every(cell => cell == null || cell === '')) {
      if (family(sheet.sheet) === '自启与清理' && blocks.at(-1)!.length) blocks.push([]);
    } else blocks.at(-1)!.push(row);
  }
  return blocks.filter(block => block.length).map(block => {
    const multi = /^1[012]\./.test(sheet.sheet) && block.length > 1;
    let parent = '';
    const cols = block[0].map((cell,index) => {
      if (cell != null) parent = String(cell);
      return multi && block[1][index] != null ? parent + ' · ' + block[1][index] : show(cell);
    });
    const groupEnd = cols.indexOf('statistics');
    let last: Row = [];
    const rows = block.slice(multi ? 2 : 1).map(row => {
      // 统计页仅对分组身份列展开合并单元格。指标值保持源文件空值。
      const cells = row.map((cell,index) => index < groupEnd && cell == null ? last[index] ?? null : cell);
      last = cells;
      return cells;
    });
    return { cols, rows };
  });
}

// 同口径数值才计算差值。百分数用百分点，冷温热或均值/标准差逐项对齐。
export function difference(a?: string, b?: string) {
  if (!a || !b) return '—';
  const left = a.split('/'), right = b.split('/');
  if (left.length !== right.length) return '—';
  const values = left.map((item, index) => {
    const parse = (text: string) => /^([+-]?\d+(?:\.\d+)?)\s*(%)?$/.exec(text.trim());
    const x = parse(item), y = parse(right[index]);
    if (!x || !y || x[2] !== y[2]) return null;
    const delta = +(Number(x[1]) - Number(y[1])).toFixed(4);
    return (delta > 0 ? '+' : '') + delta + (x[2] ? ' 个百分点' : '');
  });
  return values.includes(null) ? '—' : values.join(' / ');
}
