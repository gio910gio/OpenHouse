import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { Card, PageHeader, Button, Input, Select, Badge, Table, Th, Td, Empty } from '../ui/primitives';
import type { Employee, Role, FixedSalaryVersion, Tariff } from '../types';
import { Plus, Upload, ArrowLeft, Check, Clock, Pencil, Search } from 'lucide-react';
import * as api from '../lib/api';
import { isSupabaseConfigured } from '../lib/supabase';
import { Modal, Field } from './BasicScreens';

type Toast = { kind: 'ok' | 'err'; text: string } | null;

function effectiveName(e: { firstName?: string; lastName?: string; fullName?: string }): { first: string; last: string } {
  if (e.firstName || e.lastName) return { first: e.firstName ?? '', last: e.lastName ?? '' };
  return api.splitFullName(e.fullName ?? '');
}

const ROLE_LABEL: Record<Role, string> = {
  specialist: 'სპეციალისტი',
  manager: 'მენეჯერი',
  director: 'დირექტორი',
  administrator: 'ადმინისტრატორი',
  admin: 'ადმინი',
};

type AcctStatus = 'active' | 'notice_period' | 'inactive';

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
function canSetLeave(role: Role) {
  return role === 'manager' || role === 'director' || role === 'admin';
}
function canReactivate(role: Role) {
  return role === 'director' || role === 'admin';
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
  const { employees } = useStore();
  const actor = useActor();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'' | Role>('');
  const [statusFilter, setStatusFilter] = useState<'' | AcctStatus>('');
  const [pensionFilter, setPensionFilter] = useState<'' | 'yes' | 'no'>('');

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter(e => {
      const eff = effectiveName(e);
      if (q && !(
        e.personalNumber.toLowerCase().includes(q) ||
        eff.first.toLowerCase().includes(q) ||
        eff.last.toLowerCase().includes(q) ||
        (e.fullName ?? '').toLowerCase().includes(q)
      )) return false;
      if (roleFilter && e.role !== roleFilter) return false;
      const acct = (e.accountStatus ?? (e.active ? 'active' : 'inactive')) as AcctStatus;
      if (statusFilter && acct !== statusFilter) return false;
      if (pensionFilter === 'yes' && !e.pensionEnrolled) return false;
      if (pensionFilter === 'no' && e.pensionEnrolled) return false;
      return true;
    });
  }, [employees, search, roleFilter, statusFilter, pensionFilter]);

  return (
    <div>
      <PageHeader title="თანამშრომლები" subtitle="ბიზნეს-ჩანაწერების მართვა (HR)" actions={
        canEdit(actor.role) ? (
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => alert('Excel-ით ატვირთვა მოგვიანებით დაემატება')}>
              <Upload size={16} /> Excel-ით ატვირთვა
            </Button>
            <Button onClick={() => alert('ახალი თანამშრომლის დამატება — ფორმა მოგვიანებით')}>
              <Plus size={16} /> ახალი თანამშრომელი
            </Button>
          </div>
        ) : undefined
      } />

      <div className="flex flex-wrap gap-2 mb-4 items-center">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="ძიება: პ/ნ, სახელი, გვარი" className="pl-9 w-80" />
        </div>
        <Select value={roleFilter} onChange={e => setRoleFilter(e.target.value as Role | '')}>
          <option value="">ყველა როლი</option>
          {(Object.keys(ROLE_LABEL) as Role[]).map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </Select>
        <Select value={statusFilter} onChange={e => setStatusFilter(e.target.value as AcctStatus | '')}>
          <option value="">ყველა სტატუსი</option>
          <option value="active">აქტიური</option>
          <option value="notice_period">წამოსვლის პერიოდი</option>
          <option value="inactive">არააქტიური</option>
        </Select>
        <Select value={pensionFilter} onChange={e => setPensionFilter(e.target.value as 'yes' | 'no' | '')}>
          <option value="">საპენსიო: ყველა</option>
          <option value="yes">საპენსიო: კი</option>
          <option value="no">საპენსიო: არა</option>
        </Select>
      </div>

      <Card>
        {rows.length === 0 ? <Empty text="მონაცემები არ მოიძებნა" /> : (
          <Table>
            <thead>
              <tr>
                <Th>პირადი ნომერი</Th>
                <Th>სახელი</Th>
                <Th>გვარი</Th>
                <Th>როლი</Th>
                <Th>სტატუსი</Th>
                <Th>დაქირავება</Th>
                <Th>წამოსვლა</Th>
                <Th>საპენსიო</Th>
                <Th>ბანკი</Th>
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
    </div>
  );
}

type Tab = 'basic' | 'comp' | 'tariffs' | 'visits' | 'payroll';

function EmployeeCard({ id, onBack }: { id: string; onBack: () => void }) {
  const {
    employees, tariffs, reports, payroll, loadBasics,
    upsertEmployee, addAudit,
    employmentPeriods, closeEmploymentPeriod, openEmploymentPeriod,
  } = useStore();
  const actor = useActor();
  const emp = employees.find(e => e.id === id);
  const [tab, setTab] = useState<Tab>('basic');
  const [toast, setToast] = useState<Toast>(null);
  const [leaveModal, setLeaveModal] = useState(false);
  const [roleModal, setRoleModal] = useState<Role | null>(null);
  const [salaryModal, setSalaryModal] = useState(false);
  const [fsv, setFsv] = useState<FixedSalaryVersion[]>([]);

  const notify = (kind: 'ok' | 'err', text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  useEffect(() => {
    if (emp) api.getFixedSalaryHistory(emp.id).then(setFsv).catch(() => setFsv([]));
  }, [emp?.id, emp]);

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

  // Persist an HR change. Updates the local store immediately (so demo mode works
  // and acts as an optimistic update in connected mode), records a local audit
  // entry, and best-effort persists to Supabase if the project is configured.
  // The same employee record is mutated — no new employee is ever created, so
  // the original id and historical relations are preserved.
  const persistHrChange = async (
    patch: Parameters<typeof api.updateEmployeeHr>[1],
    derived: Partial<typeof emp>,
    action: string,
    details: Record<string, unknown> = {},
  ) => {
    upsertEmployee({ ...emp, ...derived });
    addAudit({ actorPn: actor.pn, action, entity: 'employees', entityId: emp.id, details });
    if (!isSupabaseConfigured) return;
    try {
      await api.updateEmployeeHr(emp.id, patch, actor.pn);
      await loadBasics();
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    }
  };

  const reactivate = async () => {
    if (!canReactivate(actor.role)) return;
    if (!confirm('გნებავთ ხელახლა გააქტიუროთ თანამშრომელი?')) return;
    const today = new Date().toISOString().slice(0, 10);
    await persistHrChange(
      { leaveDate: null, accountStatus: 'active', pendingRole: null, statusChangeEffective: null },
      {
        leaveDate: null,
        accountStatus: 'active',
        pendingRole: null,
        statusChangeEffective: null,
        status: 'active',
        active: true,
      },
      'reactivate',
      {
        previousAccountStatus: emp.accountStatus ?? null,
        previousLeaveDate: emp.leaveDate ?? null,
        newPeriodStart: today,
      },
    );
    // ახალი ღია პერიოდი იგივე employee_id-ით; ახალი employee არ იქმნება
    openEmploymentPeriod(emp.id, today);
    notify(
      'ok',
      'თანამშრომელი ხელახლა გააქტიურდა იგივე ID-ით. ისტორიული მონაცემები შენარჩუნებულია; არააქტიური პერიოდის ჩანაწერები მისთვის არ ჩანს.',
    );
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
        <div className="flex items-center gap-2">
          {acct === 'active' && canSetLeave(actor.role) && (
            <Button variant="secondary" onClick={() => setLeaveModal(true)}>წამოსვლის თარიღი</Button>
          )}
          {acct !== 'active' && canReactivate(actor.role) && (
            <Button onClick={reactivate}>ხელახალი გააქტიურება</Button>
          )}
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
            <Field label="პ/ნ"><Input value={emp.personalNumber} disabled /></Field>
            <Field label="ელფოსტა">
              <Input value={emp.email ?? ''} onChange={e => savePatch({} as never)} disabled />
            </Field>
            <Field label="სახელი"><Input value={emp.firstName || empEff.first} disabled /></Field>
            <Field label="გვარი"><Input value={emp.lastName || empEff.last} disabled /></Field>
            <Field label="ტელეფონი"><Input value={emp.phone ?? ''} disabled /></Field>
            <Field label="როლი">
              <Select value={emp.role} disabled={!canChangeRole(actor.role) || !!emp.pendingRole}
                onChange={e => {
                  const newRole = e.target.value as Role;
                  if (newRole !== emp.role) setRoleModal(newRole);
                }}>
                {(Object.keys(ROLE_LABEL) as Role[]).map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </Select>
            </Field>
            <Field label="დაქირავების თარიღი">
              <Input type="date" value={emp.hireDate ?? ''} disabled={!canEditThis}
                onChange={e => savePatch({ hireDate: e.target.value || null })} />
            </Field>
            <Field label="წამოსვლის თარიღი">
              <Input type="date" value={emp.leaveDate ?? ''} disabled />
            </Field>
            <Field label="IBAN">
              <Input value={emp.iban ?? ''} disabled={!canEditThis}
                onChange={e => savePatch({ iban: e.target.value || null })} />
            </Field>
            <Field label="სტატუსი">
              <Input value={STATUS_LABEL[acct]} disabled />
            </Field>
          </div>
          <div className="pt-2">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!emp.pensionEnrolled}
                disabled={!canEditThis}
                onChange={e => savePatch({ pensionEnrolled: e.target.checked })} />
              საპენსიოში ჩართულობა
            </label>
          </div>
        </Card>

        <Card>
          <div className="px-5 py-3 border-b border-slate-200 font-medium text-slate-700">
            მუშაობის პერიოდები
          </div>
          {(() => {
            const periods = employmentPeriods
              .filter(p => p.employeeId === emp.id)
              .slice()
              .sort((a, b) => (a.startDate < b.startDate ? 1 : -1));
            if (periods.length === 0) return <Empty text="პერიოდი არ მოიძებნა" />;
            return (
              <Table>
                <thead><tr><Th>დაწყება</Th><Th>დასრულება</Th><Th>სტატუსი</Th><Th>დახურა</Th><Th>მიზეზი</Th></tr></thead>
                <tbody>
                  {periods.map(p => (
                    <tr key={p.id}>
                      <Td className="font-mono text-xs">{p.startDate}</Td>
                      <Td className="font-mono text-xs">{p.endDate ?? '…'}</Td>
                      <Td>
                        {p.endDate === null
                          ? <Badge tone="green">მიმდინარე</Badge>
                          : <Badge tone="slate">დახურული</Badge>}
                      </Td>
                      <Td className="font-mono text-xs">{p.closedBy ?? '—'}</Td>
                      <Td className="text-slate-600">{p.reason ?? '—'}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            );
          })()}
        </Card>
        </div>
      )}

      {tab === 'comp' && (
        <div className="space-y-4 max-w-4xl">
          <Card className="p-5 space-y-3">
            <div className="text-sm font-medium text-slate-700">კომპენსაციის ტიპი</div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!emp.hasFixedSalary}
                disabled={!canEdit(actor.role)}
                onChange={e => savePatch({ hasFixedSalary: e.target.checked })} />
              ფიქსირებული ხელფასი
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={emp.hasPerVisit !== false}
                disabled={!canEdit(actor.role)}
                onChange={e => savePatch({ hasPerVisit: e.target.checked })} />
              ვიზიტზე დაფუძნებული
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!emp.hasBonus}
                disabled={!canEdit(actor.role)}
                onChange={e => savePatch({ hasBonus: e.target.checked })} />
              ბონუსი
            </label>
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

      {leaveModal && (
        <LeaveModal onClose={() => setLeaveModal(false)} onSave={async (date) => {
          await persistHrChange(
            { leaveDate: date, accountStatus: 'notice_period' },
            { leaveDate: date, accountStatus: 'notice_period' },
            'set_leave_date',
            { leaveDate: date },
          );
          // მიმდინარე ღია პერიოდი იხურება იმავე leave date-ით
          closeEmploymentPeriod(emp.id, date, actor.pn);
          notify('ok', 'წამოსვლის თარიღი დაფიქსირდა და მიმდინარე პერიოდი დაიხურა');
          setLeaveModal(false);
        }} />
      )}

      {roleModal && (
        <RoleChangeModal newRole={roleModal} onClose={() => setRoleModal(null)}
          onConfirm={async () => {
            const eff = firstOfNextMonth();
            await savePatch({ pendingRole: roleModal, statusChangeEffective: eff });
            setRoleModal(null);
          }} />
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

