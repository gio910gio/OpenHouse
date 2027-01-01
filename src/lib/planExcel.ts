import * as XLSX from 'xlsx';
import type { Child, RefItem } from '../types';
import type { PlanInput } from './api';

/**
 * მენეჯერის გეგმის Excel. ვალიდაცია მკაცრია: ერთი შეცდომაც კი მთელ ფაილს უარყოფს,
 * შეცდომა ბრუნდება სტრიქონით, სვეტით და აღწერით.
 */
const COL = {
  pn: 'ბავშვის პირადი ნომერი',
  first: 'ბავშვის სახელი',
  last: 'ბავშვის გვარი',
  program: 'პროგრამა',
  funder: 'დამფინანსებელი',
  time: '1 ვიზიტის ხანგრძლივობა',
  visits: 'თვის ვიზიტების რაოდენობა',
  note: 'შენიშვნა',
} as const;
type ColKey = keyof typeof COL;
const KEYS = Object.keys(COL) as ColKey[];
const REQUIRED = KEYS.filter(k => k !== 'note');

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 5000;

export interface PlanExcelError { row: number; column: string; message: string }
export interface PlanExcelResult { items: PlanInput[]; errors: PlanExcelError[] }
export interface PlanDictionaries { children: Child[]; programs: RefItem[]; funders: RefItem[]; visitTimes: RefItem[] }

export const text = (v: unknown) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim();
export const norm = (v: unknown) => text(v).toLowerCase();

/** „45“, „45 წთ“, „45წთ“, „1 სთ“, „60 წთ“ → წუთები; სხვა შემთხვევაში null. */
function minutes(v: unknown): number | null {
  const m = norm(v).match(/^(\d+)\s*(წთ|წუთი|სთ|საათი)?\.?$/);
  if (!m) return null;
  return m[2]?.startsWith('ს') ? Number(m[1]) * 60 : Number(m[1]);
}

export const sameName = (a: string, b: string) => {
  const words = (s: string) => norm(s).split(' ').sort().join(' ');
  return words(a) === words(b);
};

export function findRef(list: RefItem[], value: unknown): RefItem | undefined {
  const v = norm(value);
  return list.find(x => norm(x.name) === v || norm(x.code) === v);
}

export function parsePlanSheet(data: ArrayBuffer, dict: PlanDictionaries): PlanExcelResult {
  const fail = (message: string, row = 0, column = '—'): PlanExcelResult => ({ items: [], errors: [{ row, column, message }] });

  let sheet: XLSX.WorkSheet | undefined;
  try {
    const wb = XLSX.read(data, { type: 'array' });
    sheet = wb.Sheets[wb.SheetNames[0]];
  } catch {
    return fail('ფაილი ვერ გაიხსნა. საჭიროა .xlsx ფორმატი');
  }
  if (!sheet) return fail('ფაილში ფურცელი არ არის');

  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', blankrows: true });
  const header = (rows[0] ?? []).map(text);
  const index = {} as Record<ColKey, number>;
  const errors: PlanExcelError[] = [];
  for (const key of KEYS) {
    index[key] = header.findIndex(h => norm(h) === norm(COL[key]));
    if (index[key] < 0 && key !== 'note') errors.push({ row: 1, column: COL[key], message: 'სვეტი არ არის' });
  }
  header.forEach((h, i) => {
    if (h && !KEYS.some(k => norm(COL[k]) === norm(h))) errors.push({ row: 1, column: h, message: 'ზედმეტი სვეტია, შაბლონში არ არის' });
    else if (h && header.findIndex(x => norm(x) === norm(h)) !== i) errors.push({ row: 1, column: h, message: 'სვეტი მეორდება' });
  });
  if (errors.length > 0) return { items: [], errors };

  const childByPn = new Map(dict.children.map(c => [c.personalNumber, c]));
  const seen = new Map<string, number>();
  const items: PlanInput[] = [];

  rows.slice(1).forEach((cells, i) => {
    const row = i + 2;
    const cell = (k: ColKey) => (index[k] < 0 ? '' : cells[index[k]]);
    if (KEYS.every(k => !text(cell(k)))) return;
    const before = errors.length;
    const bad = (k: ColKey, message: string) => errors.push({ row, column: COL[k], message });
    for (const k of REQUIRED) if (!text(cell(k))) bad(k, 'ცარიელია');
    const filled = (k: ColKey) => !!text(cell(k));

    // Excel რიცხვად შენახულ პირად ნომერს წინა 0-ს აცლის
    const rawPn = text(cell('pn'));
    const child = childByPn.get(rawPn) ?? (/^\d{8,10}$/.test(rawPn) ? childByPn.get(rawPn.padStart(11, '0')) : undefined);
    if (filled('pn') && !child) bad('pn', `ბავშვი ბაზაში არ არის: ${rawPn}`);
    if (child && filled('first') && filled('last') && !sameName(`${text(cell('first'))} ${text(cell('last'))}`, child.fullName)) {
      bad('first', `სახელი არ ემთხვევა: ამ პ/ნ-ზე ბაზაში წერია „${child.fullName}“`);
    }

    const ref = (k: 'program' | 'funder', list: RefItem[]) => {
      if (!filled(k)) return undefined;
      const found = findRef(list, cell(k));
      if (!found) bad(k, `ცნობარში არ არის: ${text(cell(k))}`);
      else if (found.state !== 'active') bad(k, `ცნობარში აქტიური არ არის: ${text(cell(k))}`);
      return found;
    };
    const program = ref('program', dict.programs);
    const funder = ref('funder', dict.funders);

    const wanted = minutes(cell('time'));
    const time = findRef(dict.visitTimes, cell('time'))
      ?? (wanted === null ? undefined : dict.visitTimes.find(x => minutes(x.code) === wanted));
    if (filled('time')) {
      if (!time) bad('time', `ცნობარში არ არის: ${text(cell('time'))}`);
      else if (time.state !== 'active') bad('time', `ცნობარში აქტიური არ არის: ${text(cell('time'))}`);
    }

    const visits = Number(text(cell('visits')).replace(',', '.'));
    if (filled('visits') && (!Number.isInteger(visits) || visits < 1 || visits > 999)) {
      bad('visits', 'უნდა იყოს მთელი რიცხვი 1-დან 999-მდე');
    }

    if (errors.length > before || !child || !program || !funder || !time) return;
    const key = [child.personalNumber, program.code, funder.code, time.code].join('|');
    const first = seen.get(key);
    if (first) { bad('pn', `მეორდება: იგივე ბავშვი, პროგრამა, დამფინანსებელი და ხანგრძლივობა უკვე არის მე-${first} სტრიქონში`); return; }
    seen.set(key, row);
    items.push({
      childPn: child.personalNumber, programCode: program.code, funderCode: funder.code,
      visitTime: time.code, visits, note: text(cell('note')),
    });
  });

  if (errors.length > 0) return { items: [], errors };
  if (items.length === 0) return fail('ფაილში სტრიქონები არ არის');
  if (items.length > MAX_ROWS) return fail(`ფაილში ${MAX_ROWS}-ზე მეტი სტრიქონია`);
  return { items, errors };
}

export async function parsePlanExcel(file: File, dict: PlanDictionaries): Promise<PlanExcelResult & { sha256: string }> {
  const fail = (message: string) => ({ items: [], errors: [{ row: 0, column: '—', message }], sha256: '' });
  if (!/\.xlsx$/i.test(file.name)) return fail('საჭიროა .xlsx ფაილი');
  if (file.size > MAX_BYTES) return fail('ფაილი 10 MB-ზე დიდია');
  const data = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', data);
  const sha256 = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  return { ...parsePlanSheet(data, dict), sha256 };
}

export function downloadPlanTemplate(dict: Omit<PlanDictionaries, 'children'>) {
  const active = (list: RefItem[]) => list.filter(x => x.state === 'active').map(x => x.name || x.code);
  const [programs, funders, times] = [active(dict.programs), active(dict.funders), active(dict.visitTimes)];
  const wb = XLSX.utils.book_new();
  const plan = XLSX.utils.aoa_to_sheet([KEYS.map(k => COL[k])]);
  plan['!cols'] = [22, 16, 18, 26, 26, 24, 26, 30].map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(wb, plan, 'გეგმა');

  const info: string[][] = [
    ['როგორ შევავსოთ'],
    ['შეავსეთ ფურცელი „გეგმა“. სვეტების სახელებს ნუ შეცვლით. სავალდებულოა ყველა სვეტი, შენიშვნის გარდა.'],
    ['ბავშვი უკვე უნდა იყოს ბაზაში; პირადი ნომერი, სახელი და გვარი ბარათს უნდა ემთხვეოდეს.'],
    ['ერთი შეცდომის შემთხვევაშიც ფაილი მთლიანად არ აიტვირთება. ატვირთვა ამ თვის ძველ გეგმას ანაცვლებს.'],
    [],
    [COL.program, COL.funder, COL.time],
  ];
  for (let i = 0; i < Math.max(programs.length, funders.length, times.length); i++) {
    info.push([programs[i] ?? '', funders[i] ?? '', times[i] ?? '']);
  }
  const help = XLSX.utils.aoa_to_sheet(info);
  help['!cols'] = [40, 40, 26].map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(wb, help, 'ინსტრუქცია');
  XLSX.writeFile(wb, 'gegma-shabloni.xlsx');
}
