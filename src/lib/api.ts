import { supabase } from './supabase';
import { cleanPhone, effectiveName, todayIso } from './common';
import type { AppNotification, BonusOrder, Deviation, Employee, Child, RefItem, Tariff, TariffRequest, Role, FixedSalaryVersion, EmploymentPeriod, PlanLine, Presentation, PresentationItem, Report, ReportItem, Payer, PayrollAddition, PayrollRow } from '../types';

// ---------- auth ----------

export type SessionProfile = {
  id: string;
  personalNumber: string;
  fullName: string;
  role: Role;
  accessOk: boolean;
  mustChangePassword: boolean;
};

/** ყველა სტრიქონი. Supabase ერთ პასუხში მაქსიმუმ 1000-ს აბრუნებს, დანარჩენს ჩუმად ჭრის. */
async function fetchAll(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<Record<string, unknown>[]> {
  const size = 1000;
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw error;
    const batch = (data ?? []) as Record<string, unknown>[];
    rows.push(...batch);
    if (batch.length < size) return rows;
  }
}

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
  const fullName = (r.full_name as string | null) ?? '';
  const { first: firstName, last: lastName } = effectiveName({
    firstName: (r.first_name as string | null) ?? '', lastName: (r.last_name as string | null) ?? '', fullName,
  });
  const leaveDate = (r.leave_date as string | null) ?? null;
  const accessEnded = hasAccessEnded(leaveDate);
  return {
    id: r.id as string,
    personalNumber: r.personal_number as string,
    fullName: `${firstName} ${lastName}`.trim() || fullName,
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
    autoDisabled: !!r.auto_disabled || accessEnded,
    autoDisabledAt: (r.auto_disabled_at as string | null) ?? null,
    autoDisabledReason: ((r.auto_disabled_reason as string | null) ?? (accessEnded ? 'წასვლის შემდეგ წვდომის ვადა გავიდა' : null)),
    role: (r.role as Role) ?? 'specialist',
    managerPn: r.manager_id ? pnById.get(r.manager_id as string) : undefined,
    active: !!r.active,
    mustChangePassword: !!r.must_change_password,
    hireDate: (r.hire_date as string | null) ?? null,
    leaveDate,
    accountStatus: accessEnded ? 'inactive' : ((r.account_status as Employee['accountStatus']) ?? 'active'),
    pensionEnrolled: !!r.pension_enrolled,
    iban: (r.iban as string | null) ?? null,
    pendingRole: ((r.pending_role as Role | null) ?? null),
    statusChangeEffective: (r.status_change_effective as string | null) ?? null,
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
  const lastVisitMonth = (r.last_visit_month as string | null) ?? null;
  const computedStatus = childStatus(lastVisitMonth);
  return {
    id: r.id as string,
    personalNumber: r.personal_number as string,
    fullName: (r.full_name as string) ?? '',
    birthDate: (r.birth_date as string | null) ?? undefined,
    parentName: (r.parent_name as string | null) ?? undefined,
    motherPn: (r.mother_pn as string | null) ?? undefined,
    motherName: (r.mother_name as string | null) ?? undefined,
    fatherPn: (r.father_pn as string | null) ?? undefined,
    fatherName: (r.father_name as string | null) ?? undefined,
    phone: (r.phone as string | null) ?? undefined,
    email: (r.email as string | null) ?? undefined,
    address: (r.address as string | null) ?? undefined,
    note: (r.note as string | null) ?? undefined,
    lastVisitMonth,
    isForeigner: !!r.is_foreigner,
    computedStatus,
    active: computedStatus === 'active',
  };
}

/**
 * ბავშვის სტატუსი ბოლო ვიზიტის თვიდან: 2 თვემდე აქტიური, 3 — პასიური, მეტი ან არასდროს — შეჩერებული.
 * ბაზაში შენახული სტატუსი მხოლოდ რეპორტის დახურვისას ახლდება, ამიტომ აქ დღევანდელი დღით ითვლება.
 * იგივე წესი ბაზაში: compute_child_status_from().
 */
function childStatus(lastVisitMonth: string | null): NonNullable<Child['computedStatus']> {
  if (!lastVisitMonth) return 'suspended';
  const months = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7));
  const diff = months(todayIso()) - months(lastVisitMonth);
  return diff <= 2 ? 'active' : diff === 3 ? 'passive' : 'suspended';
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

function hasAccessEnded(leaveDate?: string | null): boolean {
  const last = lastAccessDate(leaveDate);
  return !!last && todayIso() > last;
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
    funderCode: r.funder_code as string,
    visitTime: r.visit_time as string,
    visits: Number(r.visits),
  };
}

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
    payer: (r.payer as Payer | undefined) ?? 'open_house',
    excessReason: (r.excess_reason as string | undefined) ?? '',
    names: (r.names as ReportItem['names'] | undefined) ?? {},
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

async function getEmployees(): Promise<Employee[]> {
  const rows = await fetchAll((a, b) => supabase.from('employees').select('*').is('deleted_at', null).order('created_at').order('id').range(a, b));
  const pnById = new Map<string, string>(rows.map(r => [r.id as string, r.personal_number as string]));
  return rows.map(r => mapEmployee(r, pnById));
}

async function getChildren(): Promise<Child[]> {
  return (await fetchAll((a, b) => supabase.from('children').select('*').order('created_at').order('id').range(a, b))).map(mapChild);
}

/** სპეციალისტისთვის: ყველა ბავშვის მხოლოდ პ/ნ და სახელი, საკონტაქტო მონაცემების გარეშე. */
async function getChildrenBrief(): Promise<Child[]> {
  return (await fetchAll((a, b) => supabase.rpc('children_brief').order('id').range(a, b))).map(mapChild);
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

export type SentVisits = { childPn: string; funderCode: string; visitTime: string | null; visits: number };

/** ბავშვებზე სხვა სპეციალისტების უკვე გაგზავნილი ვიზიტები, სახელების გარეშე. */
export async function getSentVisits(year: number, month: number, exceptPn: string): Promise<SentVisits[]> {
  const { data, error } = await supabase.rpc('sent_visits', { p_year: year, p_month: month, p_employee_pn: exceptPn });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map(r => ({
    childPn: r.child_pn as string, funderCode: r.funder_code as string, visitTime: (r.visit_time as string | null) ?? null, visits: Number(r.visits),
  }));
}

export type RefKind = 'programs' | 'funders' | 'statuses' | 'visit_times' | 'rejection_reasons';

export async function getRefs(kind: RefKind): Promise<RefItem[]> {
  const { data, error } = await supabase.from(kind).select('*').order('created_at');
  if (error) throw error;
  return (data ?? []).map(mapRef);
}

/** ტარიფების ყველა ვერსია. მოქმედი — სადაც validTo ცარიელია; კონკრეტული თვისთვის — tariffsForMonth(). */
export async function getTariffs(): Promise<Tariff[]> {
  return (await fetchAll((a, b) => supabase.from('tariffs').select('*').eq('active', true)
    .order('valid_from', { ascending: false }).order('created_at', { ascending: false }).order('id').range(a, b))).map(mapTariff);
}

// ---------- presentations (წარდგენილი) ----------

/** თვის მოქმედი წარდგენილი სტრიქონები; წერს მხოლოდ ბაზა, სიის გადაგზავნისას. */
export async function getPlanLines(year: number, month: number): Promise<PlanLine[]> {
  const rows = await fetchAll((a, b) => supabase.from('manager_plans').select('*')
    .eq('year', year).eq('month', month).order('id').range(a, b));
  return rows.map(mapPlanLine);
}

/** დახურული თვეები: „წელი-თვე“. */
export async function getClosedMonths(): Promise<Set<string>> {
  const { data, error } = await supabase.from('month_closings').select('year, month').eq('closed', true);
  if (error) throw error;
  return new Set((data ?? []).map(c => `${c.year}-${c.month}`));
}

export async function isMonthClosed(year: number, month: number): Promise<boolean> {
  const { data, error } = await supabase.from('month_closings').select('closed').eq('year', year).eq('month', month).maybeSingle();
  if (error) throw error;
  return !!data?.closed;
}

const LIST_COLUMNS = 'id, year, month, funder_code, visit_time, state, replaces_id, children_count, visits_sum, file_name, version, decision_note, created_by, updated_at, submitted_by, submitted_at';

function mapPresentation(r: Record<string, unknown>): Presentation {
  return {
    id: r.id as string, year: Number(r.year), month: Number(r.month),
    funderCode: (r.funder_code as string | null) ?? '', visitTime: (r.visit_time as string | null) ?? '',
    state: r.state as Presentation['state'], replacesId: (r.replaces_id as string | null) ?? null,
    childrenCount: Number(r.children_count), visitsSum: Number(r.visits_sum), fileName: (r.file_name as string | null) ?? null,
    version: Number(r.version), decisionNote: (r.decision_note as string | null) ?? '',
    createdBy: r.created_by as string, updatedAt: r.updated_at as string,
    submittedBy: (r.submitted_by as string | null) ?? null, submittedAt: (r.submitted_at as string | null) ?? null,
  };
}

/** ერთი წლის ყველა სია, ბავშვების გარეშე. */
export async function getPresentations(year: number): Promise<Presentation[]> {
  const rows = await fetchAll((a, b) => supabase.from('presentations').select(LIST_COLUMNS).eq('year', year)
    .order('month', { ascending: false }).order('updated_at', { ascending: false }).order('id').range(a, b));
  return rows.map(mapPresentation);
}

export async function getPresentation(id: string): Promise<{ head: Presentation; items: PresentationItem[] }> {
  const { data, error } = await supabase.from('presentations').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('სია ვერ მოიძებნა');
  return { head: mapPresentation(data), items: data.items as PresentationItem[] };
}

export type PresentationDraft = Pick<Presentation, 'year' | 'month' | 'funderCode' | 'visitTime' | 'fileName'> & { items: PresentationItem[] };

/**
 * id-ს აპი ანიჭებს და session ამ ფანჯარას აღნიშნავს: პასუხი თუ დაიკარგა (ინტერნეტი, შუქი),
 * იგივე ფანჯრის განმეორებითი შენახვა დუბლს არ ქმნის. აბრუნებს ახალ ვერსიას.
 */
export async function savePresentation(d: PresentationDraft, at: { id: string; version: number; session: string }): Promise<number> {
  const { data, error } = await supabase.rpc('save_presentation', {
    p_id: at.id, p_version: at.version, p_session: at.session, p_year: d.year, p_month: d.month,
    p_funder_code: d.funderCode, p_visit_time: d.visitTime, p_items: d.items, p_file_name: d.fileName,
  });
  if (error) throw error;
  return data as number;
}

/** 'submitted' — ძალაშია; 'pending' — დირექტორის თანხმობას ელოდება. */
export async function submitPresentation(id: string, version: number): Promise<'submitted' | 'pending'> {
  const { data, error } = await supabase.rpc('submit_presentation', { p_id: id, p_version: version });
  if (error) throw error;
  return data as 'submitted' | 'pending';
}

export async function correctPresentation(id: string): Promise<string> {
  const { data, error } = await supabase.rpc('correct_presentation', { p_id: id });
  if (error) throw error;
  return data as string;
}

export async function decidePresentation(id: string, version: number, approve: boolean, note: string): Promise<void> {
  const { error } = await supabase.rpc('decide_presentation', { p_id: id, p_version: version, p_approve: approve, p_note: note });
  if (error) throw error;
}

export async function cancelPresentation(id: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_presentation', { p_id: id });
  if (error) throw error;
}

export interface MonthStatus {
  closed: boolean; closedAt: string | null; closedBy: string | null; kind: 'manual' | 'auto' | null; comment: string | null;
  pending: number; inCorrection: number; tariffsPending: number; tariffsRejected: number; reports: number; missing: string[]; presentations: number; openPresentations: number;
  /** დირექტორმა ითხოვა დახურული თვის გახსნა */
  reopenBy?: string | null; reopenAt?: string | null; reopenReason?: string | null;
}

export async function getMonthStatus(year: number, month: number): Promise<MonthStatus> {
  const { data, error } = await supabase.rpc('month_status', { p_year: year, p_month: month });
  if (error) throw error;
  return data as MonthStatus;
}

export async function closeMonth(year: number, month: number, comment: string): Promise<void> {
  const { error } = await supabase.rpc('close_month', { p_year: year, p_month: month, p_comment: comment });
  if (error) throw error;
}

export async function reopenMonth(year: number, month: number): Promise<void> {
  const { error } = await supabase.rpc('reopen_month', { p_year: year, p_month: month });
  if (error) throw error;
}

export async function requestReopen(year: number, month: number, reason: string): Promise<void> {
  const { error } = await supabase.rpc('request_reopen', { p_year: year, p_month: month, p_reason: reason });
  if (error) throw error;
}

export async function rejectReopen(year: number, month: number, comment: string): Promise<void> {
  const { error } = await supabase.rpc('reject_reopen', { p_year: year, p_month: month, p_comment: comment });
  if (error) throw error;
}

export async function getReports(): Promise<Report[]> {
  const [reportRows, itemRows] = await Promise.all([
    fetchAll((a, b) => supabase.from('reports').select('*').order('year', { ascending: false }).order('month', { ascending: false }).order('id').range(a, b)),
    fetchAll((a, b) => supabase.from('report_items').select('*').order('created_at').order('id').range(a, b)),
  ]);

  const itemsByReportId = new Map<string, ReportItem[]>();
  for (const row of itemRows) {
    const item = mapReportItem(row);
    const list = itemsByReportId.get(item.reportId) ?? [];
    list.push(item);
    itemsByReportId.set(item.reportId, list);
  }

  return reportRows.map(row => mapReport(row, itemsByReportId.get(row.id as string) ?? []));
}

/** ორგანიზაციის შეცვლა ჟურნალში. აბრუნებს შეცვლილი ჩანაწერების რაოდენობას. */
export async function setReportPayer(itemIds: string[], payer: Payer): Promise<number> {
  const { data, error } = await supabase.rpc('set_report_payer', { p_ids: itemIds, p_payer: payer });
  if (error) throw error;
  return Number(data);
}

/** correcting: დაბრუნებული რეპორტის გასწორება — ერთადერთი შეცდომითი სტრიქონი შეიძლება წაიშალოს. */
export async function saveReport(r: Report, correcting = false): Promise<Report> {
  // სრულად ცარიელი სტრიქონი გამოტოვდება; ნახევრად შევსებული ჩუმად არ იკარგება
  const filled = r.items.filter(item => item.childPn || item.programCode || item.visits);
  const bad = filled.findIndex(item => !item.childPn || !item.programCode || !item.funderCode || !item.statusCode
    || !Number.isInteger(item.visits) || item.visits < 0 || (r.state === 'submitted' && item.visits < 1));
  if (bad >= 0) throw new Error(`სტრიქონი ${bad + 1}: აირჩიეთ ბავშვი, ტარიფი და ჩაწერეთ ვიზიტების მთელი რიცხვი`);
  if (r.state === 'submitted' && filled.length === 0 && !correcting) throw new Error('ცარიელი რეპორტი ვერ გაიგზავნება');
  const items = filled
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
      excess_reason: item.excessReason,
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

// ---------- deviations ----------

function mapDeviation(r: Record<string, unknown>): Deviation {
  return {
    id: r.id as string, year: Number(r.year), month: Number(r.month),
    employeePn: r.employee_pn as string, childPn: r.child_pn as string,
    programCode: r.program_code as string, funderCode: r.funder_code as string, statusCode: r.status_code as string,
    visitTime: (r.visit_time as string | null) ?? null, kind: r.kind as Deviation['kind'],
    planVisits: Number(r.plan_visits), reportVisits: Number(r.report_visits), ownVisits: Number(r.own_visits),
    tariffPrice: Number(r.tariff_price), reportPrice: Number(r.report_price),
    state: r.state as Deviation['state'], resolutionNote: (r.resolution_note as string | null) ?? '',
    reasonCode: (r.reason_code as string | null) ?? null,
    decidedBy: (r.decided_by as string | null) ?? null, decidedAt: (r.decided_at as string | null) ?? null,
  };
}

/** ბაზა თვის აცდენებს თავიდან ითვლის; მიღებული გადაწყვეტილება რჩება. მხოლოდ მენეჯერი, დირექტორი, ადმინი. */
export async function refreshDeviations(year: number, month: number): Promise<void> {
  const { error } = await supabase.rpc('refresh_deviations', { p_year: year, p_month: month });
  if (error) throw error;
}

export async function getDeviations(filter: { year: number; month: number } | { state: Deviation['state'] }): Promise<Deviation[]> {
  const rows = await fetchAll((a, b) => {
    const select = supabase.from('deviations').select('*');
    const query = 'state' in filter ? select.eq('state', filter.state) : select.eq('year', filter.year).eq('month', filter.month);
    return query.order('year', { ascending: false }).order('month', { ascending: false }).order('child_pn').order('id').range(a, b);
  });
  return rows.map(mapDeviation);
}

export async function resolveDeviation(d: Deviation, approve: boolean, reasonCode: string, comment: string): Promise<void> {
  const { error } = await supabase.rpc('resolve_deviation', {
    p_id: d.id, p_approve: approve, p_reason_code: approve ? null : reasonCode, p_comment: comment,
    p_seen_plan: d.planVisits, p_seen_report: d.reportVisits,
  });
  if (error) throw error;
}

// ---------- notifications ----------

/** ბოლო 30 შეტყობინება; ბაზა მხოლოდ საკუთარს აბრუნებს. */
export async function getNotifications(): Promise<AppNotification[]> {
  const { data, error } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(30);
  if (error) throw error;
  return (data ?? []).map(r => ({ id: r.id, title: r.title, body: r.body, read: !!r.read, createdAt: r.created_at }));
}

export async function markNotificationsRead(ids: string[]): Promise<void> {
  const { error } = await supabase.from('notifications').update({ read: true }).in('id', ids);
  if (error) throw error;
}

export async function getPeople(role: Role) {
  const [employees, children] = await Promise.all([getEmployees(), role === 'specialist' ? getChildrenBrief() : getChildren()]);
  return { employees, children };
}

export async function loadBasics(role: Role) {
  const [people, programs, funders, statuses, visitTimes, rejectionReasons, tariffs] = await Promise.all([
    getPeople(role), getRefs('programs'), getRefs('funders'), getRefs('statuses'), getRefs('visit_times'), getRefs('rejection_reasons'), getTariffs(),
  ]);
  return { ...people, programs, funders, statuses, visitTimes, rejectionReasons, tariffs };
}

// ---------- audit ----------

interface AuditArgs {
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

export async function getAuditLogs(limit = 200, entity?: string): Promise<AuditRow[]> {
  const all = supabase.from('audit_log').select('*');
  const { data, error } = await (entity ? all.eq('entity', entity) : all)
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

async function createAuditLog(a: AuditArgs) {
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

function initialRefState(role: Role): 'pending' | 'active' {
  return role === 'director' || role === 'admin' ? 'active' : 'pending';
}

// ---------- employees ----------

async function managerIdForPn(pn: string | undefined): Promise<string | null> {
  if (!pn) return null;
  const { data, error } = await supabase.from('employees').select('id').eq('personal_number', pn).maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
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
    phone: cleanPhone(e.phone) ?? null,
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
    phone: cleanPhone(e.phone) ?? null,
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

// ---------- children ----------

const TABLE_LABEL: Record<string, string> = {
  manager_plans: 'წარდგენილში', presentations: 'წარდგენილში', plan_items: 'ძველ გეგმაში', report_items: 'რეპორტში', deviations: 'აცდენებში', tariffs: 'ტარიფში', tariff_requests: 'ახალი ტარიფის მოთხოვნაში',
};

/** დედა-მამის სვეტები მხოლოდ მაშინ იგზავნება, როცა შეცვლილია. */
function childRow(c: Child, old?: Record<string, unknown>) {
  const row: Record<string, unknown> = {
    personal_number: c.personalNumber, full_name: c.fullName, birth_date: c.birthDate || null,
    parent_name: c.parentName || null, phone: cleanPhone(c.phone) ?? null, email: c.email || null,
    address: c.address || null, note: c.note || null, is_foreigner: !!c.isForeigner,
  };
  const parents = { mother_pn: c.motherPn, mother_name: c.motherName, father_pn: c.fatherPn, father_name: c.fatherName };
  for (const [column, value] of Object.entries(parents)) {
    const next = value?.trim() || null;
    if (next !== (old?.[column] ?? null)) row[column] = next;
  }
  return row;
}

export async function createChild(c: Child, actorPn: string): Promise<Child> {
  const { data, error } = await supabase.from('children').insert({
    ...childRow(c),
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
    ...childRow(c, old ?? undefined),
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
  for (const [table, col] of checks) {
    const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true }).eq(col, pn);
    if (error) throw error;
    if ((count ?? 0) > 0) return { ok: false, reason: `წაშლა შეუძლებელია — ბავშვი წერია: ${TABLE_LABEL[table]}` };
  }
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

function refUsageChecks(kind: RefKind): [string, string][] {
  if (kind === 'visit_times') {
    return [
      ['presentations', 'visit_time'],
      ['tariffs', 'visit_time'],
      ['tariff_requests', 'visit_time'],
      ['report_items', 'visit_time'],
    ];
  }
  if (kind === 'rejection_reasons') return [['deviations', 'reason_code']];
  const col = kind === 'programs' ? 'program_code' : kind === 'funders' ? 'funder_code' : 'status_code';
  return [
    ['tariffs', col],
    ['tariff_requests', col],
    ...(kind === 'funders' ? [['presentations', col] as [string, string]] : []),
    ['plan_items', col],
    ['report_items', col],
    ['deviations', col],
  ];
}

const CODE_PREFIX: Record<Exclude<RefKind, 'visit_times'>, string> = { programs: 'PR', funders: 'FND', statuses: 'ST', rejection_reasons: 'RR' };

/** კოდს სისტემა ანიჭებს: PR_001, PR_002… ვიზიტის დროს კოდი მისი სახელია („45 წთ“). */
function nextRefCode(kind: RefKind, name: string, existing: RefItem[]): string {
  if (kind === 'visit_times') return name;
  const pattern = new RegExp(`^${CODE_PREFIX[kind]}_(\\d+)$`);
  const last = Math.max(0, ...existing.map(r => Number(pattern.exec(r.code)?.[1] ?? 0)));
  return `${CODE_PREFIX[kind]}_${String(last + 1).padStart(3, '0')}`;
}

function checkRefName(name: string, existing: RefItem[], ownId?: string): string {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) throw new Error('ჩაწერეთ სახელი');
  if (existing.some(r => r.id !== ownId && r.name.trim().toLowerCase() === clean.toLowerCase())) throw new Error(`„${clean}“ უკვე არსებობს`);
  return clean;
}

export async function createRef(kind: RefKind, r: RefItem, role: Role, actorPn: string): Promise<RefItem> {
  const state = r.state === 'inactive' ? 'inactive' : initialRefState(role);
  for (let attempt = 0; ; attempt++) {
    const existing = await getRefs(kind);
    const name = checkRefName(r.name, existing);
    const code = nextRefCode(kind, name, existing);
    const { data, error } = await supabase.from(kind).insert({ code, name, state }).select().single();
    // ორმა ადამიანმა ერთდროულად თუ დაამატა, კოდი თავიდან ითვლება
    if (error?.code === '23505' && attempt < 3) continue;
    if (error) throw error;
    await createAuditLog({ actorPn, action: 'create', entity: kind, entityId: data.id as string, newValue: { code, name, state } });
    return mapRef(data);
  }
}

export async function updateRef(kind: RefKind, r: RefItem, role: Role, actorPn: string): Promise<RefItem | null> {
  const { data: old, error: eOld } = await supabase.from(kind).select('*').eq('id', r.id).maybeSingle();
  if (eOld) throw eOld;
  const state = role === 'manager' && r.state === 'active' ? 'pending' : r.state;
  const name = checkRefName(r.name, await getRefs(kind), r.id);
  const { data, error } = await supabase.from(kind).update({
    name, state, // კოდი არ იცვლება: მასზეა მიბმული გეგმა, ტარიფი და რეპორტი
  }).eq('id', r.id).select().maybeSingle();
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'update', entity: kind, entityId: r.id, oldValue: old, newValue: { ...r, name, state } });
  return data ? mapRef(data) : null;
}

export async function approveRef(kind: RefKind, r: RefItem, actorPn: string): Promise<RefItem | null> {
  const { data, error } = await supabase.from(kind).update({ state: 'active' }).eq('id', r.id).select().maybeSingle();
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'approve', entity: kind, entityId: r.id, oldValue: r, newValue: { ...r, state: 'active' } });
  return data ? mapRef(data) : null;
}

async function canDeleteRef(kind: RefKind, code: string): Promise<{ ok: boolean; reason?: string }> {
  for (const [table, col] of refUsageChecks(kind)) {
    const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true }).eq(col, code);
    if (error) throw error;
    if ((count ?? 0) > 0) return { ok: false, reason: `წაშლა შეუძლებელია — გამოყენებულია: ${TABLE_LABEL[table]}` };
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

const tariffRow = (t: Tariff, validFrom: string) => ({
  personal_number: t.personalNumber, program_code: t.programCode, funder_code: t.funderCode, status_code: t.statusCode,
  visit_time: t.visitTime || null, price: t.price, active: t.active, valid_from: validFrom, valid_to: null,
});

function checkTariff(t: Tariff) {
  if (!t.personalNumber || !t.programCode || !t.funderCode || !t.statusCode) throw new Error('შეავსეთ თანამშრომელი, პროგრამა, დამფინანსებელი და სტატუსი');
  if (!Number.isFinite(t.price) || t.price <= 0) throw new Error('ფასი უნდა იყოს 0-ზე მეტი');
}

/** ხურავს მოქმედ ვერსიას და ამატებს ახალს. თუ ახალი ვერ ჩაიწერა, ძველი ისევ მოქმედი რჩება. */
async function replaceOpenTariff(t: Tariff, old: Record<string, unknown> | null): Promise<string> {
  const validFrom = t.validFrom || todayIso();
  if (old) {
    const previous = (old.valid_from as string | null) ?? '';
    if (validFrom < previous) throw new Error(`თარიღი მოქმედი ფასის დაწყებაზე (${previous}) ადრე ვერ იქნება`);
    const { error } = await supabase.from('tariffs').update({ valid_to: validFrom }).eq('id', old.id as string);
    if (error) throw error;
  }
  const { data, error } = await supabase.from('tariffs').insert(tariffRow(t, validFrom)).select('id').single();
  if (error) {
    if (old) await supabase.from('tariffs').update({ valid_to: null }).eq('id', old.id as string);
    throw error;
  }
  return data.id as string;
}

export async function createTariff(t: Tariff, actorPn: string) {
  checkTariff(t);
  // ერთ პროგრამაზე სხვადასხვა დროს თავისი ფასი აქვს
  const same = supabase.from('tariffs').select('*')
    .eq('personal_number', t.personalNumber).eq('program_code', t.programCode)
    .eq('funder_code', t.funderCode).eq('status_code', t.statusCode)
    .is('valid_to', null);
  const { data: open, error } = await (t.visitTime ? same.eq('visit_time', t.visitTime) : same.is('visit_time', null)).maybeSingle();
  if (error) throw error;
  const id = await replaceOpenTariff(t, open);
  await createAuditLog({ actorPn, action: 'create', entity: 'tariffs', entityId: id, oldValue: open ?? undefined, newValue: t });
}

export async function updateTariff(t: Tariff, actorPn: string) {
  checkTariff(t);
  const { data: old, error: eOld } = await supabase.from('tariffs').select('*').eq('id', t.id).maybeSingle();
  if (eOld) throw eOld;
  if (!old) throw new Error('ტარიფი ვერ მოიძებნა');

  let id = t.id;
  if (Number(old.price) !== Number(t.price)) {
    id = await replaceOpenTariff(t, old);
  } else {
    if (t.validFrom && t.validFrom !== old.valid_from) throw new Error('თარიღი მხოლოდ ახალ ფასთან ერთად იცვლება');
    const { error } = await supabase.from('tariffs').update({ visit_time: t.visitTime || null, updated_at: new Date().toISOString() }).eq('id', t.id);
    if (error) throw error;
  }
  await createAuditLog({ actorPn, action: 'update', entity: 'tariffs', entityId: id, oldValue: old, newValue: t });
}

/** ახალი ტარიფები, რომლებიც დირექტორს ან სპეციალისტს ელოდება. სპეციალისტს ბაზა მხოლოდ თავისას აძლევს. */
export async function getTariffRequests(): Promise<TariffRequest[]> {
  const rows = await fetchAll((a, b) => supabase.from('tariff_requests').select('*').neq('state', 'approved').order('created_at').order('id').range(a, b));
  return rows.map(r => ({
    id: r.id as string, year: Number(r.year), month: Number(r.month), employeePn: r.employee_pn as string,
    programCode: r.program_code as string, funderCode: r.funder_code as string, statusCode: r.status_code as string,
    visitTime: r.visit_time as string, price: Number(r.price), state: r.state as TariffRequest['state'], note: (r.note as string | null) ?? '',
  }));
}

export async function decideTariffRequest(id: string, approve: boolean, price: number, note: string): Promise<void> {
  const { error } = await supabase.rpc('decide_tariff_request', { p_id: id, p_approve: approve, p_price: approve ? price : null, p_note: note });
  if (error) throw error;
}

async function canDeleteTariff(t: Tariff): Promise<{ ok: boolean; reason?: string }> {
  const { count, error } = await supabase.from('report_items').select('id', { count: 'exact', head: true }).eq('tariff_id', t.id);
  if (error) throw error;
  return (count ?? 0) > 0 ? { ok: false, reason: 'წაშლა შეუძლებელია — ტარიფი რეპორტშია გამოყენებული' } : { ok: true };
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
  pensionEnrolled?: boolean;
  iban?: string | null;
  pendingRole?: Role | null;
  statusChangeEffective?: string | null;
}, actorPn: string): Promise<Employee | null> {
  const row: Record<string, unknown> = {};
  if ('hireDate' in patch) row.hire_date = patch.hireDate ?? null;
  if ('leaveDate' in patch) row.leave_date = patch.leaveDate ?? null;
  if ('accountStatus' in patch) row.account_status = patch.accountStatus;
  if ('pensionEnrolled' in patch) row.pension_enrolled = !!patch.pensionEnrolled;
  if ('iban' in patch) row.iban = patch.iban ?? null;
  if ('pendingRole' in patch) row.pending_role = patch.pendingRole ?? null;
  if ('statusChangeEffective' in patch) row.status_change_effective = patch.statusChangeEffective ?? null;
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
  // იმავე დღეს გასწორებული თანხა ძველს ნულოვანი ვადით ხურავს; ასეთი ჩანაწერი არ მოქმედებდა
  return (data ?? []).map(mapFsv).filter(v => !v.validTo || v.validTo >= v.validFrom);
}

export async function addFixedSalaryVersion(args: {
  employeeId: string; amount: number; validFrom: string; comment: string;
}, actorPn: string): Promise<void> {
  const { data: current, error: eCur } = await supabase
    .from('employee_fixed_salary_versions')
    .select('*').eq('employee_id', args.employeeId).is('valid_to', null);
  if (eCur) throw eCur;
  for (const row of current ?? []) {
    if (args.validFrom < (row.valid_from as string)) throw new Error(`თარიღი მოქმედი ხელფასის დაწყებაზე (${row.valid_from}) ადრე ვერ იქნება`);
  }
  for (const row of current ?? []) {
    const { error: eUp } = await supabase.from('employee_fixed_salary_versions')
      .update({ valid_to: previousDayIso(args.validFrom) }).eq('id', row.id as string);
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
  await createAuditLog({ actorPn, action: 'add_fixed_salary', entity: 'employees', entityId: args.employeeId, newValue: args });
}

export interface PayrollInputs {
  fixed: { employeeId: string; amount: number; from: string; to: string | null }[];
  bonuses: { employeeId: string; year: number; month: number; amount: number; taxMode: BonusOrder['taxMode'] }[];
  additions: { employeeId: string; year: number; month: number; amount: number }[];
  /** დახურული თვეების შენახული ხელფასი */
  saved: (PayrollRow & { year: number; month: number })[];
  closed: Set<string>;
}

/** ხელფასის შემადგენლები ყველა თვეზე. ბაზა თითოს აძლევს მხოლოდ იმას, რისი ნახვის უფლებაც აქვს. */
export async function getPayrollInputs(): Promise<PayrollInputs> {
  const [fixed, bonuses, additions, saved, closings] = await Promise.all([
    fetchAll((a, b) => supabase.from('employee_fixed_salary_versions').select('*').order('id').range(a, b)),
    fetchAll((a, b) => supabase.from('employee_bonuses').select('id, employee_id, amount, bonus_orders!inner(year, month, tax_mode, cancelled_at)').order('id').range(a, b)),
    fetchAll((a, b) => supabase.from('payroll_additions').select('*').is('cancelled_at', null).order('id').range(a, b)),
    fetchAll((a, b) => supabase.from('payroll_entries').select('*').order('id').range(a, b)),
    fetchAll((a, b) => supabase.from('month_closings').select('id, year, month').eq('closed', true).order('id').range(a, b)),
  ]);
  const closed = new Set(closings.map(c => `${c.year}-${c.month}`));
  return {
    closed,
    fixed: fixed.map(r => ({ employeeId: r.employee_id as string, amount: Number(r.amount), from: r.valid_from as string, to: r.valid_to as string | null })),
    bonuses: bonuses.flatMap(r => {
      const o = r.bonus_orders as unknown as { year: number; month: number; tax_mode: BonusOrder['taxMode']; cancelled_at: string | null };
      return o.cancelled_at ? [] : [{ employeeId: r.employee_id as string, year: o.year, month: o.month, amount: Number(r.amount), taxMode: o.tax_mode }];
    }),
    additions: additions.map(r => ({ employeeId: r.employee_id as string, year: Number(r.year), month: Number(r.month), amount: Number(r.amount) })),
    saved: saved.filter(r => closed.has(`${r.year}-${r.month}`)).map(r => ({ ...mapPayrollRow(r), year: Number(r.year), month: Number(r.month) })),
  };
}

// ---------- payroll ----------

const mapPayrollRow = (r: Record<string, unknown>): PayrollRow => ({
  employeePn: r.employee_pn as string, payer: (r.payer as Payer | undefined) ?? 'open_house', pensionEnrolled: !!r.pension_enrolled, visits: Number(r.visits),
  fixed: Number(r.fixed), earned: Number(r.earned), bonus: Number(r.bonus), addition: Number(r.addition),
  gross: Number(r.gross), pension: Number(r.pension), incomeTax: Number(r.income_tax), net: Number(r.net),
});

export interface PayrollMonth {
  closed: boolean;
  /** დახურვის შემდეგ მონაცემი შეიცვალა და შენახულს აღარ ემთხვევა */
  changed: boolean;
  openVisits: number; openTariffs: number; rows: PayrollRow[];
}

export async function getPayrollMonth(year: number, month: number): Promise<PayrollMonth> {
  const { data, error } = await supabase.rpc('payroll_month', { p_year: year, p_month: month });
  if (error) throw error;
  return { ...data, rows: (data.rows as Record<string, unknown>[]).map(mapPayrollRow) };
}

/** დახურული თვეების შენახული ხელფასი. */
export async function getPayrollHistory(employeePn: string): Promise<(PayrollRow & { year: number; month: number })[]> {
  const [{ data, error }, { data: closings, error: closingsError }] = await Promise.all([
    supabase.from('payroll_entries').select('*').eq('employee_pn', employeePn).order('year', { ascending: false }).order('month', { ascending: false }).order('payer', { ascending: false }),
    supabase.from('month_closings').select('year, month').eq('closed', true),
  ]);
  if (error ?? closingsError) throw error ?? closingsError;
  const closed = new Set((closings ?? []).map(c => `${c.year}-${c.month}`));
  return (data ?? []).filter(r => closed.has(`${r.year}-${r.month}`)).map(r => ({ ...mapPayrollRow(r), year: Number(r.year), month: Number(r.month) }));
}

export async function getPayrollAdditions(filter: { year: number; month: number } | { employeeId: string }): Promise<PayrollAddition[]> {
  const select = supabase.from('payroll_additions').select('*');
  const { data, error } = await ('employeeId' in filter ? select.eq('employee_id', filter.employeeId) : select.eq('year', filter.year).eq('month', filter.month)).order('created_at');
  if (error) throw error;
  return (data ?? []).map(r => ({
    id: r.id as string, year: Number(r.year), month: Number(r.month), employeeId: r.employee_id as string, amount: Number(r.amount),
    comment: r.comment as string, createdBy: r.created_by as string, cancelledAt: r.cancelled_at as string | null,
  }));
}

export async function addPayrollAddition(year: number, month: number, employeeId: string, amount: number, comment: string): Promise<void> {
  const { error } = await supabase.rpc('add_payroll_addition', { p_year: year, p_month: month, p_employee_id: employeeId, p_amount: amount, p_comment: comment });
  if (error) throw error;
}

export async function cancelPayrollAddition(id: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_payroll_addition', { p_id: id });
  if (error) throw error;
}

// ---------- bonuses ----------

/** თვის ბრძანებები, ან ერთი თანამშრომლის ყველა ბონუსი. */
export async function getBonusOrders(filter: { year: number; month: number } | { employeeId: string }): Promise<BonusOrder[]> {
  const rows = await fetchAll((a, b) => {
    const select = supabase.from('bonus_orders').select('*, employee_bonuses!inner(employee_id, amount)');
    const query = 'employeeId' in filter
      ? select.eq('employee_bonuses.employee_id', filter.employeeId)
      : select.eq('year', filter.year).eq('month', filter.month);
    return query.order('created_at', { ascending: false }).order('id').range(a, b);
  });
  return rows.map(r => ({
    id: r.id as string, number: Number(r.number), year: Number(r.year), month: Number(r.month), orderDate: r.order_date as string,
    reason: r.reason as string, taxMode: r.tax_mode as BonusOrder['taxMode'], createdBy: r.created_by as string,
    cancelledBy: r.cancelled_by as string | null, cancelledAt: r.cancelled_at as string | null,
    lines: (r.employee_bonuses as Record<string, unknown>[]).map(b => ({ employeeId: b.employee_id as string, amount: Number(b.amount) })),
  }));
}

export async function createBonusOrder(o: Pick<BonusOrder, 'year' | 'month' | 'orderDate' | 'reason' | 'taxMode' | 'lines'>): Promise<void> {
  const { error } = await supabase.rpc('create_bonus_order', {
    p_year: o.year, p_month: o.month, p_order_date: o.orderDate, p_reason: o.reason, p_tax_mode: o.taxMode,
    p_items: o.lines.map(l => ({ employee_id: l.employeeId, amount: l.amount })),
  });
  if (error) throw error;
}

export async function cancelBonusOrder(id: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_bonus_order', { p_id: id });
  if (error) throw error;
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
    auto_disabled: false, auto_disabled_at: null, auto_disabled_reason: null, // წვდომას თარიღი განსაზღვრავს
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
  const comment = args.comment?.trim() ?? '';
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
