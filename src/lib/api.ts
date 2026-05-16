import { supabase } from './supabase';
import type { Employee, Child, RefItem, Tariff, Role, FixedSalaryVersion } from '../types';

export function splitFullName(fullName: string): { first: string; last: string } {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: '', last: '' };
  if (parts.length === 1) return { first: parts[0], last: '' };
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

function mapEmployee(r: Record<string, unknown>, pnById: Map<string, string>): Employee {
  const dbFirst = (r.first_name as string | null) ?? '';
  const dbLast = (r.last_name as string | null) ?? '';
  const dbFull = (r.full_name as string | null) ?? '';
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

function mapChild(r: Record<string, unknown>): Child {
  return {
    id: r.id as string,
    personalNumber: r.personal_number as string,
    fullName: (r.full_name as string) ?? '',
    birthDate: (r.birth_date as string | null) ?? undefined,
    active: !!r.active,
  };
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
    price: Number(r.price ?? 0),
    active: !!r.active,
    validFrom: (r.valid_from as string | null) ?? undefined,
    validTo: (r.valid_to as string | null) ?? null,
  };
}

export async function getEmployees(): Promise<Employee[]> {
  const { data, error } = await supabase.from('employees').select('*').is('deleted_at', null).order('created_at');
  if (error) throw error;
  const rows = data ?? [];
  const pnById = new Map<string, string>(rows.map(r => [r.id as string, r.personal_number as string]));
  return rows.map(r => mapEmployee(r, pnById));
}

export async function getChildren(): Promise<Child[]> {
  const { data, error } = await supabase.from('children').select('*').order('created_at');
  if (error) throw error;
  return (data ?? []).map(mapChild);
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

export async function loadBasics() {
  const [employees, children, programs, funders, statuses, tariffs] = await Promise.all([
    getEmployees(), getChildren(), getPrograms(), getFunders(), getStatuses(), getTariffs(),
  ]);
  return { employees, children, programs, funders, statuses, tariffs };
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

export async function createEmployee(e: Employee, actorPn: string) {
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
    role: e.role,
    active: (e.status ?? 'active') === 'active',
    must_change_password: true,
    manager_id,
  }).select().maybeSingle();
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'create', entity: 'employees', entityId: (data?.id as string) ?? e.personalNumber, newValue: e });
}

export async function updateEmployee(e: Employee, actorPn: string) {
  const { data: old, error: eOld } = await supabase.from('employees').select('*').eq('id', e.id).maybeSingle();
  if (eOld) throw eOld;
  const manager_id = await managerIdForPn(e.managerPn);
  const fullName = `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim() || e.fullName;
  const status = e.status ?? 'active';
  const { error } = await supabase.from('employees').update({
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
    must_change_password: e.mustChangePassword,
    manager_id,
  }).eq('id', e.id);
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'update', entity: 'employees', entityId: e.id, oldValue: old, newValue: e });
}

export async function toggleEmployeeBlock(id: string, block: boolean, actorPn: string) {
  const { data: old, error: eOld } = await supabase.from('employees').select('*').eq('id', id).maybeSingle();
  if (eOld) throw eOld;
  const newStatus = block ? 'blocked' : 'active';
  const { error } = await supabase.from('employees').update({
    status: newStatus,
    active: newStatus === 'active',
    failed_login_attempts: block ? (old?.failed_login_attempts ?? 0) : 0,
  }).eq('id', id);
  if (error) throw error;
  await createAuditLog({ actorPn, action: block ? 'block' : 'unblock', entity: 'employees', entityId: id, oldValue: old, newValue: { status: newStatus } });
}

export async function resendTempPassword(id: string, actorPn: string) {
  // TODO: integrate with real email delivery / password reset flow.
  const { error } = await supabase.from('employees').update({ must_change_password: true }).eq('id', id);
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'resend_temp_password', entity: 'employees', entityId: id });
}

export async function softDeleteEmployee(id: string, reason: string, actorPn: string) {
  const { data: old, error: eOld } = await supabase.from('employees').select('*').eq('id', id).maybeSingle();
  if (eOld) throw eOld;
  const { error } = await supabase.from('employees').update({
    deleted_at: new Date().toISOString(),
    delete_reason: reason,
    active: false,
    status: 'inactive',
  }).eq('id', id);
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'soft_delete', entity: 'employees', entityId: id, oldValue: old, newValue: { reason } });
}

export async function canDeleteEmployee(pn: string): Promise<{ ok: boolean; reason?: string }> {
  const checks: [string, string][] = [
    ['monthly_plans', 'employee_pn'],
    ['reports', 'employee_pn'],
    ['payroll_entries', 'employee_pn'],
    ['tariffs', 'personal_number'],
    ['deviations', 'employee_pn'],
  ];
  for (const [table, col] of checks) {
    const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true }).eq(col, pn);
    if (error) throw error;
    if ((count ?? 0) > 0) return { ok: false, reason: `დაკავშირებული ჩანაწერები: ${table}` };
  }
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

export async function createChild(c: Child, actorPn: string) {
  const { data, error } = await supabase.from('children').insert({
    personal_number: c.personalNumber,
    full_name: c.fullName,
    birth_date: c.birthDate || null,
    active: c.active,
  }).select().maybeSingle();
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'create', entity: 'children', entityId: (data?.id as string) ?? c.personalNumber, newValue: c });
}

export async function updateChild(c: Child, actorPn: string) {
  const { data: old, error: eOld } = await supabase.from('children').select('*').eq('id', c.id).maybeSingle();
  if (eOld) throw eOld;
  const { error } = await supabase.from('children').update({
    personal_number: c.personalNumber,
    full_name: c.fullName,
    birth_date: c.birthDate || null,
    active: c.active,
  }).eq('id', c.id);
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'update', entity: 'children', entityId: c.id, oldValue: old, newValue: c });
}

export async function canDeleteChild(pn: string): Promise<{ ok: boolean; reason?: string }> {
  const checks: [string, string][] = [
    ['plan_items', 'child_pn'],
    ['report_items', 'child_pn'],
    ['deviations', 'child_pn'],
  ];
  for (const [table, col] of checks) {
    const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true }).eq(col, pn);
    if (error) throw error;
    if ((count ?? 0) > 0) return { ok: false, reason: `დაკავშირებული ჩანაწერები: ${table}` };
  }
  return { ok: true };
}

export async function deleteChild(c: Child, actorPn: string) {
  const guard = await canDeleteChild(c.personalNumber);
  if (!guard.ok) throw new Error(guard.reason ?? 'delete blocked');
  const { error } = await supabase.from('children').delete().eq('id', c.id);
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'delete', entity: 'children', entityId: c.id, oldValue: c });
}

// ---------- reference (programs / funders / statuses) ----------

export type RefKind = 'programs' | 'funders' | 'statuses';

function refUsageChecks(kind: RefKind, code: string): [string, string][] {
  const col = kind === 'programs' ? 'program_code' : kind === 'funders' ? 'funder_code' : 'status_code';
  return [
    ['tariffs', col],
    ['plan_items', col],
    ['report_items', col],
    ['deviations', col],
  ];
}

export async function createRef(kind: RefKind, r: RefItem, role: Role, actorPn: string) {
  const state = r.state === 'inactive' ? 'inactive' : initialRefState(role);
  const { data, error } = await supabase.from(kind).insert({
    code: r.code, name: r.name, state,
  }).select().maybeSingle();
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'create', entity: kind, entityId: (data?.id as string) ?? r.code, newValue: { ...r, state } });
}

export async function updateRef(kind: RefKind, r: RefItem, role: Role, actorPn: string) {
  const { data: old, error: eOld } = await supabase.from(kind).select('*').eq('id', r.id).maybeSingle();
  if (eOld) throw eOld;
  const state = role === 'manager' && r.state === 'active' ? 'pending' : r.state;
  const { error } = await supabase.from(kind).update({
    code: r.code, name: r.name, state,
  }).eq('id', r.id);
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'update', entity: kind, entityId: r.id, oldValue: old, newValue: { ...r, state } });
}

export async function approveRef(kind: RefKind, r: RefItem, actorPn: string) {
  const { error } = await supabase.from(kind).update({ state: 'active' }).eq('id', r.id);
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'approve', entity: kind, entityId: r.id, oldValue: r, newValue: { ...r, state: 'active' } });
}

export async function canDeleteRef(kind: RefKind, code: string): Promise<{ ok: boolean; reason?: string }> {
  for (const [table, col] of refUsageChecks(kind, code)) {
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

  const keyChanged =
    old.personal_number !== t.personalNumber ||
    old.program_code !== t.programCode ||
    old.funder_code !== t.funderCode ||
    old.status_code !== t.statusCode;
  const priceChanged = Number(old.price) !== Number(t.price);

  if (!keyChanged && !priceChanged) {
    // only cosmetic fields; update in place, preserving history
    const { error } = await supabase.from('tariffs').update({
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

  // if the key changed, also close any other open row for the new key
  if (keyChanged) {
    const { data: otherOpen } = await supabase.from('tariffs').select('id')
      .eq('personal_number', t.personalNumber)
      .eq('program_code', t.programCode)
      .eq('funder_code', t.funderCode)
      .eq('status_code', t.statusCode)
      .is('valid_to', null);
    for (const row of otherOpen ?? []) {
      await supabase.from('tariffs').update({ valid_to: newValidFrom }).eq('id', row.id);
    }
  }

  const { data: inserted, error: iErr } = await supabase.from('tariffs').insert({
    personal_number: t.personalNumber,
    program_code: t.programCode,
    funder_code: t.funderCode,
    status_code: t.statusCode,
    price: t.price,
    active: t.active,
    valid_from: newValidFrom,
    valid_to: null,
  }).select().maybeSingle();
  if (iErr) throw iErr;
  await createAuditLog({ actorPn, action: 'update', entity: 'tariffs', entityId: (inserted?.id as string) ?? t.id, oldValue: old, newValue: { ...t, validFrom: newValidFrom } });
}

export async function canDeleteTariff(t: Tariff): Promise<{ ok: boolean; reason?: string }> {
  const { count, error } = await supabase.from('plan_items').select('id', { count: 'exact', head: true })
    .eq('program_code', t.programCode)
    .eq('funder_code', t.funderCode)
    .eq('status_code', t.statusCode);
  if (error) throw error;
  if ((count ?? 0) > 0) return { ok: false, reason: 'დაკავშირებული ჩანაწერები: plan_items' };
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
  pensionEnrolled?: boolean;
  iban?: string | null;
  pendingRole?: Role | null;
  statusChangeEffective?: string | null;
  hasFixedSalary?: boolean;
  hasPerVisit?: boolean;
  hasBonus?: boolean;
}, actorPn: string) {
  const row: Record<string, unknown> = {};
  if ('hireDate' in patch) row.hire_date = patch.hireDate ?? null;
  if ('leaveDate' in patch) row.leave_date = patch.leaveDate ?? null;
  if ('accountStatus' in patch) row.account_status = patch.accountStatus;
  if ('pensionEnrolled' in patch) row.pension_enrolled = !!patch.pensionEnrolled;
  if ('iban' in patch) row.iban = patch.iban ?? null;
  if ('pendingRole' in patch) row.pending_role = patch.pendingRole ?? null;
  if ('statusChangeEffective' in patch) row.status_change_effective = patch.statusChangeEffective ?? null;
  if ('hasFixedSalary' in patch) row.has_fixed_salary = !!patch.hasFixedSalary;
  if ('hasPerVisit' in patch) row.has_per_visit = !!patch.hasPerVisit;
  if ('hasBonus' in patch) row.has_bonus = !!patch.hasBonus;
  const { error } = await supabase.from('employees').update(row).eq('id', id);
  if (error) throw error;
  await createAuditLog({ actorPn, action: 'update_hr', entity: 'employees', entityId: id, newValue: row });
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
}, actorPn: string) {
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
  await supabase.from('employees').update({ has_fixed_salary: true }).eq('id', args.employeeId);
  await createAuditLog({ actorPn, action: 'add_fixed_salary', entity: 'employees', entityId: args.employeeId, newValue: args });
}
