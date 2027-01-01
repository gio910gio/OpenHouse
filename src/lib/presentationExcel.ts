import * as XLSX from 'xlsx';
import type { Child, PresentationItem } from '../types';
import { norm, text } from './excelText';

const HEAD = {
  pn: ['პ/ნ', 'პირადი ნომერი', 'ბავშვის პირადი ნომერი'],
  name: ['სახელი, გვარი', 'სახელი გვარი', 'ბავშვის სახელი, გვარი'],
  visits: ['ვიზიტების რაოდენობა', 'ვიზიტის რაოდენობა', 'რაოდენობა'],
} as const;

/** ფაილის სტრიქონები სიაში გადასატანად. შეცდომიანიც გადმოდის: ფანჯარაში წითლად ჩანს და იქვე სწორდება. */
export async function readPresentationExcel(file: File, children: Child[]): Promise<PresentationItem[]> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('საჭიროა .xlsx ფაილი');
  if (file.size > 10 * 1024 * 1024) throw new Error('ფაილი 10 MB-ზე დიდია');
  let rows: unknown[][];
  try {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', blankrows: false });
  } catch {
    throw new Error('ფაილი ვერ გაიხსნა. საჭიროა .xlsx ფორმატი');
  }
  const column = (row: unknown[], names: readonly string[]) => row.findIndex(c => names.some(n => norm(n) === norm(c)));
  const head = rows.slice(0, 20).findIndex(r => column(r, HEAD.pn) >= 0 && column(r, HEAD.visits) >= 0);
  if (head < 0) throw new Error('ფაილში ვერ მოიძებნა სვეტები „პ/ნ“ და „ვიზიტების რაოდენობა“');
  const [pnAt, nameAt, visitsAt] = [column(rows[head], HEAD.pn), column(rows[head], HEAD.name), column(rows[head], HEAD.visits)];

  const known = new Map(children.map(c => [c.personalNumber, c.fullName]));
  const items: PresentationItem[] = [];
  for (const r of rows.slice(head + 1)) {
    const raw = text(r[pnAt]);
    const name = nameAt < 0 ? '' : text(r[nameAt]);
    const visits = text(r[visitsAt]).replace(',', '.');
    if (!raw && !name) continue; // ცარიელი ან ჯამის სტრიქონი
    // Excel რიცხვად შენახულ პირად ნომერს წინა 0-ს აცლის
    const padded = /^\d{8,10}$/.test(raw) ? raw.padStart(11, '0') : raw;
    const childPn = known.has(raw) ? raw : known.has(padded) ? padded : raw;
    items.push({ childPn, name: known.get(childPn) ?? name, visits: visits === '' || !Number.isFinite(Number(visits)) ? null : Number(visits) });
  }
  if (!items.length) throw new Error('ფაილში ბავშვები არ არის');
  if (items.length > 5000) throw new Error('ფაილში 5000-ზე მეტი სტრიქონია');
  return items;
}

export function downloadPresentationTemplate() {
  const wb = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([['პ/ნ', 'სახელი, გვარი', 'ვიზიტების რაოდენობა']]);
  sheet['!cols'] = [18, 30, 24].map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(wb, sheet, 'წარდგენილი');
  XLSX.writeFile(wb, 'wardgenili-shabloni.xlsx');
}
