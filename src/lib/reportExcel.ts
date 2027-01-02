import * as XLSX from 'xlsx';
import type { Child, RefItem, Tariff } from '../types';
import { findRef, norm, sameName, text, type ExcelError } from './excelText';

/**
 * სპეციალისტის თვიური რეპორტის Excel („შესავსები“ ფურცელი).
 * პროგრამა, დამფინანსებელი და სტატუსი ჯგუფის პირველ სტრიქონში წერია და ქვემოთ სტრიქონებზეც ვრცელდება.
 * ფასი ფაილიდან არ იკითხება: მოდის ბაზის ტარიფიდან, განსხვავება შენიშვნად ბრუნდება.
 */
const SHEET = 'შესავსები';
const COL = {
  program: 'პროგრამა', funder: 'დამფინასებელი', status: 'სტატუსი სპეციალისტის',
  pn: 'პ/ნ', name: 'სახელი, გვარი', visits: 'ვიზიტის რაოდენობა', price: 'ანაზღაურება ვიზიტის', time: 'ვიზიტის დრო',
} as const;
type ColKey = keyof typeof COL;
const KEYS = Object.keys(COL) as ColKey[];

export interface ReportExcelRow { childPn: string; tariff: Tariff; visitTime: string | null; visits: number }
export interface ReportExcelResult { rows: ReportExcelRow[]; errors: ExcelError[]; notes: string[] }
export interface ReportExcelContext {
  monthName: string; specialist: string; tariffs: Tariff[];
  children: Child[]; programs: RefItem[]; funders: RefItem[]; statuses: RefItem[]; visitTimes: RefItem[];
}

export function parseReportSheet(data: ArrayBuffer, ctx: ReportExcelContext): ReportExcelResult {
  const fail = (message: string): ReportExcelResult => ({ rows: [], errors: [{ row: 0, column: '—', message }], notes: [] });
  let cells: unknown[][];
  try {
    const wb = XLSX.read(data, { type: 'array' });
    const sheet = wb.Sheets[SHEET];
    if (!sheet) return fail(`ფაილში ფურცელი „${SHEET}“ არ არის`);
    const range = XLSX.utils.decode_range(sheet['!ref'] ?? 'A1');
    range.s = { r: 0, c: 0 };
    cells = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', blankrows: true, range });
  } catch {
    return fail('ფაილი ვერ გაიხსნა. საჭიროა .xlsx ფორმატი');
  }

  const head = cells.slice(0, 20).findIndex(r => r.some(c => norm(c) === norm(COL.pn)) && r.some(c => norm(c) === norm(COL.program)));
  if (head < 0) return fail('ცხრილის სათაური ვერ მოიძებნა („პროგრამა“, „პ/ნ“)');
  const index = {} as Record<ColKey, number>;
  for (const k of KEYS) index[k] = cells[head].findIndex(c => norm(c) === norm(COL[k]));
  const missing = KEYS.filter(k => k !== 'price' && k !== 'time' && index[k] < 0);
  if (missing.length) return fail(`სვეტი არ არის: ${missing.map(k => COL[k]).join(', ')}`);

  const top = (label: string) => {
    for (const r of cells.slice(0, head)) {
      const at = r.findIndex(c => norm(c) === label);
      if (at >= 0) return text(r[at + 1]);
    }
    return '';
  };
  const errors: ExcelError[] = [];
  const notes: string[] = [];
  const fileMonth = top('თვე');
  if (norm(fileMonth) !== norm(ctx.monthName)) {
    errors.push({ row: 1, column: 'თვე', message: `ფაილში წერია „${fileMonth || 'ცარიელი'}“, არჩეულია „${ctx.monthName}“` });
  }
  const fileName = top('სპეციალისტი');
  if (!sameName(fileName, ctx.specialist)) notes.push(`ფაილში სპეციალისტად წერია „${fileName || 'ცარიელი'}“, რეპორტი კი არის: ${ctx.specialist}`);

  const childByPn = new Map(ctx.children.map(c => [c.personalNumber, c]));
  // დამფინანსებელი ფორმაში „205169592 ერთ. ანგ. …“ სახით წერია: ჯერ სახელით ვეძებთ, მერე საიდენტიფიკაციო კოდით
  const findFunder = (v: unknown) => {
    const byName = findRef(ctx.funders, v);
    const id = text(v).match(/\d{9}/)?.[0];
    return byName ?? (id ? ctx.funders.find(f => `${f.code} ${f.name}`.includes(id)) : undefined);
  };

  const rows: ReportExcelRow[] = [];
  const seen = new Map<string, number>();
  let tariff: Tariff | undefined;
  /** დრო ფაილიდან მხოლოდ მაშინ იკითხება, როცა ტარიფში არ წერია; მთელ ჯგუფზე ერთია */
  let groupTime: string | null = null;
  let groupStarted = false;
  let empty = 0;

  cells.slice(head + 1).forEach((r, i) => {
    const row = head + i + 2;
    const cell = (k: ColKey) => (index[k] < 0 ? '' : r[index[k]]);
    const bad = (k: ColKey, message: string) => { errors.push({ row, column: COL[k], message }); };
    if (norm(cell('pn')) === 'სავალდებულო') return;

    const group = (['program', 'funder', 'status'] as const).filter(k => text(cell(k)));
    if (group.length) {
      groupStarted = true;
      tariff = undefined;
      groupTime = null;
      if (group.length < 3) {
        for (const k of ['program', 'funder', 'status'] as const) if (!group.includes(k)) bad(k, 'ცარიელია');
      } else {
        const program = findRef(ctx.programs, cell('program'));
        const funder = findFunder(cell('funder'));
        const status = findRef(ctx.statuses, cell('status'));
        if (!program) bad('program', `ცნობარში არ არის: ${text(cell('program'))}`);
        if (!funder) bad('funder', `ცნობარში არ არის: ${text(cell('funder'))}`);
        if (!status) bad('status', `ცნობარში არ არის: ${text(cell('status'))}`);
        if (program && funder && status) {
          const same = ctx.tariffs.filter(x => x.programCode === program.code && x.funderCode === funder.code && x.statusCode === status.code);
          const time = findRef(ctx.visitTimes, cell('time'))?.code;
          tariff = same.length > 1 ? same.find(x => x.visitTime === time) ?? same.find(x => !x.visitTime) : same[0];
          if (!tariff && same.length) bad('time', 'ამ პროგრამაზე რამდენიმე ტარიფია, ფაილში ვიზიტის დრო უნდა ეწეროს');
          else if (!tariff) bad('program', `ამ თვეში ტარიფი არ არის: ${program.name} · ${funder.name} · ${status.name}`);
        }
      }
    }

    const rawPn = text(cell('pn'));
    const name = text(cell('name'));
    const rawVisits = text(cell('visits'));
    if (!rawPn && !name && !rawVisits) return;
    if (!rawVisits || Number(rawVisits) === 0) { empty++; return; }
    if (!groupStarted) bad('program', 'ცარიელია');

    // Excel რიცხვად შენახულ პირად ნომერს წინა 0-ს აცლის
    const child = childByPn.get(rawPn) ?? (/^\d{8,10}$/.test(rawPn) ? childByPn.get(rawPn.padStart(11, '0')) : undefined);
    if (!rawPn) bad('pn', 'ცარიელია');
    else if (!child) bad('pn', `ბავშვი ბაზაში არ არის: ${rawPn} ${name}`);
    else if (name && !sameName(name, child.fullName)) bad('name', `ამ პ/ნ-ზე ბაზაში წერია „${child.fullName}“, ფაილში — „${name}“`);

    const visits = Number(rawVisits.replace(',', '.'));
    const visitsOk = Number.isInteger(visits) && visits >= 1 && visits <= 999;
    if (!visitsOk) bad('visits', 'უნდა იყოს მთელი რიცხვი 1-დან 999-მდე');
    if (!child || !tariff || !visitsOk) return;

    groupTime ??= findRef(ctx.visitTimes, cell('time'))?.code ?? null;
    const key = `${tariff.id}|${child.personalNumber}`;
    const first = seen.get(key);
    if (first) { bad('pn', `მეორდება: იგივე ბავშვი ამ პროგრამაში უკვე არის მე-${first} სტრიქონში`); return; }
    seen.set(key, row);
    const filePrice = text(cell('price')).replace(',', '.');
    if (filePrice && Number(filePrice) !== Number(tariff.price)) {
      notes.push(`სტრიქონი ${row}, ${child.fullName}: ფაილში ფასია ${filePrice} ₾, ბაზის ტარიფი — ${Number(tariff.price).toFixed(2)} ₾. ჩაიწერება ბაზის ტარიფი`);
    }
    rows.push({ childPn: child.personalNumber, tariff, visitTime: tariff.visitTime || groupTime, visits });
  });

  if (empty) notes.push(`${empty} სტრიქონში ვიზიტი არ წერია, არ გადმოვა`);
  if (errors.length) return { rows: [], errors, notes };
  if (!rows.length) return fail('ფაილში ვიზიტები არ არის');
  return { rows, errors, notes };
}

export async function parseReportExcel(file: File, ctx: ReportExcelContext): Promise<ReportExcelResult> {
  const fail = (message: string): ReportExcelResult => ({ rows: [], errors: [{ row: 0, column: '—', message }], notes: [] });
  if (!/\.xlsx$/i.test(file.name)) return fail('საჭიროა .xlsx ფაილი');
  if (file.size > 10 * 1024 * 1024) return fail('ფაილი 10 MB-ზე დიდია');
  return parseReportSheet(await file.arrayBuffer(), ctx);
}
