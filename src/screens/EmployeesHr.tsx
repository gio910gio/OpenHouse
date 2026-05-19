import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { Card, PageHeader, Button, Input, Select, Badge, Table, Th, Td, Empty } from '../ui/primitives';
import type { Role, FixedSalaryVersion, Tariff, Employee, EmploymentPeriod } from '../types';
import { Plus, Upload, ArrowLeft, Check, Clock, Pencil } from 'lucide-react';
import * as api from '../lib/api';
import { isSupabaseConfigured } from '../lib/supabase';
import { Modal, Field } from './BasicScreens';

type Toast = { kind: 'ok' | 'err'; text: string } | null;

function effectiveName(e: { firstName?: string; lastName?: string; fullName?: string }): { first: string; last: string } {
  if (e.firstName || e.lastName) return { first: e.firstName ?? '', last: e.lastName ?? '' };
  return api.splitFullName(e.fullName ?? '');
}

const includesFilter = (value: unknown, filter: string) => {
  const needle = filter.trim().toLowerCase();
  if (!needle) return true;
  return String(value ?? '').toLowerCase().includes(needle);
};

const ROLE_LABEL: Record<Role, string> = {
  specialist: 'სპეციალისტი',
  manager: 'მენეჯერი',
  director: 'დირექტორი',
  administrator: 'ადმინისტრატორი',
  admin: 'ადმინი',
};

type AcctStatus = 'active' | 'notice_period' | 'inactive';
type EmployeeHrFilters = {
  personalNumber: string;
  firstName: string;
  lastName: string;
  role: '' | Role;
  status: '' | AcctStatus;
  hireDate: string;
  leaveDate: string;
  pension: '' | 'yes' | 'no';
  bank: '' | 'yes' | 'no';
};

type EmployeeForm = {
  personalNumber: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  role: Role;
  iban: string;
  pensionEnrolled: boolean;
  hasFixedSalary: boolean;
  hasPerVisit: boolean;
  hasBonus: boolean;
};

const STATUS_LABEL: Record<AcctStatus, string> = {
  active: 'აქტიური',
  notice_period: 'წამოსვლის პერიოდი',
  inactive: 'არააქტიური',
};

const STATUS_TONE: Record<AcctStatus, 'green' | 'amber' | 'slate'> = {
  active: 'green',
  notice_period: 'amber',
  inactive: 'slate',
};

function useActor() {
  const { currentUserPn, employees, previewRole } = useStore();
  const user = employees.find(e => e.personalNumber === currentUserPn);
  return { pn: currentUserPn ?? '', role: (previewRole ?? user?.role ?? 'specialist') as Role };
}

function canView(role: Role) {
  return role === 'manager' || role === 'director' || role === 'admin' || role === 'specialist';
}
function canEdit(role: Role) {
  return role === 'manager' || role === 'director' || role === 'admin';
}
function canChangeRole(role: Role) {
  return role === 'director' || role === 'admin';
}
function canSetFixedSalary(role: Role) {
  return role === 'director' || role === 'admin';
}

function firstOfNextMonth(ref = new Date()): string {
  const d = new Date(ref.getFullYear(), ref.getMonth() + 1, 1);
  return d.toISOString().slice(0, 10);
}

function makeLocalId() {
  return globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 10);
}

function emptyEmployeeForm(): EmployeeForm {
  return {
    personalNumber: '',
    firstName: '',
    lastName: '',
    email: '',
    phone: '+995 ',
    role: 'specialist',
    iban: '',
    pensionEnrolled: false,
    hasFixedSalary: false,
    hasPerVisit: true,
    hasBonus: false,
  };
}

function formToEmployee(form: EmployeeForm): Employee {
  const firstName = form.firstName.trim();
  const lastName = form.lastName.trim();
  const status = 'active' as const;
  return {
    id: makeLocalId(),
    personalNumber: form.personalNumber.trim(),
    fullName: `${firstName} ${lastName}`.trim(),
    firstName,
    lastName,
    email: form.email.trim() || undefined,
    phone: form.phone.trim() || undefined,
    language: 'ka',
    status,
    role: form.role,
    active: true,
    mustChangePassword: true,
    hireDate: null,
    leaveDate: null,
    accountStatus: 'active',
    pensionEnrolled: form.pensionEnrolled,
    iban: form.iban.trim() || null,
    hasFixedSalary: form.hasFixedSalary,
    hasPerVisit: form.hasPerVisit,
    hasBonus: form.hasBonus,
  };
}

function employeeToForm(e: Employee): EmployeeForm {
  const eff = effectiveName(e);
  return {
    personalNumber: e.personalNumber,
    firstName: e.firstName || eff.first,
    lastName: e.lastName || eff.last,
    email: e.email ?? '',
    phone: e.phone ?? '',
    role: e.role,
    iban: e.iban ?? '',
    pensionEnrolled: !!e.pensionEnrolled,
    hasFixedSalary: !!e.hasFixedSalary,
    hasPerVisit: e.hasPerVisit !== false,
    hasBonus: !!e.hasBonus,
  };
}

function ToastBar({ toast }: { toast: Toast }) {
  if (!toast) return null;
  const cls = toast.kind === 'ok' ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'bg-red-50 border-red-300 text-red-800';
  return <div className={`fixed bottom-4 right-4 z-[60] px-4 py-2 rounded-md border text-sm shadow-lg ${cls}`}>{toast.text}</div>;
}

export function EmployeesHr() {
  const { employees } = useStore();
  const actor = useActor();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (!canView(actor.role)) {
    return (
      <div>
        <PageHeader title="თანამშრომლები" />
        <Card className="p-10 text-center text-slate-500 text-sm">ამ გვერდზე წვდომა არ გაქვთ.</Card>
      </div>
    );
  }

  if (actor.role === 'specialist') {
    const own = employees.find(e => e.personalNumber === actor.pn);
    if (!own) return <div><PageHeader title="თანამშრომლები" /><Card className="p-10 text-center text-slate-500 text-sm">ბარათი არ მოიძებნა</Card></div>;
    return <EmployeeCard id={own.id} onBack={() => { /* specialist has no list */ }} />;
  }

  if (selectedId) {
    return <EmployeeCard id={selectedId} onBack={() => setSelectedId(null)} />;
  }

  return <EmployeesList onOpen={setSelectedId} />;
}

function EmployeesList({ onOpen }: { onOpen: (id: string) => void }) {
  const { employees, loadBasics, upsertEmployee, addAudit, openEmploymentPeriod } = useStore();
  const actor = useActor();
  const [createOpen, setCreateOpen] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [filters, setFilters] = useState<EmployeeHrFilters>({
    personalNumber: '',
    firstName: '',
    lastName: '',
    role: '',
    status: '',
    hireDate: '',
    leaveDate: '',
    pension: '',
    bank: '',
  });
  const setFilter = <K extends keyof EmployeeHrFilters>(key: K, value: EmployeeHrFilters[K]) => {
    setFilters(prev => ({ ...prev, [key]: value }));
  };
  const notify = (kind: 'ok' | 'err', text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  const createEmployee = async (form: EmployeeForm) => {
    const employee = formToEmployee(form);
    if (employees.some(e => e.personalNumber === employee.personalNumber)) {
      throw new Error('პირადი ნომერი უკვე არსებობს');
    }
    if (employee.email && employees.some(e => (e.email ?? '').toLowerCase() === employee.email?.toLowerCase())) {
      throw new Error('ელფოსტა უკვე არსებობს');
    }
    let saved = employee;
    if (isSupabaseConfigured) {
      saved = await api.createEmployee(employee, actor.pn);
      await loadBasics();
    } else {
      upsertEmployee(employee);
      addAudit({ actorPn: actor.pn, action: 'create', entity: 'employees', entityId: employee.id, details: { employee } });
    }
    if (saved.hireDate) openEmploymentPeriod(saved.id, saved.hireDate);
    notify('ok', 'თანამშრომელი დამატებულია');
    setCreateOpen(false);
  };

  const rows = useMemo(() => {
    return employees.filter(e => {
      const eff = effectiveName(e);
      if (!includesFilter(e.personalNumber, filters.personalNumber)) return false;
      if (!includesFilter(eff.first, filters.firstName)) return false;
      if (!includesFilter(eff.last, filters.lastName)) return false;
      if (filters.role && e.role !== filters.role) return false;
      const acct = (e.accountStatus ?? (e.active ? 'active' : 'inactive')) as AcctStatus;
      if (filters.status && acct !== filters.status) return false;
      if (!includesFilter(e.hireDate, filters.hireDate)) return false;
      if (!includesFilter(e.leaveDate, filters.leaveDate)) return false;
      if (filters.pension === 'yes' && !e.pensionEnrolled) return false;
      if (filters.pension === 'no' && e.pensionEnrolled) return false;
      if (filters.bank === 'yes' && !e.iban) return false;
      if (filters.bank === 'no' && e.iban) return false;
      return true;
    });
  }, [employees, filters]);

  return (
    <div>
      <PageHeader title="თანამშრომლები" subtitle="ბიზნეს-ჩანაწერების მართვა (HR)" actions={
        canEdit(actor.role) ? (
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => alert('Excel-ით ატვირთვა მოგვიანებით დაემატება')}>
              <Upload size={16} /> Excel-ით ატვირთვა
            </Button>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus size={16} /> ახალი თანამშრომელი
            </Button>
          </div>
        ) : undefined
      } />

      <Card>
        {rows.length === 0 ? <Empty text="მონაცემები არ მოიძებნა" /> : (
          <Table>
            <thead>
              <tr>
                <Th>
                  <div className="space-y-1 min-w-36">
                    <span>პირადი ნომერი</span>
                    <Input value={filters.personalNumber} onChange={e => setFilter('personalNumber', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-32">
                    <span>სახელი</span>
                    <Input value={filters.firstName} onChange={e => setFilter('firstName', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-32">
                    <span>გვარი</span>
                    <Input value={filters.lastName} onChange={e => setFilter('lastName', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-40">
                    <span>როლი</span>
                    <Select value={filters.role} onChange={e => setFilter('role', e.target.value as Role | '')} className="h-8 text-xs">
                      <option value="">ყველა</option>
                      {(Object.keys(ROLE_LABEL) as Role[]).map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                    </Select>
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-40">
                    <span>სტატუსი</span>
                    <Select value={filters.status} onChange={e => setFilter('status', e.target.value as EmployeeHrFilters['status'])} className="h-8 text-xs">
                      <option value="">ყველა</option>
                      <option value="active">აქტიური</option>
                      <option value="notice_period">წამოსვლის პერიოდი</option>
                      <option value="inactive">არააქტიური</option>
                    </Select>
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-32">
                    <span>დაქირავება</span>
                    <Input value={filters.hireDate} onChange={e => setFilter('hireDate', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-32">
                    <span>წამოსვლა</span>
                    <Input value={filters.leaveDate} onChange={e => setFilter('leaveDate', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-28">
                    <span>საპენსიო</span>
                    <Select value={filters.pension} onChange={e => setFilter('pension', e.target.value as EmployeeHrFilters['pension'])} className="h-8 text-xs">
                      <option value="">ყველა</option>
                      <option value="yes">კი</option>
                      <option value="no">არა</option>
                    </Select>
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-28">
                    <span>ბანკი</span>
                    <Select value={filters.bank} onChange={e => setFilter('bank', e.target.value as EmployeeHrFilters['bank'])} className="h-8 text-xs">
                      <option value="">ყველა</option>
                      <option value="yes">კი</option>
                      <option value="no">არა</option>
                    </Select>
                  </div>
                </Th>
                <Th>მოქმედებები</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(e => {
                const acct = (e.accountStatus ?? (e.active ? 'active' : 'inactive')) as AcctStatus;
                const eff = effectiveName(e);
                return (
                  <tr key={e.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => onOpen(e.id)}>
                    <Td className="font-mono text-xs">{e.personalNumber}</Td>
                    <Td>{e.firstName || eff.first || '—'}</Td>
                    <Td>{e.lastName || eff.last || '—'}</Td>
                    <Td><Badge tone="teal">{ROLE_LABEL[e.role]}</Badge></Td>
                    <Td>
                      <div className="inline-flex items-center gap-2">
                        <Badge tone={STATUS_TONE[acct]}>{STATUS_LABEL[acct]}</Badge>
                        {acct === 'notice_period' && e.leaveDate && (
                          <span className="text-xs text-slate-500 font-mono">{e.leaveDate}</span>
                        )}
                      </div>
                    </Td>
                    <Td className="font-mono text-xs">{e.hireDate ?? '—'}</Td>
                    <Td className="font-mono text-xs">{e.leaveDate ?? '—'}</Td>
                    <Td>{e.pensionEnrolled ? <Check size={14} className="text-emerald-600" /> : <span className="text-slate-400">✗</span>}</Td>
                    <Td>{e.iban ? <Check size={14} className="text-emerald-600" /> : <span className="text-slate-400">—</span>}</Td>
                    <Td>
                      <button className="p-1.5 rounded hover:bg-slate-100" onClick={ev => { ev.stopPropagation(); onOpen(e.id); }}>
                        <Pencil size={14} />
                      </button>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      {createOpen && (
        <EmployeeFormModal
          title="ახალი თანამშრომელი"
          initial={emptyEmployeeForm()}
          submitLabel="დამატება"
          onClose={() => setCreateOpen(false)}
          onSave={createEmployee}
        />
      )}
      <ToastBar toast={toast} />
    </div>
  );
}

type Tab = 'basic' | 'comp' | 'tariffs' | 'visits' | 'payroll';

function EmployeeCard({ id, onBack }: { id: string; onBack: () => void }) {
  const {
    employees, tariffs, reports, payroll, loadBasics,
    upsertEmployee, addAudit,
  } = useStore();
  const actor = useActor();
  const emp = employees.find(e => e.id === id);
  const [tab, setTab] = useState<Tab>('basic');
  const [toast, setToast] = useState<Toast>(null);
  const [roleModal, setRoleModal] = useState<Role | null>(null);
  const [salaryModal, setSalaryModal] = useState(false);
  const [fsv, setFsv] = useState<FixedSalaryVersion[]>([]);
  const [periods, setPeriods] = useState<EmploymentPeriod[]>([]);
  const [periodModal, setPeriodModal] = useState<{ kind: 'new' | 'edit'; period?: EmploymentPeriod } | null>(null);
  const [profileDraft, setProfileDraft] = useState<EmployeeForm>(() => emptyEmployeeForm());

  const notify = (kind: 'ok' | 'err', text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  useEffect(() => {
    if (emp) api.getFixedSalaryHistory(emp.id).then(setFsv).catch(() => setFsv([]));
  }, [emp?.id]);

  useEffect(() => {
    if (emp) api.getEmploymentPeriods(emp.id).then(setPeriods).catch(() => setPeriods([]));
  }, [emp?.id]);

  useEffect(() => {
    if (emp) setProfileDraft(employeeToForm(emp));
  }, [emp?.id]);

  if (!emp) {
    return (
      <div>
        <PageHeader title="თანამშრომლები" />
        <Card className="p-10 text-center text-slate-500">ბარათი არ მოიძებნა</Card>
      </div>
    );
  }

  const acct = (emp.accountStatus ?? (emp.active ? 'active' : 'inactive')) as AcctStatus;
  const empEff = effectiveName(emp);
  const canEditThis = canEdit(actor.role) || (actor.role === 'specialist' && actor.pn === emp.personalNumber);

  const savePatch = async (patch: Parameters<typeof api.updateEmployeeHr>[1]) => {
    try {
      await api.updateEmployeeHr(emp.id, patch, actor.pn);
      await loadBasics();
      notify('ok', 'შენახულია');
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    }
  };

  const saveProfile = async (nextForm = profileDraft) => {
    const next = formToEmployee(nextForm);
    if (!next.personalNumber) return notify('err', 'პირადი ნომერი სავალდებულოა');
    if (!next.firstName?.trim()) return notify('err', 'სახელი სავალდებულოა');
    if (!next.lastName?.trim()) return notify('err', 'გვარი სავალდებულოა');
    const duplicatePn = employees.some(e => e.id !== emp.id && e.personalNumber === next.personalNumber);
    if (duplicatePn) return notify('err', 'პირადი ნომერი უკვე არსებობს');
    const duplicateEmail = next.email && employees.some(e => e.id !== emp.id && (e.email ?? '').toLowerCase() === next.email?.toLowerCase());
    if (duplicateEmail) return notify('err', 'ელფოსტა უკვე არსებობს');

    const updated: Employee = {
      ...emp,
      personalNumber: next.personalNumber,
      fullName: next.fullName,
      firstName: next.firstName,
      lastName: next.lastName,
      email: next.email,
      phone: next.phone,
      role: next.role,
      iban: next.iban,
      pensionEnrolled: next.pensionEnrolled,
      hasFixedSalary: next.hasFixedSalary,
      hasPerVisit: next.hasPerVisit,
      hasBonus: next.hasBonus,
      status: emp.status ?? 'active',
      active: emp.active,
      mustChangePassword: emp.mustChangePassword,
    };

    upsertEmployee(updated);
    addAudit({ actorPn: actor.pn, action: 'update_profile', entity: 'employees', entityId: emp.id, details: { employee: updated } });
    if (!isSupabaseConfigured) {
      notify('ok', 'შენახულია');
      return;
    }
    try {
      await Promise.all([
        api.updateEmployee(updated, actor.pn),
        api.updateEmployeeHr(emp.id, {
          iban: next.iban,
          pensionEnrolled: next.pensionEnrolled,
          hasFixedSalary: next.hasFixedSalary,
          hasPerVisit: next.hasPerVisit,
          hasBonus: next.hasBonus,
        }, actor.pn),
      ]);
      await loadBasics();
      notify('ok', 'შენახულია');
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    }
  };

  const reloadEmploymentPeriods = async () => {
    const list = await api.getEmploymentPeriods(emp.id);
    setPeriods(list);
    await loadBasics();
    setPeriodModal(null);
    notify('ok', 'შენახულია');
  };

  const empTariffs = tariffs.filter(t => t.personalNumber === emp.personalNumber);

  const visitsHistory = useMemo(() => {
    const map = new Map<string, { y: number; m: number; visits: number; children: Set<string>; amount: number }>();
    for (const r of reports) {
      if (r.employeePn !== emp.personalNumber) continue;
      const key = `${r.year}-${r.month}`;
      const e = map.get(key) ?? { y: r.year, m: r.month, visits: 0, children: new Set(), amount: 0 };
      for (const it of r.items) {
        e.visits += it.visits;
        e.children.add(it.childPn);
        e.amount += it.visits * it.price;
      }
      map.set(key, e);
    }
    return [...map.values()].sort((a, b) => b.y - a.y || b.m - a.m);
  }, [reports, emp.personalNumber]);

  const payrollHistory = payroll.filter(p => p.employeePn === emp.personalNumber)
    .sort((a, b) => b.year - a.year || b.month - a.month);

  return (
    <div>
      <div className="flex items-center gap-3 mb-4">
        <Button variant="secondary" onClick={onBack}><ArrowLeft size={14} /> უკან</Button>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-5 mb-4 flex flex-wrap items-center gap-3">
        <div className="w-12 h-12 rounded-full bg-teal-700 text-white flex items-center justify-center font-medium">
          {((emp.firstName || empEff.first) || emp.fullName || '?').charAt(0)}
        </div>
        <div className="flex-1 min-w-[200px]">
          <div className="text-lg font-semibold text-slate-900">{(emp.firstName || empEff.first)} {(emp.lastName || empEff.last)}</div>
          <div className="flex items-center gap-2 mt-1">
            <Badge tone="teal">{ROLE_LABEL[emp.role]}</Badge>
            <Badge tone={STATUS_TONE[acct]}>{STATUS_LABEL[acct]}</Badge>
            {emp.pendingRole && emp.statusChangeEffective && (
              <Badge tone="amber">
                <Clock size={10} className="inline mr-1" />
                როლის ცვლილება მოლოდინში — {ROLE_LABEL[emp.pendingRole]} ეფექტური {emp.statusChangeEffective}
              </Badge>
            )}
          </div>
        </div>
      </div>

      <div className="flex gap-1 mb-4 border-b border-slate-200">
        {([
          ['basic', 'ძირითადი ინფო'],
          ['comp', 'კომპენსაცია'],
          ['tariffs', 'ტარიფები'],
          ['visits', 'ვიზიტების ისტორია'],
          ['payroll', 'ხელფასების ისტორია'],
        ] as [Tab, string][]).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-[2px] ${tab === k ? 'border-teal-700 text-teal-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'basic' && (
        <div className="space-y-4 max-w-3xl">
        <Card className="p-5 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="პ/ნ">
              <Input value={profileDraft.personalNumber} disabled={!canEditThis}
                onChange={e => setProfileDraft(prev => ({ ...prev, personalNumber: e.target.value }))} />
            </Field>
            <Field label="ელფოსტა">
              <Input type="email" value={profileDraft.email} disabled={!canEditThis}
                onChange={e => setProfileDraft(prev => ({ ...prev, email: e.target.value }))} />
            </Field>
            <Field label="სახელი">
              <Input value={profileDraft.firstName} disabled={!canEditThis}
                onChange={e => setProfileDraft(prev => ({ ...prev, firstName: e.target.value }))} />
            </Field>
            <Field label="გვარი">
              <Input value={profileDraft.lastName} disabled={!canEditThis}
                onChange={e => setProfileDraft(prev => ({ ...prev, lastName: e.target.value }))} />
            </Field>
            <Field label="ტელეფონი">
              <Input type="tel" value={profileDraft.phone} disabled={!canEditThis}
                onChange={e => setProfileDraft(prev => ({ ...prev, phone: e.target.value }))} />
            </Field>
            <Field label="როლი">
              <Select value={profileDraft.role} disabled={!canChangeRole(actor.role) || !!emp.pendingRole}
                onChange={e => setProfileDraft(prev => ({ ...prev, role: e.target.value as Role }))}>
                {(Object.keys(ROLE_LABEL) as Role[]).map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </Select>
            </Field>
            <Field label="IBAN">
              <Input value={profileDraft.iban} disabled={!canEditThis}
                onChange={e => setProfileDraft(prev => ({ ...prev, iban: e.target.value }))} />
            </Field>
            <Field label="სტატუსი">
              <Input value={STATUS_LABEL[acct]} disabled />
            </Field>
          </div>
          <div className="pt-2">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={profileDraft.pensionEnrolled}
                disabled={!canEditThis}
                onChange={e => setProfileDraft(prev => ({ ...prev, pensionEnrolled: e.target.checked }))} />
              საპენსიოში ჩართულობა
            </label>
          </div>
          {canEditThis && (
            <div className="flex justify-end pt-2">
              <Button onClick={() => saveProfile()}>შენახვა</Button>
            </div>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between p-5 border-b border-slate-200">
            <div className="text-sm font-medium text-slate-700">დასაქმების ისტორია</div>
            {canEdit(actor.role) && (
              <Button onClick={() => setPeriodModal({ kind: 'new' })}>
                <Plus size={14} /> ახალი პერიოდი
              </Button>
            )}
          </div>
          {periods.length === 0 ? <Empty text="პერიოდი არ მოიძებნა" /> : (
            <Table>
              <thead><tr><Th>მოსვლის თარიღი</Th><Th>წასვლის თარიღი</Th><Th>მიზეზი</Th><Th>კომენტარი</Th><Th>{null}</Th></tr></thead>
              <tbody>
                {periods.map(p => (
                  <tr key={p.id}>
                    <Td className="font-mono text-xs">{p.hireDate}</Td>
                    <Td className="font-mono text-xs">{p.leaveDate ?? <Badge tone="green">მიმდინარე</Badge>}</Td>
                    <Td>{p.leaveReason || '—'}</Td>
                    <Td className="text-xs text-slate-500">{p.comment}</Td>
                    <Td>
                      {canEdit(actor.role) && (
                        <button className="p-1.5 rounded hover:bg-slate-100" onClick={() => setPeriodModal({ kind: 'edit', period: p })}>
                          <Pencil size={14} />
                        </button>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        </div>
      )}

      {tab === 'comp' && (
        <div className="space-y-4 max-w-4xl">
          <Card className="p-5 space-y-3">
            <div className="text-sm font-medium text-slate-700">კომპენსაციის ტიპი</div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={profileDraft.hasFixedSalary}
                disabled={!canEdit(actor.role)}
                onChange={e => setProfileDraft(prev => ({ ...prev, hasFixedSalary: e.target.checked }))} />
              ფიქსირებული ხელფასი
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={profileDraft.hasPerVisit}
                disabled={!canEdit(actor.role)}
                onChange={e => setProfileDraft(prev => ({ ...prev, hasPerVisit: e.target.checked }))} />
              ვიზიტზე დაფუძნებული
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={profileDraft.hasBonus}
                disabled={!canEdit(actor.role)}
                onChange={e => setProfileDraft(prev => ({ ...prev, hasBonus: e.target.checked }))} />
              ბონუსი
            </label>
            {canEdit(actor.role) && (
              <div className="flex justify-end pt-2">
                <Button onClick={() => saveProfile()}>შენახვა</Button>
              </div>
            )}
          </Card>

          <Card>
            <div className="flex items-center justify-between p-4 border-b border-slate-200">
              <div className="font-medium text-slate-700">ფიქსირებული ხელფასის ისტორია</div>
              {canSetFixedSalary(actor.role) && (
                <Button onClick={() => setSalaryModal(true)}><Plus size={14} /> ახალი ფიქსირებული ხელფასი</Button>
              )}
            </div>
            {fsv.length === 0 ? <Empty text="ჩანაწერები არ მოიძებნა" /> : (
              <Table>
                <thead><tr><Th>ძალაშია</Th><Th>ძალა იკარგება</Th><Th>თანხა</Th><Th>კომენტარი</Th><Th>შემქმნელი</Th></tr></thead>
                <tbody>
                  {fsv.map(v => (
                    <tr key={v.id}>
                      <Td className="font-mono text-xs">{v.validFrom}</Td>
                      <Td className="font-mono text-xs">{v.validTo ?? '…'}</Td>
                      <Td className="font-medium">{v.amount.toFixed(2)}</Td>
                      <Td className="text-slate-600">{v.comment || '—'}</Td>
                      <Td className="font-mono text-xs">{v.createdBy ?? '—'}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
      )}

      {tab === 'tariffs' && (
        <Card>
          {empTariffs.length === 0 ? <Empty text="ტარიფი არ მოიძებნა" /> : (
            <Table>
              <thead><tr><Th>პროგრამა</Th><Th>დამფინანსებელი</Th><Th>სტატუსი</Th><Th>ფასი</Th><Th>ძალაშია</Th><Th>ძალა იკარგება</Th></tr></thead>
              <tbody>
                {empTariffs.map((t: Tariff) => (
                  <tr key={t.id}>
                    <Td>{t.programCode}</Td>
                    <Td>{t.funderCode}</Td>
                    <Td>{t.statusCode}</Td>
                    <Td className="font-medium">{t.price.toFixed(2)}</Td>
                    <Td className="font-mono text-xs">{t.validFrom ?? '—'}</Td>
                    <Td className="font-mono text-xs">{t.validTo ?? '…'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      {tab === 'visits' && (
        <Card>
          {visitsHistory.length === 0 ? <Empty text="ჩანაწერი არ მოიძებნა" /> : (
            <Table>
              <thead><tr><Th>თვე</Th><Th>ვიზიტები</Th><Th>ბავშვები</Th><Th>ჯამი</Th></tr></thead>
              <tbody>
                {visitsHistory.map(r => (
                  <tr key={`${r.y}-${r.m}`}>
                    <Td className="font-mono text-xs">{r.y}-{String(r.m).padStart(2, '0')}</Td>
                    <Td>{r.visits}</Td>
                    <Td>{r.children.size}</Td>
                    <Td className="font-medium">{r.amount.toFixed(2)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      {tab === 'payroll' && (
        <Card>
          {payrollHistory.length === 0 ? <Empty text="ხელფასის ჩანაწერი არ მოიძებნა" /> : (
            <Table>
              <thead><tr><Th>თვე</Th><Th>Gross</Th><Th>საპენსიო</Th><Th>საშემოსავლო</Th><Th>Net</Th><Th>ტიპი</Th></tr></thead>
              <tbody>
                {payrollHistory.map(p => (
                  <tr key={p.id}>
                    <Td className="font-mono text-xs">{p.year}-{String(p.month).padStart(2, '0')}</Td>
                    <Td>{p.gross.toFixed(2)}</Td>
                    <Td>{p.pension.toFixed(2)}</Td>
                    <Td>{p.incomeTax.toFixed(2)}</Td>
                    <Td className="font-medium">{p.net.toFixed(2)}</Td>
                    <Td>{p.manual ? <Badge tone="amber">ხელით</Badge> : <Badge tone="slate">ავტო</Badge>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      {roleModal && (
        <RoleChangeModal newRole={roleModal} onClose={() => setRoleModal(null)}
          onConfirm={async () => {
            const eff = firstOfNextMonth();
            await savePatch({ pendingRole: roleModal, statusChangeEffective: eff });
            setRoleModal(null);
          }} />
      )}

      {periodModal && (
        <EmploymentPeriodModal
          kind={periodModal.kind}
          period={periodModal.period}
          employeeId={emp.id}
          actorPn={actor.pn}
          onClose={() => setPeriodModal(null)}
          onSaved={reloadEmploymentPeriods}
        />
      )}

      {salaryModal && (
        <FixedSalaryModal onClose={() => setSalaryModal(false)} onSave={async (data) => {
          try {
            await api.addFixedSalaryVersion({ employeeId: emp.id, ...data }, actor.pn);
            const hist = await api.getFixedSalaryHistory(emp.id);
            setFsv(hist);
            await loadBasics();
            notify('ok', 'დამატებულია');
            setSalaryModal(false);
          } catch (e) {
            notify('err', e instanceof Error ? e.message : 'შეცდომა');
          }
        }} />
      )}

      <ToastBar toast={toast} />
    </div>
  );
}

function EmployeeFormModal({
  title,
  initial,
  submitLabel,
  onClose,
  onSave,
}: {
  title: string;
  initial: EmployeeForm;
  submitLabel: string;
  onClose: () => void;
  onSave: (form: EmployeeForm) => Promise<void>;
}) {
  const [form, setForm] = useState<EmployeeForm>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const update = <K extends keyof EmployeeForm>(key: K, value: EmployeeForm[K]) => {
    setForm(prev => ({ ...prev, [key]: value }));
  };
  const validate = () => {
    if (!form.personalNumber.trim()) return 'პირადი ნომერი სავალდებულოა';
    if (!form.firstName.trim()) return 'სახელი სავალდებულოა';
    if (!form.lastName.trim()) return 'გვარი სავალდებულოა';
    return '';
  };

  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-4">
        {error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="პ/ნ *">
            <Input value={form.personalNumber} onChange={e => update('personalNumber', e.target.value)} />
          </Field>
          <Field label="როლი">
            <Select value={form.role} onChange={e => update('role', e.target.value as Role)}>
              {(Object.keys(ROLE_LABEL) as Role[]).map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </Select>
          </Field>
          <Field label="სახელი *">
            <Input value={form.firstName} onChange={e => update('firstName', e.target.value)} />
          </Field>
          <Field label="გვარი *">
            <Input value={form.lastName} onChange={e => update('lastName', e.target.value)} />
          </Field>
          <Field label="ელფოსტა">
            <Input type="email" value={form.email} onChange={e => update('email', e.target.value)} />
          </Field>
          <Field label="ტელეფონი">
            <Input type="tel" value={form.phone} onChange={e => update('phone', e.target.value)} />
          </Field>
          <Field label="IBAN">
            <Input value={form.iban} onChange={e => update('iban', e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.pensionEnrolled} onChange={e => update('pensionEnrolled', e.target.checked)} />
            საპენსიოში ჩართულობა
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.hasFixedSalary} onChange={e => update('hasFixedSalary', e.target.checked)} />
            ფიქსირებული ხელფასი
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.hasPerVisit} onChange={e => update('hasPerVisit', e.target.checked)} />
            ვიზიტზე დაფუძნებული
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.hasBonus} onChange={e => update('hasBonus', e.target.checked)} />
            ბონუსი
          </label>
        </div>
        <div className="flex gap-2 justify-end pt-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>გაუქმება</Button>
          <Button disabled={busy} onClick={async () => {
            const validation = validate();
            if (validation) return setError(validation);
            setBusy(true);
            setError('');
            try {
              await onSave(form);
            } catch (e) {
              setError(e instanceof Error ? e.message : 'შეცდომა');
            } finally {
              setBusy(false);
            }
          }}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function EmploymentPeriodModal({
  kind,
  period,
  employeeId,
  actorPn,
  onClose,
  onSaved,
}: {
  kind: 'new' | 'edit';
  period?: EmploymentPeriod;
  employeeId: string;
  actorPn: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [hireDate, setHireDate] = useState(period?.hireDate ?? new Date().toISOString().slice(0, 10));
  const [leaveDate, setLeaveDate] = useState(period?.leaveDate ?? '');
  const [leaveReason, setLeaveReason] = useState(period?.leaveReason ?? '');
  const [comment, setComment] = useState(period?.comment ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const validate = () => {
    if (!hireDate) return 'მოსვლის თარიღი სავალდებულოა';
    if (leaveDate && leaveDate <= hireDate) return 'წასვლის თარიღი უნდა იყოს მოსვლის თარიღზე გვიანი';
    return '';
  };

  const submit = async () => {
    const validation = validate();
    if (validation) return setError(validation);

    if (kind === 'new') {
      const existing = await api.getEmploymentPeriods(employeeId);
      const open = existing.find(p => p.leaveDate === null);
      if (open) {
        const closesAt = (() => {
          const d = new Date(`${hireDate}T00:00:00`);
          d.setDate(d.getDate() - 1);
          return d.toISOString().slice(0, 10);
        })();
        if (!confirm(`ეს დახურავს მიმდინარე პერიოდს ${open.hireDate}-დან ${closesAt}-მდე. გავაგრძელო?`)) return;
      }
    }

    setBusy(true);
    setError('');
    try {
      if (kind === 'new') {
        await api.addEmploymentPeriod({
          employeeId,
          hireDate,
          leaveDate: leaveDate || null,
          leaveReason,
          comment: comment.trim(),
        }, actorPn);
      } else if (period) {
        await api.updateEmploymentPeriod(period.id, {
          hireDate,
          leaveDate: leaveDate || null,
          leaveReason,
          comment: comment.trim(),
        }, actorPn);
      }
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'შეცდომა');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={kind === 'new' ? 'ახალი დასაქმების პერიოდი' : 'დასაქმების პერიოდის რედაქტირება'} onClose={onClose}>
      <div className="space-y-3">
        {error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        <Field label="მოსვლის თარიღი *">
          <Input type="date" value={hireDate} onChange={e => setHireDate(e.target.value)} />
        </Field>
        <Field label="წასვლის თარიღი">
          <Input type="date" value={leaveDate} onChange={e => setLeaveDate(e.target.value)} />
        </Field>
        {leaveDate && (
          <Field label="წასვლის მიზეზი">
            <Input value={leaveReason} onChange={e => setLeaveReason(e.target.value)} />
          </Field>
        )}
        <Field label="კომენტარი">
          <textarea
            value={comment}
            onChange={e => setComment(e.target.value)}
            className="w-full min-h-24 px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
          />
        </Field>
        <div className="flex gap-2 justify-end pt-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>გაუქმება</Button>
          <Button disabled={busy} onClick={submit}>{busy ? 'იტვირთება...' : 'შენახვა'}</Button>
        </div>
      </div>
    </Modal>
  );
}

void LeaveModal;

function LeaveModal({ onClose, onSave }: { onClose: () => void; onSave: (date: string) => Promise<void> }) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="წამოსვლის თარიღი" onClose={onClose}>
      <div className="space-y-3">
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-md px-3 py-2 leading-5">
          თანამშრომელს რჩება სრული უფლება წამოსვლის თვის ბოლომდე. შემდეგ 3 თვის განმავლობაში მხოლოდ ნახვის უფლება. 3 თვის შემდეგ — ბათილდება.
        </div>
        <Field label="წამოსვლის თარიღი"><Input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
        <div className="flex gap-2 justify-end pt-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>გაუქმება</Button>
          <Button variant="danger" disabled={busy} onClick={async () => { setBusy(true); await onSave(date); setBusy(false); }}>
            დადასტურება
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function RoleChangeModal({ newRole, onClose, onConfirm }: { newRole: Role; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const effective = firstOfNextMonth();
  return (
    <Modal title="როლის ცვლილება" onClose={onClose}>
      <div className="space-y-3">
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-md px-3 py-2 leading-5">
          როლის ცვლილება მოქმედებს მომდევნო კალენდარული თვის 1 რიცხვიდან. მიმდინარე თვე იხურება ძველი როლით.
        </div>
        <div className="text-sm">ახალი როლი: <span className="font-medium">{ROLE_LABEL[newRole]}</span></div>
        <div className="text-sm">ეფექტური: <span className="font-mono">{effective}</span></div>
        <div className="flex gap-2 justify-end pt-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>გაუქმება</Button>
          <Button disabled={busy} onClick={async () => { setBusy(true); await onConfirm(); setBusy(false); }}>
            დადასტურება
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function FixedSalaryModal({ onClose, onSave }: { onClose: () => void; onSave: (d: { amount: number; validFrom: string; comment: string }) => Promise<void> }) {
  const [amount, setAmount] = useState(0);
  const [validFrom, setValidFrom] = useState(new Date().toISOString().slice(0, 10));
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="ახალი ფიქსირებული ხელფასი" onClose={onClose}>
      <div className="space-y-3">
        <Field label="თანხა"><Input type="number" value={amount} onChange={e => setAmount(+e.target.value)} /></Field>
        <Field label="ძალაშია თარიღიდან"><Input type="date" value={validFrom} onChange={e => setValidFrom(e.target.value)} /></Field>
        <Field label="კომენტარი *"><Input value={comment} onChange={e => setComment(e.target.value)} placeholder="სავალდებულო" /></Field>
        <div className="flex gap-2 justify-end pt-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>გაუქმება</Button>
          <Button disabled={busy || !comment.trim() || amount <= 0}
            onClick={async () => { setBusy(true); await onSave({ amount, validFrom, comment: comment.trim() }); setBusy(false); }}>
            შენახვა
          </Button>
        </div>
      </div>
    </Modal>
  );
}

