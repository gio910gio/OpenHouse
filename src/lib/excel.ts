import * as XLSX from 'xlsx';
import type { Child, Employee, Role } from '../types';

/**
 * Children Excel upload — UPSERT by personal_number.
 *
 * Rules (per spec):
 *   - Match rows by personal_number.
 *   - Existing PN → update; new PN → insert.
 *   - EMPTY cells are IGNORED — old value stays.
 *   - Rows already in DB that are NOT in the Excel are left alone (no delete).
 *
 * Template columns are Georgian for users, while parser still accepts the
 * legacy English headers for already-downloaded files.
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

const CHILDREN_CANONICAL_HEADER = [
  'personal_number', 'first_name', 'last_name', 'birth_date',
  'parent_name', 'phone', 'address', 'note', 'is_foreigner',
];

const CHILDREN_TEMPLATE_HEADER = [
  'პირადი ნომერი', 'სახელი', 'გვარი', 'დაბადების თარიღი',
  'მშობელი', 'ტელეფონი', 'მისამართი', 'კომენტარი', 'უცხოელი',
];

const CHILDREN_HEADER_ALIASES: Record<string, string> = {
  pn: 'personal_number',
  პირადი_ნომერი: 'personal_number',
  პირადი: 'personal_number',
  სახელი: 'first_name',
  გვარი: 'last_name',
  დაბადების_თარიღი: 'birth_date',
  დაბადება: 'birth_date',
  მშობელი: 'parent_name',
  parent: 'parent_name',
  parent_full_name: 'parent_name',
  parent_name: 'parent_name',
  ტელეფონი: 'phone',
  მობილური: 'phone',
  phone_number: 'phone',
  მისამართი: 'address',
  address: 'address',
  კომენტარი: 'note',
  შენიშვნა: 'note',
  note: 'note',
  უცხოელი: 'is_foreigner',
  is_foreigner: 'is_foreigner',
  ელფოსტა: 'email',
  მეილი: 'email',
  როლი: 'role',
  iban: 'iban',
  პენსია: 'pension_enrolled',
  საპენსიო: 'pension_enrolled',
  საპენსიოში_ჩართულია: 'pension_enrolled',
  ფიქსირებული_ხელფასი: 'has_fixed_salary',
  ვიზიტზე_ანაზღაურება: 'has_per_visit',
  ბონუსი: 'has_bonus',
  დაქირავების_თარიღი: 'hire_date',
  მიღების_თარიღი: 'hire_date',
  წასვლის_თარიღი: 'leave_date',
  გათავისუფლების_თარიღი: 'leave_date',
  სტატუსი: 'account_status',
  ანგარიშის_სტატუსი: 'account_status',
};

const CHILDREN_EXAMPLE: (string | number)[] = [
  '01234567890', 'ანა', 'ბერიძე', '2018-03-12',
  'ნინო ბერიძე', '+995 555 12 34 56', 'ქუთაისი, ჭავჭავაძის გამზ. 12',
  '', 'false',
];

/** Generates and downloads an .xlsx template for the children upload. */
export function downloadChildrenTemplate() {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([CHILDREN_TEMPLATE_HEADER, CHILDREN_EXAMPLE]);
  // Reasonable default widths
  ws['!cols'] = [
    { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 12 },
    { wch: 22 }, { wch: 20 }, { wch: 30 }, { wch: 30 }, { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Children');
  XLSX.writeFile(wb, 'children-template.xlsx');
}

function normKey(k: string): string {
  const normalized = k.toLowerCase().trim().replace(/\s+/g, '_');
  return CHILDREN_HEADER_ALIASES[normalized] ?? normalized;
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
      const anyOther = CHILDREN_CANONICAL_HEADER.slice(1).some(h => cellStr(n[h]) !== '');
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
        computedStatus: 'suspended',
        active: false,
      });
      added++;
    }
  }
  return { merged: [...byPn.values()], added, updated };
}

// ----- Employees Excel upload (UPSERT) ----------------------------------------

export interface ParsedEmployeeRow {
  rowNumber: number;
  personalNumber: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  role?: Role;
  iban?: string;
  pensionEnrolled?: boolean;
  hasFixedSalary?: boolean;
  hasPerVisit?: boolean;
  hasBonus?: boolean;
  hireDate?: string;
  leaveDate?: string;
  accountStatus?: Employee['accountStatus'];
}

const EMPLOYEE_CANONICAL_HEADER = [
  'personal_number', 'first_name', 'last_name', 'email', 'phone', 'role',
  'iban', 'pension_enrolled', 'has_fixed_salary', 'has_per_visit', 'has_bonus',
  'hire_date', 'leave_date', 'account_status',
];

const EMPLOYEE_TEMPLATE_HEADER = [
  'პირადი ნომერი', 'სახელი', 'გვარი', 'ელფოსტა', 'ტელეფონი', 'როლი',
  'IBAN', 'საპენსიოში ჩართულია', 'ფიქსირებული ხელფასი', 'ვიზიტზე ანაზღაურება', 'ბონუსი',
  'დაქირავების თარიღი', 'წასვლის თარიღი', 'სტატუსი',
];

const EMPLOYEE_EXAMPLE: (string | number)[] = [
  '12345678901', 'გიორგი', 'კვაბზირიძე', 'gio@example.com', '+995 555 12 34 56',
  'სპეციალისტი', 'GE00TB0000000000000000', 'კი', 'არა', 'კი', 'არა',
  '2026-05-19', '', 'აქტიური',
];

const ROLES: Role[] = ['specialist', 'manager', 'director', 'administrator', 'admin'];
const ACCOUNT_STATUSES: NonNullable<Employee['accountStatus']>[] = ['active', 'notice_period', 'inactive'];
const ROLE_VALUE_ALIASES: Record<string, Role> = {
  სპეციალისტი: 'specialist',
  მენეჯერი: 'manager',
  დირექტორი: 'director',
  ადმინისტრატორი: 'administrator',
  ადმინი: 'admin',
};
const ACCOUNT_STATUS_VALUE_ALIASES: Record<string, NonNullable<Employee['accountStatus']>> = {
  აქტიური: 'active',
  წამოსვლის_პერიოდი: 'notice_period',
  გაფრთხილების_პერიოდი: 'notice_period',
  არააქტიური: 'inactive',
};

export function downloadEmployeesTemplate() {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([EMPLOYEE_TEMPLATE_HEADER, EMPLOYEE_EXAMPLE]);
  ws['!cols'] = [
    { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 24 }, { wch: 20 }, { wch: 14 },
    { wch: 28 }, { wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 12 },
    { wch: 12 }, { wch: 12 }, { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Employees');
  XLSX.writeFile(wb, 'employees-template.xlsx');
}

function parseRole(v: unknown): Role | undefined {
  const s = cellStr(v).toLowerCase();
  if (!s) return undefined;
  if (ROLE_VALUE_ALIASES[s]) return ROLE_VALUE_ALIASES[s];
  return (ROLES as string[]).includes(s) ? (s as Role) : undefined;
}

function parseAccountStatus(v: unknown): Employee['accountStatus'] | undefined {
  const s = cellStr(v).toLowerCase().replace(/\s+/g, '_');
  if (!s) return undefined;
  if (ACCOUNT_STATUS_VALUE_ALIASES[s]) return ACCOUNT_STATUS_VALUE_ALIASES[s];
  return (ACCOUNT_STATUSES as string[]).includes(s) ? (s as Employee['accountStatus']) : undefined;
}

function isValidDateString(v: string): boolean {
  const d = new Date(v);
  return !Number.isNaN(d.getTime());
}

export async function parseEmployeesExcel(file: File): Promise<{ rows: ParsedEmployeeRow[]; errors: ParseError[] }> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const sheetName = wb.SheetNames[0];
  const ws = sheetName ? wb.Sheets[sheetName] : null;
  if (!ws) return { rows: [], errors: [{ row: 0, message: 'Sheet not found' }] };

  const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
  const rows: ParsedEmployeeRow[] = [];
  const errors: ParseError[] = [];
  const seen = new Set<string>();

  json.forEach((raw, i) => {
    const rowNumber = i + 2;
    const n: Record<string, unknown> = {};
    for (const k of Object.keys(raw)) n[normKey(k)] = raw[k];

    const pn = cellStr(n.personal_number);
    if (!pn) {
      const anyOther = EMPLOYEE_CANONICAL_HEADER.slice(1).some(h => cellStr(n[h]) !== '');
      if (anyOther) errors.push({ row: rowNumber, message: 'personal_number ცარიელია' });
      return;
    }

    if (!/^\d{11}$/.test(pn)) {
      errors.push({ row: rowNumber, message: 'personal_number: 11 ციფრი' });
      return;
    }
    if (seen.has(pn)) {
      errors.push({ row: rowNumber, message: `დუბლირებული personal_number: ${pn}` });
      return;
    }
    seen.add(pn);

    const row: ParsedEmployeeRow = { rowNumber, personalNumber: pn };
    const first = cellStr(n.first_name); if (first) row.firstName = first;
    const last = cellStr(n.last_name); if (last) row.lastName = last;
    const email = cellStr(n.email); if (email) row.email = email;
    const phone = cellStr(n.phone); if (phone) row.phone = phone;
    const iban = cellStr(n.iban); if (iban) row.iban = iban;
    const hireDate = cellStr(n.hire_date); if (hireDate) row.hireDate = hireDate;
    const leaveDate = cellStr(n.leave_date); if (leaveDate) row.leaveDate = leaveDate;

    if (cellStr(n.role)) {
      const role = parseRole(n.role);
      if (!role) {
        errors.push({ row: rowNumber, message: `role: დასაშვებია ${ROLES.join(', ')}` });
        return;
      }
      row.role = role;
    }
    if (cellStr(n.account_status)) {
      const accountStatus = parseAccountStatus(n.account_status);
      if (!accountStatus) {
        errors.push({ row: rowNumber, message: `account_status: დასაშვებია ${ACCOUNT_STATUSES.join(', ')}` });
        return;
      }
      row.accountStatus = accountStatus;
    }

    const pension = parseBool(n.pension_enrolled); if (pension !== undefined) row.pensionEnrolled = pension;
    const fixed = parseBool(n.has_fixed_salary); if (fixed !== undefined) row.hasFixedSalary = fixed;
    const perVisit = parseBool(n.has_per_visit); if (perVisit !== undefined) row.hasPerVisit = perVisit;
    const bonus = parseBool(n.has_bonus); if (bonus !== undefined) row.hasBonus = bonus;

    if (cellStr(n.pension_enrolled) && pension === undefined) {
      errors.push({ row: rowNumber, message: 'pension_enrolled: true/false ან კი/არა' });
      return;
    }
    if (cellStr(n.has_fixed_salary) && fixed === undefined) {
      errors.push({ row: rowNumber, message: 'has_fixed_salary: true/false ან კი/არა' });
      return;
    }
    if (cellStr(n.has_per_visit) && perVisit === undefined) {
      errors.push({ row: rowNumber, message: 'has_per_visit: true/false ან კი/არა' });
      return;
    }
    if (cellStr(n.has_bonus) && bonus === undefined) {
      errors.push({ row: rowNumber, message: 'has_bonus: true/false ან კი/არა' });
      return;
    }
    if (row.hireDate && !isValidDateString(row.hireDate)) {
      errors.push({ row: rowNumber, message: 'hire_date: არასწორი ფორმატი (YYYY-MM-DD)' });
      return;
    }
    if (row.leaveDate && !isValidDateString(row.leaveDate)) {
      errors.push({ row: rowNumber, message: 'leave_date: არასწორი ფორმატი (YYYY-MM-DD)' });
      return;
    }

    rows.push(row);
  });

  return { rows, errors };
}
