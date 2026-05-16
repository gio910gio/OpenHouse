import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { useT, useLang, Lang } from '../i18n';
import { Card, PageHeader, Button, Input, Select, Badge, Table, Th, Td, Empty } from '../ui/primitives';
import type { Role, RefItem, Tariff, Employee, Child } from '../types';
import { Plus, Trash2, Check, Pencil, Lock, Unlock, Mail, Search, ChevronUp, ChevronDown, Eye, Upload, FileDown, AlertTriangle } from 'lucide-react';
import * as api from '../lib/api';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  parseChildrenExcel, applyChildrenUpsert, downloadChildrenTemplate,
  type ParsedChildRow, type ParseError,
} from '../lib/excel';

function effectiveName(e: { firstName?: string; lastName?: string; fullName?: string }): { first: string; last: string } {
  if (e.firstName || e.lastName) return { first: e.firstName ?? '', last: e.lastName ?? '' };
  return api.splitFullName(e.fullName ?? '');
}

type Toast = { kind: 'ok' | 'err'; text: string } | null;

function useActor() {
  const { currentUserPn, employees } = useStore();
  const user = employees.find(e => e.personalNumber === currentUserPn);
  return { pn: currentUserPn ?? '', role: (user?.role ?? 'specialist') as Role };
}

function ToastBar({ toast }: { toast: Toast }) {
  if (!toast) return null;
  const cls = toast.kind === 'ok' ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'bg-red-50 border-red-300 text-red-800';
  return (
    <div className={`fixed bottom-4 right-4 z-[60] px-4 py-2 rounded-md border text-sm shadow-lg ${cls}`}>{toast.text}</div>
  );
}

const ROLE_LABEL_KA: Record<Role, string> = {
  specialist: 'სპეციალისტი',
  manager: 'მენეჯერი',
  director: 'დირექტორი',
  administrator: 'ადმინისტრატორი',
  admin: 'ადმინი',
};

const STATUS_LABEL_KA: Record<'active' | 'inactive' | 'blocked', string> = {
  active: 'აქტიური', inactive: 'არააქტიური', blocked: 'დაბლოკილი',
};

function allowedRoles(actorRole: Role): Role[] {
  if (actorRole === 'admin') return ['specialist', 'administrator', 'manager', 'director', 'admin'];
  if (actorRole === 'director') return ['specialist', 'administrator', 'manager'];
  if (actorRole === 'manager') return ['specialist', 'administrator'];
  return [];
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type EmployeeDraft = Employee & { _new?: boolean };
type EmpErrors = Partial<Record<'personalNumber' | 'firstName' | 'lastName' | 'email' | 'phone' | 'role', string>>;

export function Employees() {
  const { employees, loadBasics } = useStore();
  const actor = useActor();

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'' | Role>('');
  const [statusFilter, setStatusFilter] = useState<'' | 'active' | 'inactive' | 'blocked'>('');
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<'personalNumber' | 'firstName' | 'lastName' | 'email' | 'role' | 'status' | 'lastLoginAt'>('personalNumber');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [editing, setEditing] = useState<EmployeeDraft | null>(null);
  const [errors, setErrors] = useState<EmpErrors>({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  const notify = (kind: 'ok' | 'err', text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  const canCreate = allowedRoles(actor.role).length > 0;
  const isAdmin = actor.role === 'admin';

  const filtered = (() => {
    const q = search.trim().toLowerCase();
    let rows = employees.filter(e => {
      const eff = effectiveName(e);
      if (q && !(
        e.personalNumber.toLowerCase().includes(q) ||
        eff.first.toLowerCase().includes(q) ||
        eff.last.toLowerCase().includes(q) ||
        (e.fullName ?? '').toLowerCase().includes(q) ||
        (e.email ?? '').toLowerCase().includes(q)
      )) return false;
      if (roleFilter && e.role !== roleFilter) return false;
      if (statusFilter && (e.status ?? 'active') !== statusFilter) return false;
      return true;
    });
    rows = [...rows].sort((a, b) => {
      const pick = (e: typeof a): string => {
        if (sortBy === 'firstName') return effectiveName(e).first;
        if (sortBy === 'lastName') return effectiveName(e).last;
        return String((e as unknown as Record<string, unknown>)[sortBy] ?? '');
      };
      const av = pick(a).toLowerCase();
      const bv = pick(b).toLowerCase();
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return rows;
  })();

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = filtered.slice((page - 1) * pageSize, page * pageSize);

  const toggleSort = (key: typeof sortBy) => {
    if (sortBy === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortBy(key); setSortDir('asc'); }
  };

  const openCreate = () => {
    setErrors({});
    const roles = allowedRoles(actor.role);
    setEditing({
      id: '', personalNumber: '', fullName: '', firstName: '', lastName: '',
      email: '', phone: '', language: 'ka', status: 'active',
      role: (roles[0] ?? 'specialist') as Role, active: true, mustChangePassword: true, _new: true,
    });
  };

  const openEdit = (e: Employee) => {
    setErrors({});
    const eff = effectiveName(e);
    setEditing({
      ...e,
      firstName: e.firstName || eff.first,
      lastName: e.lastName || eff.last,
      _new: false,
    });
  };

  const validate = async (d: EmployeeDraft): Promise<EmpErrors> => {
    const errs: EmpErrors = {};
    if (!/^\d{11}$/.test(d.personalNumber)) errs.personalNumber = 'პირადი ნომერი უნდა შედგებოდეს 11 ციფრისგან';
    if (!d.firstName || d.firstName.length > 100) errs.firstName = 'სავალდებულო, მაქს. 100 სიმბოლო';
    if (!d.lastName || d.lastName.length > 100) errs.lastName = 'სავალდებულო, მაქს. 100 სიმბოლო';
    if (!d.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) errs.email = 'ელფოსტის ფორმატი არასწორია';
    if (d.phone && !/^[\d+\-\s()]{5,20}$/.test(d.phone)) errs.phone = 'ტელეფონის ფორმატი არასწორია';
    if (!allowedRoles(actor.role).includes(d.role)) errs.role = 'აკრძალული როლი';
    if (!errs.personalNumber) {
      const uniq = await api.isPnUnique(d.personalNumber, d._new ? undefined : d.id);
      if (!uniq) errs.personalNumber = 'ასეთი პირადი ნომერი უკვე არსებობს';
    }
    if (!errs.email && d.email) {
      const uniq = await api.isEmailUnique(d.email, d._new ? undefined : d.id);
      if (!uniq) errs.email = 'ასეთი ელფოსტა უკვე არსებობს';
    }
    return errs;
  };

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      const errs = await validate(editing);
      setErrors(errs);
      if (Object.keys(errs).length > 0) { setBusy(false); return; }
      const composed = `${editing.firstName ?? ''} ${editing.lastName ?? ''}`.trim();
      const payload = { ...editing, fullName: composed || editing.fullName };
      if (editing._new) await api.createEmployee(payload, actor.pn);
      else await api.updateEmployee(payload, actor.pn);
      await loadBasics();
      notify('ok', 'შენახულია');
      setEditing(null);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    } finally { setBusy(false); }
  };

  const toggleBlock = async (e: Employee) => {
    const blocked = (e.status ?? 'active') === 'blocked';
    const action = blocked ? 'განბლოკვა' : 'დაბლოკვა';
    if (!confirm(`დარწმუნებული ხართ რომ გსურთ ${action}?`)) return;
    try {
      await api.toggleEmployeeBlock(e.id, !blocked, actor.pn);
      await loadBasics();
      notify('ok', blocked ? 'განბლოკილია' : 'დაბლოკილია');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'შეცდომა');
    }
  };

  const resend = async (e: Employee) => {
    try {
      await api.resendTempPassword(e.id, actor.pn);
      notify('ok', 'დროებითი პაროლი გაიგზავნა');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'შეცდომა');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    if (!deleteReason.trim()) { notify('err', 'მიუთითეთ წაშლის მიზეზი'); return; }
    try {
      await api.softDeleteEmployee(deleteTarget.id, deleteReason.trim(), actor.pn);
      await loadBasics();
      notify('ok', 'წაშლილია');
      setDeleteTarget(null);
      setDeleteReason('');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'შეცდომა');
    }
  };

  const sortIcon = (key: typeof sortBy) => sortBy !== key ? null : (sortDir === 'asc' ? <ChevronUp size={12} className="inline ml-1" /> : <ChevronDown size={12} className="inline ml-1" />);

  return (
    <div>
      <PageHeader title="მომხმარებლების მართვა" actions={canCreate ? (
        <Button onClick={openCreate}><Plus size={16} /> ახალი მომხმარებელი</Button>
      ) : undefined} />

      <div className="flex flex-wrap gap-2 mb-4 items-center">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="ძიება: პ/ნ, სახელი, გვარი, ელფოსტა" className="pl-9 w-80" />
        </div>
        <Select value={roleFilter} onChange={e => { setRoleFilter(e.target.value as Role | ''); setPage(1); }}>
          <option value="">ყველა როლი</option>
          {(['specialist','administrator','manager','director','admin'] as Role[]).map(r => (
            <option key={r} value={r}>{ROLE_LABEL_KA[r]}</option>
          ))}
        </Select>
        <Select value={statusFilter} onChange={e => { setStatusFilter(e.target.value as typeof statusFilter); setPage(1); }}>
          <option value="">ყველა სტატუსი</option>
          <option value="active">აქტიური</option>
          <option value="inactive">არააქტიური</option>
          <option value="blocked">დაბლოკილი</option>
        </Select>
        <div className="ml-auto flex items-center gap-2 text-sm text-slate-600">
          <span>გვერდზე</span>
          <Select value={pageSize} onChange={e => { setPageSize(+e.target.value); setPage(1); }}>
            <option value={10}>10</option><option value={25}>25</option><option value={50}>50</option>
          </Select>
        </div>
      </div>

      <Card>
        {filtered.length === 0 ? <Empty text="მონაცემები არ მოიძებნა" /> : (
          <Table>
            <thead>
              <tr>
                <Th><span className="cursor-pointer select-none" onClick={() => toggleSort('personalNumber')}>პირადი ნომერი{sortIcon('personalNumber')}</span></Th>
                <Th><span className="cursor-pointer select-none" onClick={() => toggleSort('firstName')}>სახელი{sortIcon('firstName')}</span></Th>
                <Th><span className="cursor-pointer select-none" onClick={() => toggleSort('lastName')}>გვარი{sortIcon('lastName')}</span></Th>
                <Th><span className="cursor-pointer select-none" onClick={() => toggleSort('email')}>ელფოსტა{sortIcon('email')}</span></Th>
                <Th>ტელეფონი</Th>
                <Th><span className="cursor-pointer select-none" onClick={() => toggleSort('role')}>როლი{sortIcon('role')}</span></Th>
                <Th><span className="cursor-pointer select-none" onClick={() => toggleSort('status')}>სტატუსი{sortIcon('status')}</span></Th>
                <Th><span className="cursor-pointer select-none" onClick={() => toggleSort('lastLoginAt')}>ბოლო შესვლა{sortIcon('lastLoginAt')}</span></Th>
                <Th>მოქმედებები</Th>
              </tr>
            </thead>
            <tbody>
              {current.map(e => {
                const status = e.status ?? (e.active ? 'active' : 'inactive');
                const isBlocked = status === 'blocked' || (e.failedLoginAttempts ?? 0) >= 5;
                const eff = effectiveName(e);
                return (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <Td className="font-mono text-xs">{e.personalNumber}</Td>
                    <Td>{e.firstName || eff.first || '—'}</Td>
                    <Td>{e.lastName || eff.last || '—'}</Td>
                    <Td className="text-slate-700">{e.email || '—'}</Td>
                    <Td className="text-slate-700">{e.phone || '—'}</Td>
                    <Td><Badge tone="teal">{ROLE_LABEL_KA[e.role]}</Badge></Td>
                    <Td>
                      <div className="inline-flex items-center gap-1">
                        <Badge tone={status === 'active' ? 'green' : status === 'blocked' ? 'red' : 'slate'}>{STATUS_LABEL_KA[status]}</Badge>
                        {isBlocked && <Lock size={12} className="text-red-600" />}
                      </div>
                    </Td>
                    <Td className="font-mono text-xs">{formatDateTime(e.lastLoginAt)}</Td>
                    <Td>
                      <div className="flex items-center gap-1">
                        <button title="რედაქტირება" className="p-1.5 rounded hover:bg-slate-100 text-slate-700" onClick={() => openEdit(e)}><Pencil size={14} /></button>
                        <button title={status === 'blocked' ? 'განბლოკვა' : 'დაბლოკვა'} className="p-1.5 rounded hover:bg-slate-100 text-slate-700" onClick={() => toggleBlock(e)}>
                          {status === 'blocked' ? <Unlock size={14} /> : <Lock size={14} />}
                        </button>
                        <button title="დროებითი პაროლის ხელახლა გაგზავნა" className="p-1.5 rounded hover:bg-slate-100 text-slate-700" onClick={() => resend(e)}><Mail size={14} /></button>
                        {isAdmin && (
                          <button title="წაშლა" className="p-1.5 rounded hover:bg-red-50 text-red-600" onClick={() => { setDeleteTarget(e); setDeleteReason(''); }}><Trash2 size={14} /></button>
                        )}
                      </div>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {filtered.length > 0 && (
          <div className="flex items-center justify-between px-4 py-3 text-sm text-slate-600">
            <div>სულ: {filtered.length}</div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>უკან</Button>
              <span>გვერდი {page} / {totalPages}</span>
              <Button variant="secondary" onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}>შემდეგი</Button>
            </div>
          </div>
        )}
      </Card>

      {editing && (
        <Modal title={editing._new ? 'ახალი მომხმარებელი' : 'მომხმარებლის რედაქტირება'} onClose={() => setEditing(null)}>
          <div className="space-y-3">
            {editing._new && (
              <div className="bg-teal-50 border border-teal-200 text-teal-800 text-xs rounded-md px-3 py-2">
                დროებითი პაროლი ავტომატურად დაგენერირდება და გაიგზავნება მითითებულ ელფოსტაზე.
              </div>
            )}
            <Field label="პირადი ნომერი *">
              <Input inputMode="numeric" maxLength={11} value={editing.personalNumber}
                onChange={e => setEditing({ ...editing, personalNumber: e.target.value.replace(/\D/g, '').slice(0, 11) })} />
              {errors.personalNumber && <div className="text-xs text-red-600 mt-1">{errors.personalNumber}</div>}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="სახელი *">
                <Input maxLength={100} value={editing.firstName ?? ''} onChange={e => setEditing({ ...editing, firstName: e.target.value })} />
                {errors.firstName && <div className="text-xs text-red-600 mt-1">{errors.firstName}</div>}
              </Field>
              <Field label="გვარი *">
                <Input maxLength={100} value={editing.lastName ?? ''} onChange={e => setEditing({ ...editing, lastName: e.target.value })} />
                {errors.lastName && <div className="text-xs text-red-600 mt-1">{errors.lastName}</div>}
              </Field>
            </div>
            <Field label="ელფოსტა *">
              <Input type="email" value={editing.email ?? ''} onChange={e => setEditing({ ...editing, email: e.target.value })} />
              {errors.email && <div className="text-xs text-red-600 mt-1">{errors.email}</div>}
            </Field>
            <Field label="ტელეფონი">
              <Input value={editing.phone ?? ''} onChange={e => setEditing({ ...editing, phone: e.target.value })} />
              {errors.phone && <div className="text-xs text-red-600 mt-1">{errors.phone}</div>}
            </Field>
            <Field label="როლი *">
              <Select value={editing.role} onChange={e => setEditing({ ...editing, role: e.target.value as Role })}>
                {allowedRoles(actor.role).map(r => (
                  <option key={r} value={r}>{ROLE_LABEL_KA[r]}</option>
                ))}
              </Select>
              {errors.role && <div className="text-xs text-red-600 mt-1">{errors.role}</div>}
            </Field>
            <Field label="ენა">
              <Select value={editing.language ?? 'ka'} onChange={e => setEditing({ ...editing, language: e.target.value as 'ka' | 'en' })}>
                <option value="ka">ქართული</option>
                <option value="en">English</option>
              </Select>
            </Field>
            {!editing._new && (
              <Field label="სტატუსი">
                <Select value={editing.status ?? 'active'} onChange={e => setEditing({ ...editing, status: e.target.value as 'active' | 'inactive' | 'blocked' })}>
                  <option value="active">აქტიური</option>
                  <option value="inactive">არააქტიური</option>
                  <option value="blocked">დაბლოკილი</option>
                </Select>
              </Field>
            )}
            <div className="flex gap-2 pt-2 justify-end">
              <Button variant="secondary" onClick={() => setEditing(null)} disabled={busy}>გაუქმება</Button>
              <Button onClick={save} disabled={busy}>{busy ? 'იტვირთება...' : 'შენახვა'}</Button>
            </div>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal title="მომხმარებლის წაშლა" onClose={() => setDeleteTarget(null)}>
          <div className="space-y-3">
            <div className="text-sm text-slate-700">დარწმუნებული ხართ რომ გსურთ წაშალოთ <span className="font-medium">{deleteTarget.firstName} {deleteTarget.lastName}</span>?</div>
            <Field label="წაშლის მიზეზი *">
              <Input value={deleteReason} onChange={e => setDeleteReason(e.target.value)} placeholder="მიუთითეთ მიზეზი" />
            </Field>
            <div className="flex gap-2 pt-2 justify-end">
              <Button variant="secondary" onClick={() => setDeleteTarget(null)}>გაუქმება</Button>
              <Button variant="danger" onClick={confirmDelete}><Trash2 size={14} /> წაშლა</Button>
            </div>
          </div>
        </Modal>
      )}

      <ToastBar toast={toast} />
    </div>
  );
}

type ChildDraft = Child & { _new?: boolean };
type ChildErrors = Partial<Record<'personalNumber' | 'firstName' | 'lastName' | 'birthDate' | 'phone', string>>;
type ChildStatus = 'active' | 'inactive' | 'closed';

function computeChildStatus(c: Child): ChildStatus {
  return c.computedStatus ?? (c.active ? 'active' : 'inactive');
}
function childAge(birthDate?: string): number | null {
  if (!birthDate) return null;
  const dt = new Date(birthDate);
  if (isNaN(dt.getTime())) return null;
  const diff = Date.now() - dt.getTime();
  return Math.floor(diff / (365.25 * 24 * 3600 * 1000));
}
function daysSince(d?: string | null): number | null {
  if (!d) return null;
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return null;
  return Math.floor((Date.now() - dt.getTime()) / (24 * 3600 * 1000));
}
// Pretty-prints "+995 5XX XX XX XX" from any digit input
function formatPhone(p?: string): string {
  if (!p) return '';
  const digits = p.replace(/\D/g, '');
  const tail = digits.startsWith('995') ? digits.slice(3) : digits;
  if (tail.length === 0) return p;
  const parts = [tail.slice(0, 3), tail.slice(3, 5), tail.slice(5, 7), tail.slice(7, 9)].filter(Boolean);
  return `+995 ${parts.join(' ')}`.trim();
}
function childName(c: Child): { first: string; last: string; full: string } {
  const first = c.firstName ?? '';
  const last = c.lastName ?? '';
  if (first || last) return { first, last, full: `${first} ${last}`.trim() };
  const sp = api.splitFullName(c.fullName ?? '');
  return { first: sp.first, last: sp.last, full: c.fullName ?? '' };
}
function statusBadge(s: ChildStatus): React.ReactNode {
  if (s === 'active') return <Badge tone="green">აქტიური</Badge>;
  if (s === 'inactive') return <Badge tone="slate">არააქტიური</Badge>;
  return <Badge tone="violet">დახურული</Badge>;
}

// ----- Children Excel upload modal (UPSERT) ----------------------------------
function ChildrenExcelModal({
  existing, onApply, onClose,
}: {
  existing: Child[];
  onApply: (merged: Child[], added: number, updated: number) => void;
  onClose: () => void;
}) {
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState<ParsedChildRow[]>([]);
  const [errors, setErrors] = useState<ParseError[]>([]);
  const [busy, setBusy] = useState(false);

  const existingPns = new Set(existing.map(c => c.personalNumber));
  const wouldAdd = parsed.filter(p => !existingPns.has(p.personalNumber)).length;
  const wouldUpdate = parsed.length - wouldAdd;

  const onFile = async (file: File) => {
    setFileName(file.name);
    setParsing(true);
    setErrors([]);
    setParsed([]);
    try {
      const r = await parseChildrenExcel(file);
      setParsed(r.rows);
      setErrors(r.errors);
    } catch (e) {
      setErrors([{ row: 0, message: e instanceof Error ? e.message : 'ფაილის წაკითხვის შეცდომა' }]);
    } finally {
      setParsing(false);
    }
  };

  const apply = () => {
    setBusy(true);
    try {
      const { merged, added, updated } = applyChildrenUpsert(existing, parsed);
      onApply(merged, added, updated);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Excel ატვირთვა — ბავშვები (UPSERT)" onClose={onClose}>
      <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
        <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-xs text-slate-700 leading-relaxed">
          <div className="font-medium mb-1">UPSERT წესი:</div>
          <ul className="list-disc list-inside space-y-0.5">
            <li>შედარება <span className="font-mono">personal_number</span>-ით</li>
            <li>ახალი → ემატება, არსებული → ნახლდება</li>
            <li><strong>ცარიელი უჯრები იგნორდება</strong> — ძველი მონაცემი რჩება</li>
            <li>ძველი ჩანაწერები არ იშლება Excel-ში არყოფნისთვის</li>
          </ul>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={downloadChildrenTemplate}>
            <FileDown size={14} /> შაბლონის ჩამოტვირთვა
          </Button>
          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium bg-teal-700 text-white hover:bg-teal-800 cursor-pointer">
            <Upload size={14} /> ფაილის არჩევა
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
          </label>
          {fileName && <span className="text-xs text-slate-600 self-center">{fileName}</span>}
        </div>

        {parsing && <div className="text-sm text-slate-500">იტვირთება...</div>}

        {!parsing && (parsed.length > 0 || errors.length > 0) && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-emerald-50 border border-emerald-200 rounded-md py-2">
                <div className="text-lg font-semibold text-emerald-700">➕ {wouldAdd}</div>
                <div className="text-xs text-emerald-700">დაემატება</div>
              </div>
              <div className="bg-blue-50 border border-blue-200 rounded-md py-2">
                <div className="text-lg font-semibold text-blue-700">🔄 {wouldUpdate}</div>
                <div className="text-xs text-blue-700">განახლდება</div>
              </div>
              <div className="bg-red-50 border border-red-200 rounded-md py-2">
                <div className="text-lg font-semibold text-red-700">⚠️ {errors.length}</div>
                <div className="text-xs text-red-700">შეცდომა</div>
              </div>
            </div>

            {errors.length > 0 && (
              <div className="border border-red-200 rounded-md max-h-48 overflow-y-auto">
                <div className="px-3 py-2 bg-red-50 text-xs font-medium text-red-800 border-b border-red-200 flex items-center gap-1">
                  <AlertTriangle size={12} /> შეცდომები
                </div>
                <table className="w-full text-xs">
                  <tbody>
                    {errors.map((e, i) => (
                      <tr key={i} className="border-b border-red-100 last:border-0">
                        <td className="px-3 py-1 font-mono text-red-700 w-16">row {e.row}</td>
                        <td className="px-3 py-1 text-red-700">{e.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {parsed.length > 0 && (
              <div className="border border-slate-200 rounded-md max-h-56 overflow-y-auto">
                <div className="px-3 py-2 bg-slate-50 text-xs font-medium text-slate-700 border-b border-slate-200">
                  გადახედვა (პირველი {Math.min(parsed.length, 10)} ჩანაწერი)
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50">
                      <th className="px-3 py-1 text-left font-medium">პ/ნ</th>
                      <th className="px-3 py-1 text-left font-medium">სახელი გვარი</th>
                      <th className="px-3 py-1 text-left font-medium">ტელ.</th>
                      <th className="px-3 py-1 text-left font-medium">სტატუსი</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.slice(0, 10).map(p => {
                      const exists = existingPns.has(p.personalNumber);
                      return (
                        <tr key={p.rowNumber} className="border-b border-slate-100 last:border-0">
                          <td className="px-3 py-1 font-mono">{p.personalNumber}</td>
                          <td className="px-3 py-1">{`${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() || '—'}</td>
                          <td className="px-3 py-1">{p.phone ?? '—'}</td>
                          <td className="px-3 py-1">
                            {exists
                              ? <Badge tone="blue">🔄 განახლება</Badge>
                              : <Badge tone="green">➕ ახალი</Badge>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="flex gap-2 pt-2 justify-end border-t border-slate-100">
          <Button variant="secondary" onClick={onClose} disabled={busy}>გაუქმება</Button>
          <Button onClick={apply} disabled={busy || parsing || parsed.length === 0}>
            {busy ? 'მუშავდება...' : `დადასტურება (${parsed.length})`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function Children() {
  const t = useT();
  const { children, loadBasics, upsertChild, setChildren } = useStore();
  const actor = useActor();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | ChildStatus>('');
  const [ageMin, setAgeMin] = useState('');
  const [ageMax, setAgeMax] = useState('');
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<'personalNumber' | 'fullName' | 'birthDate' | 'lastVisitDate' | 'status'>('personalNumber');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [editing, setEditing] = useState<ChildDraft | null>(null);
  const [viewing, setViewing] = useState<Child | null>(null);
  const [errors, setErrors] = useState<ChildErrors>({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [deleteTarget, setDeleteTarget] = useState<Child | null>(null);
  const [excelOpen, setExcelOpen] = useState(false);

  const notify = (kind: 'ok' | 'err', text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  const canManage = api.canManageReference(actor.role);
  const canDelete = api.canDelete(actor.role);

  const filtered = (() => {
    const q = search.trim().toLowerCase();
    const ageMinNum = ageMin === '' ? null : Number(ageMin);
    const ageMaxNum = ageMax === '' ? null : Number(ageMax);
    let rows = children.filter(c => {
      const nm = childName(c);
      if (q) {
        const phoneDigits = (c.phone ?? '').replace(/\D/g, '');
        const parent = (c.parentName ?? '').toLowerCase();
        const hit =
          c.personalNumber.toLowerCase().includes(q) ||
          nm.first.toLowerCase().includes(q) ||
          nm.last.toLowerCase().includes(q) ||
          nm.full.toLowerCase().includes(q) ||
          phoneDigits.includes(q.replace(/\D/g, '')) ||
          parent.includes(q);
        if (!hit) return false;
      }
      if (statusFilter && computeChildStatus(c) !== statusFilter) return false;
      const age = childAge(c.birthDate);
      if (ageMinNum !== null && (age === null || age < ageMinNum)) return false;
      if (ageMaxNum !== null && (age === null || age > ageMaxNum)) return false;
      return true;
    });
    rows = [...rows].sort((a, b) => {
      const pick = (c: Child): string => {
        if (sortBy === 'fullName') return childName(c).full.toLowerCase();
        if (sortBy === 'status') return computeChildStatus(c);
        if (sortBy === 'lastVisitDate') return c.lastVisitDate ?? '';
        if (sortBy === 'birthDate') return c.birthDate ?? '';
        return c.personalNumber;
      };
      const av = pick(a);
      const bv = pick(b);
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return rows;
  })();

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = filtered.slice((page - 1) * pageSize, page * pageSize);

  const toggleSort = (key: typeof sortBy) => {
    if (sortBy === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortBy(key); setSortDir('asc'); }
  };

  const openCreate = () => {
    setErrors({});
    setEditing({
      id: '', personalNumber: '', fullName: '',
      firstName: '', lastName: '', birthDate: '',
      parentName: '', phone: '+995 ', address: '', note: '',
      lastVisitDate: null, isForeigner: false,
      computedStatus: 'active', active: true, _new: true,
    });
  };

  const openEdit = (c: Child) => {
    setErrors({});
    const nm = childName(c);
    setEditing({
      ...c,
      firstName: c.firstName || nm.first,
      lastName: c.lastName || nm.last,
      _new: false,
    });
  };

  const validate = (d: ChildDraft): ChildErrors => {
    const errs: ChildErrors = {};
    const pn = d.personalNumber.trim();
    const pnGe = /^\d{11}$/.test(pn);
    const pnForeign = /^[A-Za-z0-9-]{5,20}$/.test(pn);
    if (!pn) errs.personalNumber = 'სავალდებულო';
    else if (d.isForeigner ? !pnForeign : !pnGe) {
      errs.personalNumber = d.isForeigner
        ? 'უცხოელის ფორმატი: 5-20 სიმბოლო (ციფრები/ასოები/dash)'
        : 'პ/ნ უნდა იყოს 11 ციფრი';
    }
    if (!(d.firstName ?? '').trim()) errs.firstName = 'სავალდებულო';
    else if ((d.firstName ?? '').length > 100) errs.firstName = 'მაქს. 100 სიმბოლო';
    if (!(d.lastName ?? '').trim()) errs.lastName = 'სავალდებულო';
    else if ((d.lastName ?? '').length > 100) errs.lastName = 'მაქს. 100 სიმბოლო';
    if (d.birthDate) {
      const dt = new Date(d.birthDate);
      if (isNaN(dt.getTime())) errs.birthDate = 'არასწორი ფორმატი';
    }
    if (d.phone && d.phone.trim()) {
      const digits = d.phone.replace(/\D/g, '');
      if (digits.length < 12 || digits.length > 13) errs.phone = 'ფორმატი: +995 5XX XX XX XX';
    }
    return errs;
  };

  const save = async () => {
    if (!editing) return;
    const errs = validate(editing);
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setBusy(true);
    try {
      const composed = `${editing.firstName ?? ''} ${editing.lastName ?? ''}`.trim();
      const payload: Child = {
        ...editing,
        fullName: composed || editing.fullName,
        active: (editing.computedStatus ?? (editing.active ? 'active' : 'inactive')) === 'active',
      };
      // Optimistic store update — works in demo mode and reflects instantly when connected
      upsertChild({ ...payload, id: payload.id || `c_${Date.now()}` });
      if (isSupabaseConfigured) {
        try {
          if (editing._new) await api.createChild(payload, actor.pn);
          else await api.updateChild(payload, actor.pn);
          await loadBasics();
        } catch (e) {
          notify('err', e instanceof Error ? e.message : 'შეცდომა');
          setBusy(false);
          return;
        }
      }
      notify('ok', 'შენახულია');
      setEditing(null);
    } finally { setBusy(false); }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      if (isSupabaseConfigured) {
        await api.deleteChild(deleteTarget, actor.pn);
        await loadBasics();
      } else {
        // Demo: deactivate via store (real soft-delete would happen server-side)
        upsertChild({ ...deleteTarget, active: false, computedStatus: 'closed' });
      }
      notify('ok', 'წაშლილია');
      setDeleteTarget(null);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    } finally { setBusy(false); }
  };

  const sortIcon = (key: typeof sortBy) => sortBy !== key ? null : (sortDir === 'asc' ? <ChevronUp size={12} className="inline ml-1" /> : <ChevronDown size={12} className="inline ml-1" />);

  const renderActions = (c: Child) => (
    <div className="flex items-center gap-1">
      <button title="სრული პროფილი" className="p-1.5 rounded hover:bg-slate-100 text-slate-700"
              onClick={(e) => { e.stopPropagation(); setViewing(c); }}>
        <Eye size={14} />
      </button>
      {canManage && (
        <button title="რედაქტირება" className="p-1.5 rounded hover:bg-slate-100 text-slate-700"
                onClick={(e) => { e.stopPropagation(); openEdit(c); }}>
          <Pencil size={14} />
        </button>
      )}
      {canDelete && (
        <button title="წაშლა" className="p-1.5 rounded hover:bg-red-50 text-red-600"
                onClick={(e) => { e.stopPropagation(); setDeleteTarget(c); }}>
          <Trash2 size={14} />
        </button>
      )}
    </div>
  );

  const lastVisitCell = (c: Child) => {
    if (!c.lastVisitDate) return <span className="text-slate-400">—</span>;
    const d = daysSince(c.lastVisitDate);
    const stale = d !== null && d > 30;
    return <span className={`font-mono text-xs ${stale ? 'text-orange-600 font-medium' : ''}`}>{c.lastVisitDate}</span>;
  };

  return (
    <div>
      <PageHeader title={t('children')} actions={canManage ? (
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => setExcelOpen(true)}>
            <Upload size={14} /> Excel ატვირთვა
          </Button>
          <Button onClick={openCreate}><Plus size={16} /> ახალი ბავშვის დამატება</Button>
        </div>
      ) : undefined} />

      <div className="flex flex-wrap gap-2 mb-4 items-center">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
                 placeholder="ძიება: პ/ნ, სახელი, გვარი, ტელ., მშობელი"
                 className="pl-9 w-full sm:w-96" />
        </div>
        <Select value={statusFilter} onChange={e => { setStatusFilter(e.target.value as typeof statusFilter); setPage(1); }}>
          <option value="">ყველა სტატუსი</option>
          <option value="active">აქტიური</option>
          <option value="inactive">არააქტიური</option>
          <option value="closed">დახურული</option>
        </Select>
        <div className="flex items-center gap-1 text-sm text-slate-600">
          <span>ასაკი:</span>
          <Input type="number" min={0} max={120} value={ageMin}
                 onChange={e => { setAgeMin(e.target.value); setPage(1); }}
                 className="w-16" placeholder="from" />
          <span>–</span>
          <Input type="number" min={0} max={120} value={ageMax}
                 onChange={e => { setAgeMax(e.target.value); setPage(1); }}
                 className="w-16" placeholder="to" />
        </div>
        <div className="ml-auto flex items-center gap-2 text-sm text-slate-600">
          <span>გვერდზე</span>
          <Select value={pageSize} onChange={e => { setPageSize(+e.target.value); setPage(1); }}>
            <option value={10}>10</option><option value={25}>25</option><option value={50}>50</option>
          </Select>
        </div>
      </div>

      <Card>
        {filtered.length === 0 ? <Empty text={t('no_data')} /> : (
          <>
            {/* Desktop / tablet: table */}
            <div className="hidden md:block">
              <Table>
                <thead>
                  <tr>
                    <Th><span className="cursor-pointer select-none" onClick={() => toggleSort('personalNumber')}>{t('personal_number')}{sortIcon('personalNumber')}</span></Th>
                    <Th><span className="cursor-pointer select-none" onClick={() => toggleSort('fullName')}>სახელი, გვარი{sortIcon('fullName')}</span></Th>
                    <Th>ტელეფონი</Th>
                    <Th>მშობელი</Th>
                    <Th><span className="cursor-pointer select-none" onClick={() => toggleSort('lastVisitDate')}>ბოლო ვიზიტი{sortIcon('lastVisitDate')}</span></Th>
                    <Th><span className="cursor-pointer select-none" onClick={() => toggleSort('status')}>სტატუსი{sortIcon('status')}</span></Th>
                    <Th>{t('actions')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {current.map(c => {
                    const nm = childName(c);
                    const st = computeChildStatus(c);
                    return (
                      <tr key={c.id} className="hover:bg-slate-50 cursor-pointer"
                          onClick={() => setViewing(c)}>
                        <Td className="font-mono text-xs">
                          {c.personalNumber}
                          {c.isForeigner && <span className="ml-2 text-[10px] text-amber-700 bg-amber-50 px-1 rounded">FOREIGN</span>}
                        </Td>
                        <Td>{nm.full || '—'}</Td>
                        <Td className="text-slate-700">{formatPhone(c.phone) || '—'}</Td>
                        <Td className="text-slate-700">{c.parentName || '—'}</Td>
                        <Td>{lastVisitCell(c)}</Td>
                        <Td>{statusBadge(st)}</Td>
                        <Td>{renderActions(c)}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>

            {/* Mobile: card view */}
            <div className="md:hidden divide-y divide-slate-100">
              {current.map(c => {
                const nm = childName(c);
                const st = computeChildStatus(c);
                const age = childAge(c.birthDate);
                return (
                  <div key={c.id} className="p-4 hover:bg-slate-50 cursor-pointer"
                       onClick={() => setViewing(c)}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-slate-900 truncate">{nm.full || '—'}</div>
                        <div className="text-xs font-mono text-slate-500 mt-0.5">{c.personalNumber}{age !== null ? ` • ${age} წ` : ''}</div>
                      </div>
                      {statusBadge(st)}
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-600">
                      {c.phone && <div className="truncate">📞 {formatPhone(c.phone)}</div>}
                      {c.parentName && <div className="truncate">👤 {c.parentName}</div>}
                      <div>ბოლო ვიზიტი: {lastVisitCell(c)}</div>
                    </div>
                    <div className="mt-2 flex items-center justify-end">{renderActions(c)}</div>
                  </div>
                );
              })}
            </div>
          </>
        )}
        {filtered.length > 0 && (
          <div className="flex items-center justify-between px-4 py-3 text-sm text-slate-600 border-t border-slate-100">
            <div>სულ: {filtered.length}</div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>უკან</Button>
              <span>გვერდი {page} / {totalPages}</span>
              <Button variant="secondary" onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}>შემდეგი</Button>
            </div>
          </div>
        )}
      </Card>

      {/* Create / edit modal */}
      {editing && (
        <Modal title={editing._new ? 'ახალი ბავშვის დამატება' : 'ბავშვის რედაქტირება'} onClose={() => setEditing(null)}>
          <div className="space-y-3 max-h-[70vh] overflow-y-auto pr-1">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={!!editing.isForeigner}
                onChange={e => setEditing({ ...editing, isForeigner: e.target.checked })} />
              უცხოელია (პასპორტი/ID)
            </label>
            <Field label="პ/ნ / პასპორტი *">
              <Input value={editing.personalNumber} maxLength={20}
                onChange={e => setEditing({ ...editing, personalNumber: e.target.value })}
                placeholder={editing.isForeigner ? 'მაგ: FR-2018-1234' : '11 ციფრი'} />
              {errors.personalNumber && <div className="text-xs text-red-600 mt-1">{errors.personalNumber}</div>}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="სახელი *">
                <Input maxLength={100} value={editing.firstName ?? ''}
                  onChange={e => setEditing({ ...editing, firstName: e.target.value })} />
                {errors.firstName && <div className="text-xs text-red-600 mt-1">{errors.firstName}</div>}
              </Field>
              <Field label="გვარი *">
                <Input maxLength={100} value={editing.lastName ?? ''}
                  onChange={e => setEditing({ ...editing, lastName: e.target.value })} />
                {errors.lastName && <div className="text-xs text-red-600 mt-1">{errors.lastName}</div>}
              </Field>
            </div>
            <Field label={t('birth_date')}>
              <Input type="date" value={editing.birthDate ?? ''}
                onChange={e => setEditing({ ...editing, birthDate: e.target.value })} />
              {errors.birthDate && <div className="text-xs text-red-600 mt-1">{errors.birthDate}</div>}
            </Field>
            <Field label="მშობლის სახელი/გვარი">
              <Input maxLength={200} value={editing.parentName ?? ''}
                onChange={e => setEditing({ ...editing, parentName: e.target.value })} />
            </Field>
            <Field label="ტელეფონი">
              <Input type="tel" value={editing.phone ?? ''}
                onChange={e => setEditing({ ...editing, phone: e.target.value })}
                placeholder="+995 5XX XX XX XX" />
              {errors.phone && <div className="text-xs text-red-600 mt-1">{errors.phone}</div>}
            </Field>
            <Field label="მისამართი">
              <textarea rows={2} maxLength={500} value={editing.address ?? ''}
                onChange={e => setEditing({ ...editing, address: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600" />
            </Field>
            <Field label="შენიშვნა">
              <textarea rows={2} value={editing.note ?? ''}
                onChange={e => setEditing({ ...editing, note: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600" />
            </Field>
            {!editing._new && (
              <Field label="სტატუსი">
                <Select value={editing.computedStatus ?? (editing.active ? 'active' : 'inactive')}
                  onChange={e => setEditing({ ...editing, computedStatus: e.target.value as ChildStatus })}>
                  <option value="active">აქტიური</option>
                  <option value="inactive">არააქტიური</option>
                  <option value="closed">დახურული</option>
                </Select>
              </Field>
            )}
            <div className="flex gap-2 pt-2 justify-end">
              <Button variant="secondary" onClick={() => setEditing(null)} disabled={busy}>{t('close')}</Button>
              <Button onClick={save} disabled={busy}>{busy ? 'იტვირთება...' : t('save')}</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* View / full profile modal */}
      {viewing && (() => {
        const nm = childName(viewing);
        const age = childAge(viewing.birthDate);
        const st = computeChildStatus(viewing);
        return (
          <Modal title="ბავშვის სრული პროფილი" onClose={() => setViewing(null)}>
            <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-lg font-semibold text-slate-900">{nm.full || '—'}</div>
                  <div className="text-xs font-mono text-slate-500 mt-1">{viewing.personalNumber}</div>
                </div>
                {statusBadge(st)}
              </div>

              <div>
                <div className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-2">პერსონალური ინფო</div>
                <div className="grid grid-cols-2 gap-y-2 gap-x-4 text-sm">
                  <div className="text-slate-500">სახელი</div><div>{nm.first || '—'}</div>
                  <div className="text-slate-500">გვარი</div><div>{nm.last || '—'}</div>
                  <div className="text-slate-500">დაბ. თარიღი</div><div>{viewing.birthDate ?? '—'}</div>
                  <div className="text-slate-500">ასაკი</div><div>{age !== null ? `${age} წ` : '—'}</div>
                  <div className="text-slate-500">უცხოელია</div><div>{viewing.isForeigner ? 'კი' : 'არა'}</div>
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-2">საკონტაქტო</div>
                <div className="grid grid-cols-[120px_1fr] gap-y-2 gap-x-4 text-sm">
                  <div className="text-slate-500">მშობელი</div><div>{viewing.parentName || '—'}</div>
                  <div className="text-slate-500">ტელეფონი</div>
                  <div>{viewing.phone ? <a href={`tel:${viewing.phone.replace(/\s/g, '')}`} className="text-teal-700 hover:underline">{formatPhone(viewing.phone)}</a> : '—'}</div>
                  <div className="text-slate-500">მისამართი</div><div>{viewing.address || '—'}</div>
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-2">სტატუსი / ვიზიტი</div>
                <div className="grid grid-cols-[120px_1fr] gap-y-2 gap-x-4 text-sm">
                  <div className="text-slate-500">სტატუსი</div><div>{statusBadge(st)}</div>
                  <div className="text-slate-500">ბოლო ვიზიტი</div><div>{lastVisitCell(viewing)}</div>
                </div>
              </div>

              {viewing.note && (
                <div>
                  <div className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-2">შენიშვნა</div>
                  <div className="text-sm bg-slate-50 border border-slate-200 rounded-md p-3 whitespace-pre-wrap">{viewing.note}</div>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-2 text-sm border-t border-slate-100">
                <a className="text-teal-700 hover:underline" href={`/children/${viewing.id}/visit-history`}
                   onClick={(e) => { e.preventDefault(); notify('ok', 'ვიზიტების ისტორია — მალე ხელმისაწვდომი'); }}>
                  → ვიზიტების ისტორია
                </a>
                <a className="text-teal-700 hover:underline" href={`/children/${viewing.id}/balance`}
                   onClick={(e) => { e.preventDefault(); notify('ok', 'ბალანსი — მალე ხელმისაწვდომი'); }}>
                  → ბალანსი (კერძო/საგარანტიო)
                </a>
              </div>

              <div className="flex gap-2 pt-2 justify-end">
                <Button variant="secondary" onClick={() => setViewing(null)}>{t('close')}</Button>
                {canManage && (
                  <Button onClick={() => { setViewing(null); openEdit(viewing); }}>
                    <Pencil size={14} /> რედაქტირება
                  </Button>
                )}
              </div>
            </div>
          </Modal>
        );
      })()}

      {deleteTarget && (
        <Modal title="ბავშვის წაშლა" onClose={() => setDeleteTarget(null)}>
          <div className="space-y-3">
            <div className="text-sm text-slate-700">
              დარწმუნებული ხართ რომ გსურთ წაშალოთ <span className="font-medium">{childName(deleteTarget).full}</span>?
            </div>
            <div className="text-xs text-slate-500">
              წაშლა შესაძლებელია მხოლოდ თუ ბავშვზე არ არსებობს გეგმა, რეპორტი ან გადახრა.
            </div>
            <div className="flex gap-2 pt-2 justify-end">
              <Button variant="secondary" onClick={() => setDeleteTarget(null)} disabled={busy}>{t('close')}</Button>
              <Button variant="danger" onClick={confirmDelete} disabled={busy}><Trash2 size={14} /> წაშლა</Button>
            </div>
          </div>
        </Modal>
      )}

      {excelOpen && (
        <ChildrenExcelModal
          existing={children}
          onClose={() => setExcelOpen(false)}
          onApply={(merged, added, updated) => {
            setChildren(merged);
            setExcelOpen(false);
            notify('ok', `Excel ატვირთვა: ➕ დამატებული ${added} · 🔄 განახლებული ${updated}`);
          }}
        />
      )}

      <ToastBar toast={toast} />
    </div>
  );
}

export function ReferenceData() {
  const t = useT();
  const { programs, funders, statuses, loadBasics } = useStore();
  const actor = useActor();
  const [tab, setTab] = useState<api.RefKind>('programs');
  const data = tab === 'programs' ? programs : tab === 'funders' ? funders : statuses;
  const [editing, setEditing] = useState<(RefItem & { _new?: boolean }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const notify = (kind: 'ok' | 'err', text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  const canManage = api.canManageReference(actor.role);
  const canApprove = api.canApprove(actor.role);

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      if (editing._new) await api.createRef(tab, editing, actor.role, actor.pn);
      else await api.updateRef(tab, editing, actor.role, actor.pn);
      await loadBasics();
      notify('ok', 'შენახულია');
      setEditing(null);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    } finally { setBusy(false); }
  };

  const approve = async () => {
    if (!editing || editing._new) return;
    setBusy(true);
    try {
      await api.approveRef(tab, editing, actor.pn);
      await loadBasics();
      notify('ok', 'დადასტურებულია');
      setEditing(null);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    } finally { setBusy(false); }
  };

  const remove = async () => {
    if (!editing || editing._new) return;
    if (!confirm('დარწმუნებული ხართ რომ გსურთ წაშლა?')) return;
    setBusy(true);
    try {
      await api.deleteRef(tab, editing, actor.pn);
      await loadBasics();
      notify('ok', 'წაშლილია');
      setEditing(null);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader title={t('reference_data')} subtitle={t('ref_workflow_subtitle')} actions={canManage ? (
        <Button onClick={() => setEditing({ id: '', code: '', name: '', state: 'pending', _new: true })}>
          <Plus size={16} /> {t('add')}
        </Button>) : undefined} />
      <div className="flex gap-2 mb-4">
        {([['programs', 'programs_tab'], ['funders', 'funders_tab'], ['statuses', 'statuses_tab']] as const).map(([k, labelKey]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-md text-sm font-medium ${tab === k ? 'bg-teal-700 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>{t(labelKey)}</button>
        ))}
      </div>
      <Card>
        {data.length === 0 ? <Empty text={t('no_data')} /> : (
        <Table>
          <thead><tr><Th>{t('code')}</Th><Th>{t('name')}</Th><Th>{t('state')}</Th></tr></thead>
          <tbody>
            {data.map(r => (
              <tr key={r.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => canManage && setEditing(r)}>
                <Td className="font-mono text-xs">{r.code}</Td>
                <Td>{r.name}</Td>
                <Td><Badge tone={r.state === 'active' ? 'green' : r.state === 'pending' ? 'amber' : 'slate'}>{t(r.state)}</Badge></Td>
              </tr>
            ))}
          </tbody>
        </Table>)}
      </Card>
      {editing && (
        <Modal title={t(tab === 'programs' ? 'programs_tab' : tab === 'funders' ? 'funders_tab' : 'statuses_tab')} onClose={() => setEditing(null)}>
          <div className="space-y-3">
            <Field label={t('code')}><Input value={editing.code} onChange={e => setEditing({ ...editing, code: e.target.value })} /></Field>
            <Field label={t('name')}><Input value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} /></Field>
            <Field label={t('state')}>
              <Select value={editing.state} onChange={e => setEditing({ ...editing, state: e.target.value as RefItem['state'] })} disabled={actor.role === 'manager'}>
                <option value="pending">{t('pending')}</option>
                <option value="active">{t('active')}</option>
                <option value="inactive">{t('inactive')}</option>
              </Select>
            </Field>
            <div className="flex gap-2 pt-2">
              <Button onClick={save} disabled={busy}>{busy ? 'იტვირთება...' : t('save')}</Button>
              {!editing._new && canApprove && editing.state === 'pending' && (
                <Button variant="secondary" onClick={approve} disabled={busy}><Check size={14} /> დადასტურება</Button>
              )}
              {!editing._new && api.canDelete(actor.role) && (
                <Button variant="secondary" onClick={remove} disabled={busy}><Trash2 size={14} /> წაშლა</Button>
              )}
              <Button variant="secondary" onClick={() => setEditing(null)}>{t('close')}</Button>
            </div>
          </div>
        </Modal>
      )}
      <ToastBar toast={toast} />
    </div>
  );
}

export function Tariffs() {
  const t = useT();
  const { tariffs, employees, programs, funders, statuses, loadBasics } = useStore();
  const actor = useActor();
  const [editing, setEditing] = useState<(Tariff & { _new?: boolean }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [history, setHistory] = useState<Tariff[]>([]);
  const notify = (kind: 'ok' | 'err', text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  const canManage = api.canManageReference(actor.role);

  useEffect(() => {
    if (editing && !editing._new && editing.personalNumber && editing.programCode && editing.funderCode && editing.statusCode) {
      api.getTariffHistory({
        personalNumber: editing.personalNumber, programCode: editing.programCode,
        funderCode: editing.funderCode, statusCode: editing.statusCode,
      }).then(setHistory).catch(() => setHistory([]));
    } else {
      setHistory([]);
    }
  }, [editing?.id]);

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      if (editing._new) await api.createTariff(editing, actor.pn);
      else await api.updateTariff(editing, actor.pn);
      await loadBasics();
      notify('ok', 'შენახულია');
      setEditing(null);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    } finally { setBusy(false); }
  };

  const remove = async () => {
    if (!editing || editing._new) return;
    if (!confirm('დარწმუნებული ხართ რომ გსურთ წაშლა?')) return;
    setBusy(true);
    try {
      await api.deleteTariff(editing, actor.pn);
      await loadBasics();
      notify('ok', 'წაშლილია');
      setEditing(null);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader title={t('tariffs')} subtitle={t('tariffs_key_subtitle')} actions={canManage ? (
        <Button onClick={() => setEditing({ id: '', personalNumber: '', programCode: '', funderCode: '', statusCode: '', price: 0, active: true, validFrom: new Date().toISOString().slice(0,10), _new: true })}>
          <Plus size={16} /> {t('add')}
        </Button>) : undefined} />
      <Card>
        {tariffs.length === 0 ? <Empty text={t('no_data')} /> : (
        <Table>
          <thead><tr><Th>{t('personal_number')}</Th><Th>{t('program')}</Th><Th>{t('funder')}</Th><Th>{t('status')}</Th><Th>{t('price')}</Th><Th>ძალაშია თარიღიდან</Th><Th>{t('state')}</Th></tr></thead>
          <tbody>
            {tariffs.map(x => {
              const emp = employees.find(e => e.personalNumber === x.personalNumber);
              return (
                <tr key={x.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => canManage && setEditing(x)}>
                  <Td className="font-mono text-xs">{x.personalNumber}<div className="text-slate-500">{emp?.fullName}</div></Td>
                  <Td>{x.programCode}</Td>
                  <Td>{x.funderCode}</Td>
                  <Td>{x.statusCode}</Td>
                  <Td className="font-medium">{x.price.toFixed(2)}</Td>
                  <Td className="font-mono text-xs">{x.validFrom ?? '—'}</Td>
                  <Td>{x.active ? <Badge tone="green">{t('active')}</Badge> : <Badge tone="slate">{t('inactive')}</Badge>}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>)}
      </Card>
      {editing && (
        <Modal title={t('tariffs')} onClose={() => setEditing(null)}>
          <div className="space-y-3">
            <Field label={t('personal_number')}>
              <Select value={editing.personalNumber} onChange={e => setEditing({ ...editing, personalNumber: e.target.value })}>
                <option value="">{t('dash_placeholder')}</option>
                {employees.map(e => <option key={e.id} value={e.personalNumber}>{e.fullName}</option>)}
              </Select>
            </Field>
            <Field label={t('program')}>
              <Select value={editing.programCode} onChange={e => setEditing({ ...editing, programCode: e.target.value })}>
                <option value="">{t('dash_placeholder')}</option>{programs.map(p => <option key={p.id} value={p.code}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label={t('funder')}>
              <Select value={editing.funderCode} onChange={e => setEditing({ ...editing, funderCode: e.target.value })}>
                <option value="">{t('dash_placeholder')}</option>{funders.map(p => <option key={p.id} value={p.code}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label={t('status')}>
              <Select value={editing.statusCode} onChange={e => setEditing({ ...editing, statusCode: e.target.value })}>
                <option value="">{t('dash_placeholder')}</option>{statuses.map(p => <option key={p.id} value={p.code}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label={t('price')}><Input type="number" value={editing.price} onChange={e => setEditing({ ...editing, price: +e.target.value })} /></Field>
            <Field label="ძალაშია თარიღიდან"><Input type="date" value={editing.validFrom ?? ''} onChange={e => setEditing({ ...editing, validFrom: e.target.value })} /></Field>
            {!editing._new && history.length > 0 && (
              <div className="pt-2">
                <div className="text-xs font-medium text-slate-600 mb-1">ტარიფის ისტორია</div>
                <div className="border border-slate-200 rounded-md overflow-hidden text-xs">
                  <div className="grid grid-cols-3 bg-slate-50 px-3 py-1 font-medium text-slate-600">
                    <div>ფასი</div><div>ძალაშია</div><div>სტატუსი</div>
                  </div>
                  {history.map(h => (
                    <div key={h.id} className="grid grid-cols-3 px-3 py-1 border-t border-slate-100">
                      <div className="font-medium">{h.price.toFixed(2)}</div>
                      <div className="font-mono">{h.validFrom ?? '—'} → {h.validTo ?? '…'}</div>
                      <div>{h.validTo ? <Badge tone="slate">დახურული</Badge> : <Badge tone="green">მიმდინარე</Badge>}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex gap-2 pt-2">
              <Button onClick={save} disabled={busy}>{busy ? 'იტვირთება...' : t('save')}</Button>
              {!editing._new && api.canDelete(actor.role) && (
                <Button variant="secondary" onClick={remove} disabled={busy}><Trash2 size={14} /> წაშლა</Button>
              )}
              <Button variant="secondary" onClick={() => setEditing(null)}>{t('close')}</Button>
            </div>
          </div>
        </Modal>
      )}
      <ToastBar toast={toast} />
    </div>
  );
}

export function Settings() {
  const t = useT();
  const { lang, setLang } = useLang();
  const { currentUserPn, employees } = useStore();
  const user = employees.find(e => e.personalNumber === currentUserPn)!;
  return (
    <div>
      <PageHeader title={t('settings')} />
      <Card className="p-6 max-w-xl space-y-4">
        <Field label={t('profile')}>
          <div className="text-sm">
            <div className="font-medium">{user.fullName}</div>
            <div className="text-slate-500 font-mono text-xs">{user.personalNumber}</div>
            <div className="text-slate-500 capitalize">{t(user.role)}</div>
          </div>
        </Field>
        <Field label={t('language')}>
          <Select value={lang} onChange={e => setLang(e.target.value as Lang)} className="w-40">
            <option value="ka">ქართული</option>
            <option value="en">English</option>
          </Select>
        </Field>
        <Field label={t('password')}>
          <div className="text-xs text-slate-500">{t('password_todo')}</div>
        </Field>
      </Card>
    </div>
  );
}

export function AuditLog() {
  const t = useT();
  const { audit } = useStore();
  const [rows, setRows] = useState<api.AuditRow[] | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string>('');

  const load = async () => {
    setStatus('loading');
    try {
      const data = await api.getAuditLogs(300);
      setRows(data);
      setStatus('ready');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'შეცდომა');
      setStatus('error');
      // TODO: remove Zustand fallback once audit pipeline is fully on Supabase
      setRows(null);
    }
  };

  useEffect(() => { load(); }, []);

  const source: api.AuditRow[] = rows ?? audit.map(a => ({
    id: a.id, actorPn: a.actorPn, action: a.action, entity: a.entity, entityId: a.entityId, details: a.details, createdAt: a.createdAt,
  }));

  return (
    <div>
      <PageHeader title={t('audit_log')} actions={<Button variant="secondary" onClick={load}>{t('refresh') || 'განახლება'}</Button>} />
      {status === 'error' && (
        <Card className="p-4 mb-3 border-red-200 bg-red-50 text-red-800 text-sm">მონაცემების ჩატვირთვა ვერ მოხერხდა: {error}</Card>
      )}
      <Card>
        {status === 'loading' ? (
          <div className="text-center py-12 text-slate-500 text-sm">იტვირთება...</div>
        ) : source.length === 0 ? <Empty text={'მონაცემები არ მოიძებნა'} /> : (
          <Table>
            <thead><tr><Th>{t('time')}</Th><Th>{t('actor')}</Th><Th>{t('action')}</Th><Th>{t('entity')}</Th><Th>{t('id')}</Th></tr></thead>
            <tbody>
              {source.map(a => (
                <tr key={a.id}>
                  <Td className="font-mono text-xs">{new Date(a.createdAt).toLocaleString()}</Td>
                  <Td className="font-mono text-xs">{a.actorPn}</Td>
                  <Td><Badge tone="blue">{a.action}</Badge></Td>
                  <Td>{a.entity}</Td>
                  <Td className="font-mono text-xs">{a.entityId}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

export function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-lg shadow-xl w-full max-w-lg" onClick={e => e.stopPropagation()}>
        <div className="p-5 border-b font-medium text-slate-900 capitalize">{title}</div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-slate-600 mb-1">{label}</label>
      {children}
    </div>
  );
}
