import * as XLSX from 'xlsx';
import type { Child } from '../types';

/**
 * Children Excel upload — UPSERT by personal_number.
 *
 * Rules (per spec):
 *   - Match rows by personal_number.
 *   - Existing PN → update; new PN → insert.
 *   - EMPTY cells are IGNORED — old value stays.
 *   - Rows already in DB that are NOT in the Excel are left alone (no delete).
 *
 * Template columns (header row, case-insensitive, whitespace normalised):
 *   personal_number   — required, key
 *   first_name
 *   last_name
 *   birth_date        — YYYY-MM-DD
 *   parent_name
 *   phone
 *   address
 *   note
 *   is_foreigner      — true / false / 1 / 0 / yes / no / კი / არა
 */

export interface ParsedChildRow {
  rowNumber: number;            // 1-indexed source row (header = 1, data starts at 2)
  personalNumber: string;
  firstName?: string;
  lastName?: string;
  birthDate?: string;
  parentName?: string;
  phone?: string;
  address?: string;
  note?: string;
  isForeigner?: boolean;
}

export interface ParseError { row: number; message: string; }
export interface ParseResult { rows: ParsedChildRow[]; errors: ParseError[]; }

const CHILDREN_HEADER = [
  'personal_number', 'first_name', 'last_name', 'birth_date',
  'parent_name', 'phone', 'address', 'note', 'is_foreigner',
];

const CHILDREN_EXAMPLE: (string | number)[] = [
  '01234567890', 'ანა', 'ბერიძე', '2018-03-12',
  'ნინო ბერიძე', '+995 555 12 34 56', 'ქუთაისი, ჭავჭავაძის გამზ. 12',
  '', 'false',
];

/** Generates and downloads an .xlsx template for the children upload. */
export function downloadChildrenTemplate() {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([CHILDREN_HEADER, CHILDREN_EXAMPLE]);
  // Reasonable default widths
  ws['!cols'] = [
    { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 12 },
    { wch: 22 }, { wch: 20 }, { wch: 30 }, { wch: 30 }, { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Children');
  XLSX.writeFile(wb, 'children-template.xlsx');
}

function normKey(k: string): string {
  return k.toLowerCase().trim().replace(/\s+/g, '_');
}

function cellStr(v: unknown): string {
  if (v === null || v === undefined) return '';
  // Excel dates may come as Date or serial; convert sensibly.
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
}

function parseBool(v: unknown): boolean | undefined {
  const s = cellStr(v).toLowerCase();
  if (!s) return undefined;
  if (['true', '1', 'yes', 'y', 'კი'].includes(s)) return true;
  if (['false', '0', 'no', 'n', 'არა'].includes(s)) return false;
  return undefined;
}

export async function parseChildrenExcel(file: File): Promise<ParseResult> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const sheetName = wb.SheetNames[0];
  const ws = sheetName ? wb.Sheets[sheetName] : null;
  if (!ws) return { rows: [], errors: [{ row: 0, message: 'Sheet not found' }] };

  const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
  const rows: ParsedChildRow[] = [];
  const errors: ParseError[] = [];

  json.forEach((raw, i) => {
    const rowNumber = i + 2; // +1 for 1-indexed, +1 for header
    const n: Record<string, unknown> = {};
    for (const k of Object.keys(raw)) n[normKey(k)] = raw[k];

    const pn = cellStr(n.personal_number);
    if (!pn) {
      // Skip silently if entire row is blank, else error
      const anyOther = CHILDREN_HEADER.slice(1).some(h => cellStr(n[h]) !== '');
      if (anyOther) errors.push({ row: rowNumber, message: 'personal_number ცარიელია' });
      return;
    }

    const row: ParsedChildRow = { rowNumber, personalNumber: pn };
    const first = cellStr(n.first_name); if (first) row.firstName = first;
    const last  = cellStr(n.last_name);  if (last)  row.lastName  = last;
    const bd    = cellStr(n.birth_date); if (bd)    row.birthDate = bd;
    const pa    = cellStr(n.parent_name);if (pa)    row.parentName = pa;
    const ph    = cellStr(n.phone);      if (ph)    row.phone     = ph;
    const ad    = cellStr(n.address);    if (ad)    row.address   = ad;
    const nt    = cellStr(n.note);       if (nt)    row.note      = nt;
    const fr    = parseBool(n.is_foreigner); if (fr !== undefined) row.isForeigner = fr;

    // PN validation depends on isForeigner. We don't yet know the *previous*
    // value, so for a new row we use the column. For an existing row, the
    // upserter will fall back to the stored value if the cell is empty.
    const isForeign = row.isForeigner ?? /[A-Za-z-]/.test(pn);
    const pnOk = isForeign ? /^[A-Za-z0-9-]{5,20}$/.test(pn) : /^\d{11}$/.test(pn);
    if (!pnOk) {
      errors.push({
        row: rowNumber,
        message: `personal_number: ${isForeign ? '5-20 სიმბოლო (ციფრები/ასოები/dash)' : '11 ციფრი'}`,
      });
      return;
    }
    if (row.birthDate) {
      const d = new Date(row.birthDate);
      if (isNaN(d.getTime())) {
        errors.push({ row: rowNumber, message: 'birth_date: არასწორი ფორმატი (YYYY-MM-DD)' });
        return;
      }
    }
    rows.push(row);
  });

  return { rows, errors };
}

export interface UpsertResult { merged: Child[]; added: number; updated: number; }

/**
 * Pure merge: produces the new children list applying UPSERT rules.
 * Empty Excel cells are ignored (stored value is kept).
 */
export function applyChildrenUpsert(existing: Child[], parsed: ParsedChildRow[]): UpsertResult {
  const byPn = new Map<string, Child>(existing.map(c => [c.personalNumber, c]));
  let added = 0, updated = 0;

  for (const p of parsed) {
    const cur = byPn.get(p.personalNumber);
    if (cur) {
      const next: Child = { ...cur };
      let changed = false;
      if (p.firstName  !== undefined) { next.firstName  = p.firstName;  changed = true; }
      if (p.lastName   !== undefined) { next.lastName   = p.lastName;   changed = true; }
      if (p.birthDate  !== undefined) { next.birthDate  = p.birthDate;  changed = true; }
      if (p.parentName !== undefined) { next.parentName = p.parentName; changed = true; }
      if (p.phone      !== undefined) { next.phone      = p.phone;      changed = true; }
      if (p.address    !== undefined) { next.address    = p.address;    changed = true; }
      if (p.note       !== undefined) { next.note       = p.note;       changed = true; }
      if (p.isForeigner!== undefined) { next.isForeigner= p.isForeigner;changed = true; }
      if (p.firstName !== undefined || p.lastName !== undefined) {
        const composed = `${next.firstName ?? ''} ${next.lastName ?? ''}`.trim();
        if (composed) next.fullName = composed;
      }
      if (changed) updated++;
      byPn.set(p.personalNumber, next);
    } else {
      const composed = `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim();
      byPn.set(p.personalNumber, {
        id: `c_xlsx_${Date.now()}_${added}`,
        personalNumber: p.personalNumber,
        fullName: composed,
        firstName: p.firstName,
        lastName: p.lastName,
        birthDate: p.birthDate,
        parentName: p.parentName,
        phone: p.phone,
        address: p.address,
        note: p.note,
        isForeigner: p.isForeigner ?? false,
        lastVisitDate: null,
        active: true,
        // computedStatus left undefined — will be computed by the future
        // report-driven trigger / refresh job.
      });
      added++;
    }
  }
  return { merged: [...byPn.values()], added, updated };
}
