import { supabase } from './supabase';
import type { Employee, Child, RefItem, Tariff, Role, FixedSalaryVersion, EmploymentPeriod, PlanLine, Report, ReportItem } from '../types';

export function splitFullName(fullName: string): { first: string; last: string } {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: '', last: '' };
  if (parts.length === 1) return { first: parts[0], last: '' };
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

// ---------- auth ----------

export type SessionProfile = {
  id: string;
  personalNumber: string;
  fullName: string;
  role: Role;
  accessOk: boolean;
  mustChangePassword: boolean;
};

/** Edge function-ის გამოძახება; შეცდომისას ისვრის სერვერის ქართულ ტექსტს. */
async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T & { error?: string }>(name, { body });
  if (error) {
    const response = (error as { context?: unknown }).context;
    const payload = response instanceof Response ? await response.json().catch(() => null) : null;
    throw new Error(payload?.error ?? 'სერვერთან დაკავშირება ვერ მოხერხდა');
  }
  if (!data) throw new Error('სერვერმა პასუხი არ დააბრუნა');
  if (data.error) throw new Error(data.error);
  return data;
}

export async function signIn(personalNumber: string, password: string): Promise<void> {
  const tokens = await callFunction<{ accessToken: string; refreshToken: string }>('login', { personalNumber, password });
  const { error } = await supabase.auth.setSession({
    access_token: tokens.accessToken,
    refresh_token: tokens.refreshToken,
  });
  if (error) throw new Error('შესვლა ვერ მოხერხდა');
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut({ scope: 'local' });
}

/** null — შესული არ არის ან სესია გაუქმდა. */
export async function getSessionProfile(): Promise<SessionProfile | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;
  const { data, error } = await supabase.rpc('session_profile');
  if (error) throw error;
  return (data as SessionProfile | null) ?? null;
}

/** პაროლის შეცვლა ძველ სესიას აუქმებს, ამიტომ მაშინვე ახლით შევდივართ. */
export async function changeOwnPassword(personalNumber: string, password: string, currentPassword?: string): Promise<void> {
  await callFunction('admin-users', { action: 'set_password', password, currentPassword });
  await signIn(personalNumber, password);
}

export async function issueTemporaryPassword(employeeId: string): Promise<string> {
  const data = await callFunction<{ temporaryPassword: string }>('admin-users', { action: 'issue_password', employeeId });
  return data.temporaryPassword;
}

/** პაროლის პირობები. იგივე მოწმდება სერვერზე: supabase/functions/_shared/http.ts */
export const passwordRules: { label: string; ok: (password: string) => boolean }[] = [
  { label: 'მინიმუმ 6 სიმბოლო', ok: p => p.length >= 6 && p.length <= 72 },
  { label: 'დიდი ინგლისური ასო (A–Z)', ok: p => /[A-Z]/.test(p) },
  { label: 'პატარა ინგლისური ასო (a–z)', ok: p => /[a-z]/.test(p) },
  { label: 'ციფრი (0–9)', ok: p => /[0-9]/.test(p) },
  { label: 'ნიშანი, მაგ. ! @ # $ % & * ?', ok: p => /[!-/:-@[-`{-~]/.test(p) },
  { label: 'მხოლოდ ინგლისური ასოები, ციფრები და ნიშნები (ქართული ასო და გამოტოვება არ შეიძლება)', ok: p => /^[!-~]+$/.test(p) },
];

export function passwordProblem(password: string): string | null {
  const failed = passwordRules.filter(rule => !rule.ok(password));
  return failed.length ? 'პაროლი პირობებს არ აკმაყოფილებს — იხილეთ სია' : null;
}

export type PersonLookupResult = {
  found: boolean;
  firstName: string;
  lastName: string;
};

export async function lookupPersonByPersonalNumber(personalNumber: string): Promise<PersonLookupResult> {
  const pn = personalNumber.trim();
  if (!/^\d{11}$/.test(pn)) throw new Error('პ/ნ უნდა იყოს 11 ციფრი');

  const data = await callFunction<PersonLookupResult>('civil-registry-person-lookup', { personalNumber: pn });

  return {
    found: !!data.found,
    firstName: data.firstName?.trim() ?? '',
    lastName: data.lastName?.trim() ?? '',
  };
}

function mapEmployee(r: Record<string, unknown>, pnById: Map<string, string>): Employee {
  const dbFirst = (r.first_name as string | null) ?? '';
  const dbLast = (r.last_name as string | null) ?? '';
  const dbFull = (r.full_name as string | null) ?? '';
  const computedAutoDisabled = shouldAutoDisable((r.leave_date as string | null) ?? null);
  let firstName = dbFirst;
  let lastName = dbLast;
  if (!firstName && !lastName && dbFull) {
    const split = splitFullName(dbFull);
    firstName = split.first;
    lastName = split.last;
  }
  const composed = (firstName || lastName) ? `${firstName} ${lastName}`.trim() : dbFull;
  return {
    id: r.id as string,
    personalNumber: r.personal_number as string,
    fullName: composed,
    firstName,
    lastName,
    email: (r.email as string | null) ?? undefined,
    phone: (r.phone as string | null) ?? undefined,
    language: ((r.language as string) === 'en' ? 'en' : 'ka'),
    status: ((r.status as Employee['status']) ?? (r.active ? 'active' : 'inactive')),
    lastLoginAt: (r.last_login_at as string | null) ?? null,
    failedLoginAttempts: Number(r.failed_login_attempts ?? 0),
    manualDisabled: !!r.manual_disabled,
    manualDisabledAt: (r.manual_disabled_at as string | null) ?? null,
    manualDisabledBy: (r.manual_disabled_by as string | null) ?? null,
    autoDisabled: !!r.auto_disabled || computedAutoDisabled,
    autoDisabledAt: ((r.auto_disabled_at as string | null) ?? (computedAutoDisabled ? new Date().toISOString() : null)),
    autoDisabledReason: ((r.auto_disabled_reason as string | null) ?? (computedAutoDisabled ? 'წასვლის შემდეგ წვდომის ვადა გავიდა' : null)),
    role: (r.role as Role) ?? 'specialist',
    managerPn: r.manager_id ? pnById.get(r.manager_id as string) : undefined,
    active: !!r.active,
    mustChangePassword: !!r.must_change_password,
    hireDate: (r.hire_date as string | null) ?? null,
    leaveDate: (r.leave_date as string | null) ?? null,
    accountStatus: ((r.account_status as Employee['accountStatus']) ?? 'active'),
    pensionEnrolled: !!r.pension_enrolled,
    iban: (r.iban as string | null) ?? null,
    pendingRole: ((r.pending_role as Role | null) ?? null),
    statusChangeEffective: (r.status_change_effective as string | null) ?? null,
    hasFixedSalary: !!r.has_fixed_salary,
    hasPerVisit: r.has_per_visit === undefined ? true : !!r.has_per_visit,
    hasBonus: !!r.has_bonus,
  };
}

async function mapEmployeeRow(r: Record<string, unknown>): Promise<Employee> {
  const pnById = new Map<string, string>();
  const managerId = r.manager_id as string | null;
  if (managerId) {
    const { data, error } = await supabase.from('employees').select('personal_number').eq('id', managerId).maybeSingle();
    if (error) throw error;
    if (data?.personal_number) pnById.set(managerId, data.personal_number as string);
  }
  return mapEmployee(r, pnById);
}

function mapChild(r: Record<string, unknown>): Child {
  const computedStatus = (r.computed_status as Child['computedStatus'] | null) ?? 'suspended';
  const lastVisitMonth = (r.last_visit_month as string | null) ?? null;
  return {
    id: r.id as string,
    personalNumber: r.personal_number as string,
    fullName: (r.full_name as string) ?? '',
    birthDate: (r.birth_date as string | null) ?? undefined,
    parentName: (r.parent_name as string | null) ?? undefined,
    phone: (r.phone as string | null) ?? undefined,
    email: (r.email as string | null) ?? undefined,
    address: (r.address as string | null) ?? undefined,
    note: (r.note as string | null) ?? undefined,
    lastVisitDate: lastVisitMonth,
    lastVisitMonth,
    isForeigner: !!r.is_foreigner,
    computedStatus,
    active: computedStatus === 'active',
  };
}

/**
 * ბოლო დღე, როცა წასული თანამშრომელი აპში შედის: წასვლის მომდევნო თვის ბოლო.
 * მაგ. 20.01.2027 → 28.02.2027. იგივე წესი ბაზაში: app.access_ok().
 */
export function lastAccessDate(leaveDate?: string | null): string | null {
  const match = /^(\d{4})-(\d{2})/.exec(leaveDate ?? '');
  if (!match) return null;
  return new Date(Date.UTC(+match[1], +match[2] + 1, 0)).toISOString().slice(0, 10);
}

function shouldAutoDisable(leaveDate?: string | null): boolean {
  const last = lastAccessDate(leaveDate);
  if (!last) return false;
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tbilisi' }) > last;
}

function mapRef(r: Record<string, unknown>): RefItem {
  return {
    id: r.id as string,
    code: r.code as string,
    name: (r.name as string) ?? '',
    state: (r.state as RefItem['state']) ?? 'active',
  };
}

function mapTariff(r: Record<string, unknown>): Tariff {
  return {
    id: r.id as string,
    personalNumber: r.personal_number as string,
    programCode: r.program_code as string,
    funderCode: r.funder_code as string,
    statusCode: r.status_code as string,
    visitTime: (r.visit_time as string | null) ?? null,
    price: Number(r.price ?? 0),
    active: !!r.active,
    validFrom: (r.valid_from as string | null) ?? undefined,
    validTo: (r.valid_to as string | null) ?? null,
  };
}

function mapPlanLine(r: Record<string, unknown>): PlanLine {
  return {
    id: r.id as string,
    year: Number(r.year),
    month: Number(r.month),
    childPn: r.child_pn as string,
    programCode: r.program_code as string,
    funderCode: r.funder_code as string,
    visitTime: r.visit_time as string,
    visits: Number(r.visits),
    note: (r.note as string | null) ?? '',
  };
}

export const DEFAULT_VISIT_TIMES: RefItem[] = [
  { id: 'visit-time-60', code: '1 სთ', name: '1 სთ', state: 'active' },
  { id: 'visit-time-45', code: '45 წთ', name: '45 წთ', state: 'active' },
  { id: 'visit-time-40', code: '40 წთ', name: '40 წთ', state: 'active' },
  { id: 'visit-time-30', code: '30 წთ', name: '30 წთ', state: 'active' },
];

function mapReportItem(r: Record<string, unknown>): ReportItem {
  return {
    id: r.id as string,
    reportId: r.report_id as string,
    childPn: r.child_pn as string,
    tariffId: (r.tariff_id as string | null) ?? null,
    programCode: r.program_code as string,
    funderCode: r.funder_code as string,
    statusCode: r.status_code as string,
    visitTime: (r.visit_time as string | null) ?? null,
    visits: Number(r.visits ?? 0),
    price: Number(r.price ?? 0),
    overridePrice: !!r.override_price,
    correctionMode: !!r.correction_mode,
  };
}

function mapReport(r: Record<string, unknown>, items: ReportItem[]): Report {
  return {
    id: r.id as string,
    year: Number(r.year),
    month: Number(r.month),
    employeePn: r.employee_pn as string,
    state: (r.state as Report['state']) ?? 'draft',
    items,
  };
}

export async function getEmployees(): Promise<Employee[]> {
  const { data, error } = await supabase.from('employees').select('*').is('deleted_at', null).order('created_at');
  if (error) throw error;
  const rows = data ?? [];
  void persistComputedAutoDisabled(rows);
  const pnById = new Map<string, string>(rows.map(r => [r.id as string, r.personal_number as string]));
  return rows.map(r => mapEmployee(r, pnById));
}

async function persistComputedAutoDisabled(rows: Record<string, unknown>[]) {
  const idsToDisable = rows
    .filter(r => !r.auto_disabled && shouldAutoDisable((r.leave_date as string | null) ?? null))
    .map(r => r.id as string)
    .filter(Boolean);
  if (idsToDisable.length > 0) {
    await supabase.from('employees').update({
      auto_disabled: true,
      auto_disabled_at: new Date().toISOString(),
      auto_disabled_reason: 'წასვლის შემდეგ წვდომის ვადა გავიდა',
    }).in('id', idsToDisable);
  }

  const idsToEnable = rows
    .filter(r => r.auto_disabled && !shouldAutoDisable((r.leave_date as string | null) ?? null))
    .map(r => r.id as string)
    .filter(Boolean);
  if (idsToEnable.length > 0) {
    await supabase.from('employees').update({
      auto_disabled: false,
      auto_disabled_at: null,
      auto_disabled_reason: null,
    }).in('id', idsToEnable);
  }
}

export async function getChildren(): Promise<Child[]> {
  const { data, error } = await supabase.from('children').select('*').order('created_at');
  if (error) throw error;
  return (data ?? []).map(mapChild);
}

/** სპეციალისტისთვის: ყველა ბავშვის მხოლოდ პ/ნ და სახელი, საკონტაქტო მონაცემების გარეშე. */
export async function getChildrenBrief(): Promise<Child[]> {
  const { data, error } = await supabase.rpc('children_brief');
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map(mapChild);
}

export type ColleagueVisit = { employeeName: string; childPn: string; programCode: string; visits: number };

export async function getColleagueVisits(year: number, month: number): Promise<ColleagueVisit[]> {
  const { data, error } = await supabase.rpc('colleague_visits', { p_year: year, p_month: month });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map(r => ({
    employeeName: r.employee_name as string,
    childPn: r.child_pn as string,
    programCode: r.program_code as string,
    visits: Number(r.visits ?? 0),
  }));
}

export async function getPrograms(): Promise<RefItem[]> {
  const { data, error } = await supabase.from('programs').select('*').order('created_at');
  if (error) throw error;
  return (data ?? []).map(mapRef);
}

export async function getFunders(): Promise<RefItem[]> {
  const { data, error } = await supabase.from('funders').select('*').order('created_at');
  if (error) throw error;
  return (data ?? []).map(mapRef);
}

export async function getStatuses(): Promise<RefItem[]> {
  const { data, error } = await supabase.from('statuses').select('*').order('created_at');
  if (error) throw error;
  return (data ?? []).map(mapRef);
}

export async function getVisitTimes(): Promise<RefItem[]> {
  const { data, error } = await supabase.from('visit_times').select('*').order('created_at');
  if (error) return DEFAULT_VISIT_TIMES;
  const rows = (data ?? []).map(mapRef);
  return rows.length > 0 ? rows : DEFAULT_VISIT_TIMES;
}

export async function getTariffs(): Promise<Tariff[]> {
  const { data, error } = await supabase.from('tariffs').select('*')
    .is('valid_to', null)
    .eq('active', true)
    .order('valid_from', { ascending: false });
  if (error) throw error;
  return (data ?? []).map(mapTariff);
}

export async function getTariffHistory(key: { personalNumber: string; programCode: string; funderCode: string; statusCode: string }): Promise<Tariff[]> {
  const { data, error } = await supabase.from('tariffs').select('*')
    .eq('personal_number', key.personalNumber)
    .eq('program_code', key.programCode)
    .eq('funder_code', key.funderCode)
    .eq('status_code', key.statusCode)
    .order('valid_from', { ascending: false });
  if (error) throw error;
  return (data ?? []).map(mapTariff);
}

// ---------- manager plan ----------

export type PlanInput = Omit<PlanLine, 'id' | 'year' | 'month'>;

const planRow = (p: PlanInput) => ({
  child_pn: p.childPn, program_code: p.programCode, funder_code: p.funderCode,
  visit_time: p.visitTime, visits: p.visits, note: p.note,
});

function planError(error: { code?: string; message: string }): Error {
  if (error.code === '23505') return new Error('ასეთი სტრიქონი უკვე არის: იგივე ბავშვი, პროგრამა, დამფინანსებელი და ხანგრძლივობა');
  if (error.code === '42501') return new Error('უფლება არ გაქვთ ან თვე დახურულია');
  if (error.code === '23503') return new Error('ბავშვი ან ცნობარის ჩანაწერი ბაზაში აღარ არის');
  return new Error(error.message);
}

export async function getPlanLines(year: number, month: number): Promise<PlanLine[]> {
  const pageSize = 1000; // Supabase ერთ პასუხში მეტს არ აბრუნებს
  const lines: PlanLine[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from('manager_plans').select('*')
      .eq('year', year).eq('month', month).order('id').range(from, from + pageSize - 1);
    if (error) throw planError(error);
    lines.push(...(data ?? []).map(mapPlanLine));
    if ((data ?? []).length < pageSize) return lines;
  }
}

export async function isMonthClosed(year: number, month: number): Promise<boolean> {
  const { data, error } = await supabase.from('month_closings').select('closed').eq('year', year).eq('month', month).maybeSingle();
  if (error) throw error;
  return !!data?.closed;
}

export async function savePlanLine(year: number, month: number, input: PlanInput, id?: string): Promise<void> {
  const { data, error } = id
    ? await supabase.from('manager_plans').update(planRow(input)).eq('id', id).select('id')
    : await supabase.from('manager_plans').insert({ year, month, ...planRow(input) }).select('id');
  if (error) throw planError(error);
  if (!data?.length) throw new Error('ვერ შეინახა: სტრიქონი აღარ არსებობს ან თვე დახურულია');
}

export async function deletePlanLine(id: string): Promise<void> {
  const { data, error } = await supabase.from('manager_plans').delete().eq('id', id).select('id');
  if (error) throw planError(error);
  if (!data?.length) throw new Error('ვერ წაიშალა: სტრიქონი აღარ არსებობს ან თვე დახურულია');
}

/** მთელი თვის გეგმას ანაცვლებს ერთ ტრანზაქციაში. */
export async function replaceMonthPlan(year: number, month: number, items: PlanInput[], fileName: string, sha256: string): Promise<number> {
  const { data, error } = await supabase.rpc('replace_month_plan', {
    p_year: year, p_month: month, p_items: items.map(planRow), p_file_name: fileName, p_file_sha256: sha256,
  });
  if (error) throw planError(error);
  return Number(data);
}

export async function getReports(): Promise<Report[]> {
  const [{ data: reportRows, error: reportsError }, { data: itemRows, error: itemsError }] = await Promise.all([
    supabase.from('reports').select('*').order('year', { ascending: false }).order('month', { ascending: false }),
    supabase.from('report_items').select('*').order('created_at'),
  ]);
  if (reportsError) throw reportsError;
  if (itemsError) throw itemsError;

  const itemsByReportId = new Map<string, ReportItem[]>();
  for (const row of itemRows ?? []) {
    const item = mapReportItem(row);
    const list = itemsByReportId.get(item.reportId) ?? [];
    list.push(item);
    itemsByReportId.set(item.reportId, list);
  }

  return (reportRows ?? []).map(row => mapReport(row, itemsByReportId.get(row.id as string) ?? []));
}

export async function saveReport(r: Report): Promise<Report> {
  const items = r.items
    .filter(item => item.childPn && item.programCode && item.funderCode && item.statusCode)
    .map(item => ({
      child_pn: item.childPn,
      tariff_id: item.tariffId || null,
      program_code: item.programCode,
      funder_code: item.funderCode,
      status_code: item.statusCode,
      visit_time: item.visitTime || null,
      visits: item.visits,
      price: item.price,
      override_price: item.overridePrice,
      correction_mode: item.correctionMode,
    }));

  // ერთ ტრანზაქციაში ინახება; ტარიფის ფასს ბაზა ადგენს
  const { data: reportId, error } = await supabase.rpc('save_report', {
    p_year: r.year, p_month: r.month, p_employee_pn: r.employeePn, p_state: r.state, p_items: items,
  });
  if (error) throw new Error(error.message);

  const [{ data: reportRow, error: reportError }, { data: itemRows, error: itemsError }] = await Promise.all([
    supabase.from('reports').select('*').eq('id', reportId as string).single(),
    supabase.from('report_items').select('*').eq('report_id', reportId as string).order('created_at'),
  ]);
  if (reportError) throw new Error(reportError.message);
  if (itemsError) throw new Error(itemsError.message);
  return mapReport(reportRow, (itemRows ?? []).map(mapReportItem));
}

export async function loadBasics(role: Role) {
  const [employees, children, programs, funders, statuses, visitTimes, tariffs] = await Promise.all([
    getEmployees(), role === 'specialist' ? getChildrenBrief() : getChildren(), getPrograms(), getFunders(), getStatuses(), getVisitTimes(), getTariffs(),
  ]);
  return { employees, children, programs, funders, statuses, visitTimes, tariffs };
}

// ---------- audit ----------

export interface AuditArgs {
  actorPn: string;
  action: string;
  entity: string;
  entityId: string;
  oldValue?: unknown;
  newValue?: unknown;
}

export interface AuditRow {
  id: string;
  actorPn: string;
  action: string;
  entity: string;
  entityId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export async function getAuditLogs(limit = 200): Promise<AuditRow[]> {
  const { data, error } = await supabase.from('audit_log').select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).map(r => ({
    id: r.id as string,
    actorPn: (r.actor_pn as string) ?? '',
    action: (r.action as string) ?? '',
    entity: (r.entity as string) ?? '',
    entityId: (r.entity_id as string) ?? '',
    details: (r.details as Record<string, unknown>) ?? {},
    createdAt: r.created_at as string,
  }));
}

export async function createAuditLog(a: AuditArgs) {
  const details: Record<string, unknown> = {};
  if (a.oldValue !== undefined) details.old = a.oldValue;
  if (a.newValue !== undefined) details.new = a.newValue;
  const { error } = await supabase.from('audit_log').insert({
    actor_pn: a.actorPn,
    action: a.action,
    entity: a.entity,
    entity_id: a.entityId,
    details,
  });
  if (error) throw error;
}

// ---------- role rules ----------

export function canManageReference(role: Role): boolean {
  return role === 'manager' || role === 'director' || role === 'admin';
}

/** ტარიფს დადასტურების ეტაპი ჯერ არ აქვს, ამიტომ ცვლის მხოლოდ დირექტორი და ადმინი. */
export function canManageTariffs(role: Role): boolean {
  return role === 'director' || role === 'admin';
}

export function canDelete(role: Role): boolean {
  return role === 'manager' || role === 'director' || role === 'admin';
}

export function canApprove(role: Role): boolean {
  return role === 'director' || role === 'admin';
}

export function initialRefState(role: Role): 'pending' | 'active' {
  return role === 'director' || role === 'admin' ? 'active' : 'pending';
}

// ---------- employees ----------

async function managerIdForPn(pn: string | undefined): Promise<string | null> {
  if (!pn) return null;
  const { data, error } = await supabase.from('employees').select('id').eq('personal_number', pn).maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

export async function isPnUnique(pn: string, excludeId?: string): Promise<boolean> {
  const q = supabase.from('employees').select('id').eq('personal_number', pn).is('deleted_at', null).limit(1);
  const { data, error } = await q;
  if (error) throw error;
  return !(data ?? []).some(r => r.id !== excludeId);
}

export async function isEmailUnique(email: string, excludeId?: string): Promise<boolean> {
  const { data, error } = await supabase.from('employees').select('id,email').is('deleted_at', null).ilike('email', email);
  if (error) throw error;
  return !(data ?? []).some(r => r.id !== excludeId);
}

export async function createEmployee(e: Employee, actorPn: string): Promise<Employee> {
  const manager_id = await managerIdForPn(e.managerPn);
  const fullName = `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim() || e.fullName;
  const { data, error } = await supabase.from('employees').insert({
    personal_number: e.personalNumber,
    full_name: fullName,
    first_name: e.firstName ?? '',
    last_name: e.lastName ?? '',
    email: e.email || null,
    phone: e.phone || null,
    language: e.language ?? 'ka',
    status: e.status ?? 'active',
    manual_disabled: false,
    auto_disabled: false,
    role: e.role,
    active: (e.status ?? 'active') === 'active',
    manager_id,
    hire_date: e.hireDate ?? null,
    leave_date: e.leaveDate ?? null,
    account_status: e.accountStatus ?? 'active',
    pension_enrolled: !!e.pensionEnrolled,
    iban: e.iban || null,
    has_fixed_salary: !!e.hasFixedSalary,
    has_per_visit: e.hasPerVisit !== false,
    has_bonus: !!e.hasBonus,
  }).select().maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('თანამშრომელი ვერ შეიქმნა');
  await createAuditLog({ actorPn, action: 'create', entity: 'employees', entityId: (data?.id as string) ?? e.personalNumber, newValue: e });
  return mapEmployeeRow(data);
}

export async function getEmployeeById(id: string): Promise<Employee | null> {
  const { data, error } = await supabase.from('employees').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? mapEmployeeRow(data) : null;
}

export async function updateEmployee(e: Employee, actorPn: string): Promise<Employee | null> {
  const { data: old, error: eOld } = await supabase.from('employees').select('*').eq('id', e.id).maybeSingle();
  if (eOld) throw eOld;
  if (!old) throw new Error('თანამშრომელი ვერ მოიძებნა');
  const manager_id = await managerIdForPn(e.managerPn);
  const fullName = `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim() || e.fullName;
  const status = e.status ?? 'active';
  const { data, error } = await supabase.from('employees').update({
    personal_number: e.personalNumber,
    full_name: fullName,
    first_name: e.firstName ?? '',
    last_name: e.lastName ?? '',
    email: e.email || null,
    phone: e.phone || null,
    language: e.language ?? 'ka',
    status,
    role: e.role,
    active: status === 'active',
    manager_id,
  }).eq('id', e.id).select().maybeSingle();
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'update', entity: 'employees', entityId: e.id, oldValue: old, newValue: e });
  return data ? mapEmployeeRow(data) : null;
}

export async function updateEmployeeAccess(id: string, manualDisabled: boolean, actorPn: string): Promise<Employee | null> {
  const { data: old, error: eOld } = await supabase.from('employees').select('*').eq('id', id).maybeSingle();
  if (eOld) throw eOld;
  const now = new Date().toISOString();
  const { data, error } = await supabase.from('employees').update({
    manual_disabled: manualDisabled,
    manual_disabled_at: manualDisabled ? now : null,
    manual_disabled_by: manualDisabled ? actorPn : null,
  }).eq('id', id).select().maybeSingle();
  if (error) throw error;
  await createAuditLog({
    actorPn,
    action: manualDisabled ? 'manual_disable_access' : 'manual_enable_access',
    entity: 'employees',
    entityId: id,
    oldValue: old,
    newValue: { manualDisabled },
  });
  return data ? mapEmployeeRow(data) : null;
}

const EMPLOYEE_REFERENCE_ERROR = 'წაშლა შეუძლებელია — არსებობს დაკავშირებული ჩანაწერები';

export async function checkEmployeeHasReferences(pn: string): Promise<boolean> {
  const checks: [string, string][] = [
    ['reports', 'employee_pn'],
    ['payroll_entries', 'employee_pn'],
    ['monthly_plans', 'employee_pn'],
  ];
  for (const [table, col] of checks) {
    const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true }).eq(col, pn);
    if (error) throw error;
    if ((count ?? 0) > 0) return true;
  }
  return false;
}

export async function softDeleteEmployee(id: string, reason: string, actorPn: string) {
  const deletionReason = reason.trim();
  if (!deletionReason) throw new Error('მიზეზი სავალდებულოა');

  const { data: old, error: eOld } = await supabase.from('employees').select('*').eq('id', id).maybeSingle();
  if (eOld) throw eOld;
  if (!old) throw new Error('თანამშრომელი ვერ მოიძებნა');

  const { data: actor, error: actorError } = await supabase.from('employees').select('id').eq('personal_number', actorPn).maybeSingle();
  if (actorError) throw actorError;
  if (!actor) throw new Error('მოქმედი მომხმარებელი ვერ მოიძებნა');

  const hasReferences = await checkEmployeeHasReferences(old.personal_number as string);
  if (hasReferences) throw new Error(EMPLOYEE_REFERENCE_ERROR);

  const newValue = {
    deleted_at: new Date().toISOString(),
    deleted_by: actor.id as string,
    deletion_reason: deletionReason,
    active: false,
    status: 'inactive',
  };
  const { error } = await supabase.from('employees').update(newValue).eq('id', id);
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'soft_delete_employee', entity: 'employees', entityId: id, oldValue: old, newValue });
}

export async function canDeleteEmployee(pn: string): Promise<{ ok: boolean; reason?: string }> {
  const hasReferences = await checkEmployeeHasReferences(pn);
  if (hasReferences) return { ok: false, reason: EMPLOYEE_REFERENCE_ERROR };
  return { ok: true };
}

export async function deleteEmployee(e: Employee, actorPn: string) {
  const guard = await canDeleteEmployee(e.personalNumber);
  if (!guard.ok) throw new Error(guard.reason ?? 'delete blocked');
  const { error } = await supabase.from('employees').delete().eq('id', e.id);
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'delete', entity: 'employees', entityId: e.id, oldValue: e });
}

// ---------- children ----------

export async function createChild(c: Child, actorPn: string): Promise<Child> {
  const { data, error } = await supabase.from('children').insert({
    personal_number: c.personalNumber,
    full_name: c.fullName,
    birth_date: c.birthDate || null,
    parent_name: c.parentName || null,
    phone: c.phone || null,
    email: c.email || null,
    address: c.address || null,
    note: c.note || null,
    is_foreigner: !!c.isForeigner,
    active: false,
    computed_status: 'suspended',
  }).select().maybeSingle();
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'create', entity: 'children', entityId: (data?.id as string) ?? c.personalNumber, newValue: c });
  if (!data) throw new Error('ბავშვი ვერ შეიქმნა');
  return mapChild(data);
}

export async function updateChild(c: Child, actorPn: string): Promise<Child | null> {
  const { data: old, error: eOld } = await supabase.from('children').select('*').eq('id', c.id).maybeSingle();
  if (eOld) throw eOld;
  const { data, error } = await supabase.from('children').update({
    personal_number: c.personalNumber,
    full_name: c.fullName,
    birth_date: c.birthDate || null,
    parent_name: c.parentName || null,
    phone: c.phone || null,
    email: c.email || null,
    address: c.address || null,
    note: c.note || null,
    is_foreigner: !!c.isForeigner,
  }).eq('id', c.id).select().maybeSingle();
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'update', entity: 'children', entityId: c.id, oldValue: old, newValue: c });
  return data ? mapChild(data) : null;
}

export async function canDeleteChild(pn: string): Promise<{ ok: boolean; reason?: string }> {
  const checks: [string, string][] = [
    ['manager_plans', 'child_pn'],
    ['plan_items', 'child_pn'],
    ['report_items', 'child_pn'],
    ['deviations', 'child_pn'],
  ];
  const blockers: string[] = [];
  for (const [table, col] of checks) {
    const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true }).eq(col, pn);
    if (error) throw error;
    if ((count ?? 0) > 0) blockers.push(table);
  }
  if (blockers.length > 0) return { ok: false, reason: `წაშლა შეუძლებელია — არსებობს დაკავშირებული ჩანაწერები: ${blockers.join(', ')}` };
  return { ok: true };
}

export async function deleteChild(c: Child, actorPn: string) {
  const guard = await canDeleteChild(c.personalNumber);
  if (!guard.ok) throw new Error(guard.reason ?? 'delete blocked');
  const { error } = await supabase.from('children').delete().eq('personal_number', c.personalNumber);
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'delete', entity: 'children', entityId: c.id, oldValue: c });
}

// ---------- reference (programs / funders / statuses) ----------

export type RefKind = 'programs' | 'funders' | 'statuses' | 'visit_times';

function refUsageChecks(kind: RefKind): [string, string][] {
  if (kind === 'visit_times') {
    return [
      ['manager_plans', 'visit_time'],
      ['tariffs', 'visit_time'],
      ['report_items', 'visit_time'],
    ];
  }
  const col = kind === 'programs' ? 'program_code' : kind === 'funders' ? 'funder_code' : 'status_code';
  return [
    ['tariffs', col],
    ['manager_plans', col],
    ['plan_items', col],
    ['report_items', col],
    ['deviations', col],
  ];
}

export async function createRef(kind: RefKind, r: RefItem, role: Role, actorPn: string): Promise<RefItem | null> {
  const state = r.state === 'inactive' ? 'inactive' : initialRefState(role);
  const { data, error } = await supabase.from(kind).insert({
    code: r.code, name: r.name, state,
  }).select().maybeSingle();
  if (error && kind === 'visit_times') {
    throw new Error('ვიზიტის დროის შესანახად ჯერ საჭიროა Supabase migration-ის გაშვება: visit_times ცხრილი არ არის ბაზაში.');
  }
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'create', entity: kind, entityId: (data?.id as string) ?? r.code, newValue: { ...r, state } });
  return data ? mapRef(data) : null;
}

export async function updateRef(kind: RefKind, r: RefItem, role: Role, actorPn: string): Promise<RefItem | null> {
  const { data: old, error: eOld } = await supabase.from(kind).select('*').eq('id', r.id).maybeSingle();
  if (eOld && kind === 'visit_times') {
    throw new Error('ვიზიტის დროის შესანახად ჯერ საჭიროა Supabase migration-ის გაშვება: visit_times ცხრილი არ არის ბაზაში.');
  }
  if (eOld) throw eOld;
  const state = role === 'manager' && r.state === 'active' ? 'pending' : r.state;
  const { data, error } = await supabase.from(kind).update({
    code: r.code, name: r.name, state,
  }).eq('id', r.id).select().maybeSingle();
  if (error && kind === 'visit_times') {
    throw new Error('ვიზიტის დროის შესანახად ჯერ საჭიროა Supabase migration-ის გაშვება: visit_times ცხრილი არ არის ბაზაში.');
  }
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'update', entity: kind, entityId: r.id, oldValue: old, newValue: { ...r, state } });
  return data ? mapRef(data) : null;
}

export async function approveRef(kind: RefKind, r: RefItem, actorPn: string): Promise<RefItem | null> {
  const { data, error } = await supabase.from(kind).update({ state: 'active' }).eq('id', r.id).select().maybeSingle();
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'approve', entity: kind, entityId: r.id, oldValue: r, newValue: { ...r, state: 'active' } });
  return data ? mapRef(data) : null;
}

export async function canDeleteRef(kind: RefKind, code: string): Promise<{ ok: boolean; reason?: string }> {
  for (const [table, col] of refUsageChecks(kind)) {
    const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true }).eq(col, code);
    if (error) throw error;
    if ((count ?? 0) > 0) return { ok: false, reason: `დაკავშირებული ჩანაწერები: ${table}` };
  }
  return { ok: true };
}

export async function deleteRef(kind: RefKind, r: RefItem, actorPn: string) {
  const guard = await canDeleteRef(kind, r.code);
  if (!guard.ok) throw new Error(guard.reason ?? 'delete blocked');
  const { error } = await supabase.from(kind).delete().eq('id', r.id);
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'delete', entity: kind, entityId: r.id, oldValue: r });
}

// ---------- tariffs ----------

function today() { return new Date().toISOString().slice(0, 10); }

export async function createTariff(t: Tariff, actorPn: string) {
  const validFrom = t.validFrom || today();
  // close any currently-open tariff for the same key
  const { data: open, error: oErr } = await supabase.from('tariffs').select('*')
    .eq('personal_number', t.personalNumber)
    .eq('program_code', t.programCode)
    .eq('funder_code', t.funderCode)
    .eq('status_code', t.statusCode)
    .is('valid_to', null);
  if (oErr) throw oErr;
  for (const row of open ?? []) {
    const { error } = await supabase.from('tariffs').update({ valid_to: validFrom }).eq('id', row.id);
    if (error) throw error;
  }
  const { data, error } = await supabase.from('tariffs').insert({
    personal_number: t.personalNumber,
    program_code: t.programCode,
    funder_code: t.funderCode,
    status_code: t.statusCode,
    visit_time: t.visitTime || null,
    price: t.price,
    active: t.active,
    valid_from: validFrom,
    valid_to: null,
  }).select().maybeSingle();
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'create', entity: 'tariffs', entityId: (data?.id as string) ?? '', newValue: { ...t, validFrom } });
}

export async function updateTariff(t: Tariff, actorPn: string) {
  const { data: old, error: eOld } = await supabase.from('tariffs').select('*').eq('id', t.id).maybeSingle();
  if (eOld) throw eOld;
  if (!old) throw new Error('ტარიფი ვერ მოიძებნა');

  const newValidFrom = t.validFrom || today();
  const priceChanged = Number(old.price) !== Number(t.price);

  if (!priceChanged) {
    const { error } = await supabase.from('tariffs').update({
      personal_number: t.personalNumber,
      program_code: t.programCode,
      funder_code: t.funderCode,
      status_code: t.statusCode,
      visit_time: t.visitTime || null,
      active: t.active,
      updated_at: new Date().toISOString(),
    }).eq('id', t.id);
    if (error) throw error;
    await createAuditLog({ actorPn, action: 'update', entity: 'tariffs', entityId: t.id, oldValue: old, newValue: t });
    return;
  }

  // close old row from newValidFrom
  const { error: cErr } = await supabase.from('tariffs').update({
    valid_to: newValidFrom,
    updated_at: new Date().toISOString(),
  }).eq('id', t.id);
  if (cErr) throw cErr;

  const { data: inserted, error: iErr } = await supabase.from('tariffs').insert({
    personal_number: t.personalNumber,
    program_code: t.programCode,
    funder_code: t.funderCode,
    status_code: t.statusCode,
    visit_time: t.visitTime || null,
    price: t.price,
    active: t.active,
    valid_from: newValidFrom,
    valid_to: null,
  }).select().maybeSingle();
  if (iErr) throw iErr;
  await createAuditLog({ actorPn, action: 'update', entity: 'tariffs', entityId: (inserted?.id as string) ?? t.id, oldValue: old, newValue: { ...t, validFrom: newValidFrom } });
}

export async function canDeleteTariff(t: Tariff): Promise<{ ok: boolean; reason?: string }> {
  const { count: rc, error: re } = await supabase.from('report_items').select('id', { count: 'exact', head: true })
    .eq('program_code', t.programCode)
    .eq('funder_code', t.funderCode)
    .eq('status_code', t.statusCode);
  if (re) throw re;
  if ((rc ?? 0) > 0) return { ok: false, reason: 'დაკავშირებული ჩანაწერები: report_items' };
  return { ok: true };
}

export async function deleteTariff(t: Tariff, actorPn: string) {
  const guard = await canDeleteTariff(t);
  if (!guard.ok) throw new Error(guard.reason ?? 'delete blocked');
  const { error } = await supabase.from('tariffs').delete().eq('id', t.id);
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'delete', entity: 'tariffs', entityId: t.id, oldValue: t });
}

// ---------- employees HR ----------

export async function updateEmployeeHr(id: string, patch: {
  hireDate?: string | null;
  leaveDate?: string | null;
  accountStatus?: 'active' | 'notice_period' | 'inactive';
  autoDisabled?: boolean;
  autoDisabledReason?: string | null;
  pensionEnrolled?: boolean;
  iban?: string | null;
  pendingRole?: Role | null;
  statusChangeEffective?: string | null;
  hasFixedSalary?: boolean;
  hasPerVisit?: boolean;
  hasBonus?: boolean;
}, actorPn: string): Promise<Employee | null> {
  const row: Record<string, unknown> = {};
  if ('hireDate' in patch) row.hire_date = patch.hireDate ?? null;
  if ('leaveDate' in patch) row.leave_date = patch.leaveDate ?? null;
  if ('accountStatus' in patch) row.account_status = patch.accountStatus;
  if ('autoDisabled' in patch) {
    row.auto_disabled = !!patch.autoDisabled;
    row.auto_disabled_at = patch.autoDisabled ? new Date().toISOString() : null;
    row.auto_disabled_reason = patch.autoDisabled ? (patch.autoDisabledReason ?? 'ავტომატური გამორთვა') : null;
  }
  if ('pensionEnrolled' in patch) row.pension_enrolled = !!patch.pensionEnrolled;
  if ('iban' in patch) row.iban = patch.iban ?? null;
  if ('pendingRole' in patch) row.pending_role = patch.pendingRole ?? null;
  if ('statusChangeEffective' in patch) row.status_change_effective = patch.statusChangeEffective ?? null;
  if ('hasFixedSalary' in patch) row.has_fixed_salary = !!patch.hasFixedSalary;
  if ('hasPerVisit' in patch) row.has_per_visit = !!patch.hasPerVisit;
  if ('hasBonus' in patch) row.has_bonus = !!patch.hasBonus;
  const { data, error } = await supabase.from('employees').update(row).eq('id', id).select().maybeSingle();
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'update_hr', entity: 'employees', entityId: id, newValue: row });
  return data ? mapEmployeeRow(data) : null;
}

function mapFsv(r: Record<string, unknown>): FixedSalaryVersion {
  return {
    id: r.id as string,
    employeeId: r.employee_id as string,
    amount: Number(r.amount ?? 0),
    validFrom: r.valid_from as string,
    validTo: (r.valid_to as string | null) ?? null,
    comment: (r.comment as string) ?? '',
    createdBy: (r.created_by as string | null) ?? null,
    createdAt: r.created_at as string,
  };
}

export async function getFixedSalaryHistory(employeeId: string): Promise<FixedSalaryVersion[]> {
  const { data, error } = await supabase.from('employee_fixed_salary_versions')
    .select('*').eq('employee_id', employeeId).order('valid_from', { ascending: false });
  if (error) throw error;
  return (data ?? []).map(mapFsv);
}

export async function addFixedSalaryVersion(args: {
  employeeId: string; amount: number; validFrom: string; comment: string;
}, actorPn: string): Promise<Employee | null> {
  const { data: current, error: eCur } = await supabase
    .from('employee_fixed_salary_versions')
    .select('*').eq('employee_id', args.employeeId).is('valid_to', null);
  if (eCur) throw eCur;
  const priorDay = new Date(args.validFrom);
  priorDay.setDate(priorDay.getDate() - 1);
  const priorDayIso = priorDay.toISOString().slice(0, 10);
  for (const row of current ?? []) {
    const { error: eUp } = await supabase.from('employee_fixed_salary_versions')
      .update({ valid_to: priorDayIso }).eq('id', row.id as string);
    if (eUp) throw eUp;
  }
  const { data: actor } = await supabase.from('employees').select('id').eq('personal_number', actorPn).maybeSingle();
  const { error } = await supabase.from('employee_fixed_salary_versions').insert({
    employee_id: args.employeeId,
    amount: args.amount,
    valid_from: args.validFrom,
    comment: args.comment,
    created_by: actor?.id ?? null,
  });
  if (error) throw error;
  const { data: employee, error: employeeError } = await supabase.from('employees')
    .update({ has_fixed_salary: true })
    .eq('id', args.employeeId)
    .select()
    .maybeSingle();
  if (employeeError) throw employeeError;
  await createAuditLog({ actorPn, action: 'add_fixed_salary', entity: 'employees', entityId: args.employeeId, newValue: args });
  return employee ? mapEmployeeRow(employee) : null;
}

function mapEp(r: Record<string, unknown>): EmploymentPeriod {
  return {
    id: r.id as string,
    employeeId: r.employee_id as string,
    hireDate: r.hire_date as string,
    leaveDate: (r.leave_date as string | null) ?? null,
    leaveReason: (r.leave_reason as string) ?? '',
    comment: (r.comment as string) ?? '',
    createdBy: (r.created_by as string | null) ?? null,
    createdAt: r.created_at as string,
  };
}

function previousDayIso(date: string): string {
  // Timezone-safe: parse the date as UTC midnight, do UTC math, return UTC date.
  // Avoids the Asia/Tbilisi UTC+4 drift that local-time arithmetic introduces.
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

async function actorIdForPn(actorPn: string): Promise<string | null> {
  if (!actorPn) return null;
  const { data, error } = await supabase.from('employees').select('id').eq('personal_number', actorPn).maybeSingle();
  if (error) throw error;
  return (data?.id as string | undefined) ?? null;
}

async function updateEmployeePeriodCache(employeeId: string, hireDate: string, leaveDate?: string | null) {
  const { error } = await supabase.from('employees').update({
    hire_date: hireDate,
    leave_date: leaveDate ?? null,
    account_status: leaveDate ? 'notice_period' : 'active',
  }).eq('id', employeeId);
  if (error) throw error;
}

export async function getEmploymentPeriods(employeeId: string): Promise<EmploymentPeriod[]> {
  const { data, error } = await supabase.from('employee_employment_periods')
    .select('*')
    .eq('employee_id', employeeId)
    .order('hire_date', { ascending: false });
  if (error) throw error;
  return (data ?? []).map(mapEp);
}

export async function addEmploymentPeriod(args: {
  employeeId: string;
  hireDate: string;
  leaveDate?: string | null;
  leaveReason?: string;
  comment: string;
}, actorPn: string): Promise<Employee | null> {
  const hireDate = args.hireDate?.trim();
  const comment = args.comment?.trim();
  if (!hireDate) throw new Error('მოსვლის თარიღი სავალდებულოა');

  const { data: openRows, error: openError } = await supabase
    .from('employee_employment_periods')
    .select('*')
    .eq('employee_id', args.employeeId)
    .is('leave_date', null)
    .order('hire_date', { ascending: false })
    .limit(1);
  if (openError) throw openError;

  const open = (openRows ?? [])[0] as Record<string, unknown> | undefined;
  if (open) {
    const openHireDate = open.hire_date as string;
    if (hireDate <= openHireDate) {
      throw new Error('ახალი პერიოდი ვერ იქნება ძველზე ადრე ან თანაბარი');
    }
    const { error: closeError } = await supabase.from('employee_employment_periods')
      .update({ leave_date: previousDayIso(hireDate) })
      .eq('id', open.id as string);
    if (closeError) throw closeError;
  }

  const actorId = await actorIdForPn(actorPn);
  const leaveDate = args.leaveDate || null;
  const { error } = await supabase.from('employee_employment_periods').insert({
    employee_id: args.employeeId,
    hire_date: hireDate,
    leave_date: leaveDate,
    leave_reason: args.leaveReason?.trim() ?? '',
    comment,
    created_by: actorId,
  });
  if (error) throw error;

  await updateEmployeePeriodCache(args.employeeId, hireDate, leaveDate);
  await createAuditLog({ actorPn, action: 'add_employment_period', entity: 'employees', entityId: args.employeeId, newValue: args });
  return getEmployeeById(args.employeeId);
}

export async function updateEmploymentPeriod(id: string, patch: {
  hireDate?: string;
  leaveDate?: string | null;
  leaveReason?: string;
  comment?: string;
}, actorPn: string): Promise<Employee | null> {
  const { data: old, error: oldError } = await supabase
    .from('employee_employment_periods')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (oldError) throw oldError;
  if (!old) throw new Error('დასაქმების პერიოდი ვერ მოიძებნა');

  const row: Record<string, unknown> = {};
  if ('hireDate' in patch) {
    const hireDate = patch.hireDate?.trim();
    if (!hireDate) throw new Error('მოსვლის თარიღი სავალდებულოა');
    row.hire_date = hireDate;
  }
  if ('leaveDate' in patch) row.leave_date = patch.leaveDate || null;
  if ('leaveReason' in patch) row.leave_reason = patch.leaveReason?.trim() ?? '';
  // Only overwrite comment when the caller explicitly passes a defined string.
  // `patch.comment === undefined` keeps the stored value — prevents accidental
  // wipes when the UI only sends a partial patch (e.g. only `{ leaveDate }`).
  if ('comment' in patch && patch.comment !== undefined) {
    row.comment = patch.comment.trim();
  }

  const { error } = await supabase.from('employee_employment_periods').update(row).eq('id', id);
  if (error) throw error;

  const employeeId = old.employee_id as string;
  const { data: latestRows, error: latestError } = await supabase
    .from('employee_employment_periods')
    .select('*')
    .eq('employee_id', employeeId)
    .order('hire_date', { ascending: false })
    .limit(1);
  if (latestError) throw latestError;

  const latest = (latestRows ?? [])[0] as Record<string, unknown> | undefined;
  if (latest?.id === id) {
    await updateEmployeePeriodCache(
      employeeId,
      latest.hire_date as string,
      (latest.leave_date as string | null) ?? null,
    );
  }

  await createAuditLog({
    actorPn,
    action: 'update_employment_period',
    entity: 'employees',
    entityId: employeeId,
    oldValue: old,
    newValue: patch,
  });
  return getEmployeeById(employeeId);
}
