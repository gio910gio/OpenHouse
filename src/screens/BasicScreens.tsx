import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { useT, useLang, Lang } from '../i18n';
import { Card, PageHeader, Button, Input, Select, Badge, Table, Th, Td, Empty } from '../ui/primitives';
import type { Role, RefItem, Tariff, Employee, Child } from '../types';
import { Plus, Trash2, Check, Pencil, ChevronUp, ChevronDown, Eye, Upload, FileDown, AlertTriangle, Mail, MessageSquare, RefreshCw, Loader2 } from 'lucide-react';
import * as api from '../lib/api';
import { isSupabaseConfigured } from '../lib/supabase';
import { DatePicker, formatDateKa } from '../ui/DatePicker';
import {
  parseChildrenExcel, applyChildrenUpsert, downloadChildrenTemplate,
  type ParsedChildRow, type ParseError,
} from '../lib/excel';

function effectiveName(e: { firstName?: string; lastName?: string; fullName?: string }): { first: string; last: string } {
  if (e.firstName || e.lastName) return { first: e.firstName ?? '', last: e.lastName ?? '' };
  return api.splitFullName(e.fullName ?? '');
}

type Toast = { kind: 'ok' | 'err'; text: string } | null;

const VISIT_TIME_OPTIONS = ['1 სთ', '45 წთ', '40 წთ', '30 წთ'];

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

const includesFilter = (value: unknown, filter: string) => {
  const needle = filter.trim().toLowerCase();
  if (!needle) return true;
  return String(value ?? '').toLowerCase().includes(needle);
};

const ROLE_LABEL_KA: Record<Role, string> = {
  specialist: 'სპეციალისტი',
  manager: 'მენეჯერი',
  director: 'დირექტორი',
  administrator: 'ადმინისტრატორი',
  admin: 'ადმინი',
};

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type EmployeeTableFilters = {
  personalNumber: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  role: '' | Role;
  status: '' | 'active' | 'inactive' | 'blocked';
  lastLoginAt: string;
};

export function Employees() {
  const { employees, upsertEmployee } = useStore();
  const actor = useActor();

  const [filters, setFilters] = useState<EmployeeTableFilters>({
    personalNumber: '',
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    role: '',
    status: '',
    lastLoginAt: '',
  });
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<'personalNumber' | 'firstName' | 'lastName' | 'email' | 'role' | 'status' | 'lastLoginAt'>('personalNumber');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [codeTarget, setCodeTarget] = useState<Employee | null>(null);
  const [toast, setToast] = useState<Toast>(null);

  const notify = (kind: 'ok' | 'err', text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  const setFilter = <K extends keyof EmployeeTableFilters>(key: K, value: EmployeeTableFilters[K]) => {
    setFilters(prev => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const isAccessDisabled = (e: Employee) => !!e.manualDisabled || !!e.autoDisabled;

  const accessReasons = (e: Employee) => {
    const reasons: string[] = [];
    if (e.manualDisabled) {
      const by = e.manualDisabledBy ? ` (${e.manualDisabledBy})` : '';
      const at = e.manualDisabledAt ? `, ${formatDateTime(e.manualDisabledAt)}` : '';
      reasons.push(`ხელით გამორთული${by}${at}`);
    }
    if (e.autoDisabled) {
      const at = e.autoDisabledAt ? `, ${formatDateTime(e.autoDisabledAt)}` : '';
      reasons.push(`${e.autoDisabledReason ?? 'ავტომატურად გამორთული'}${at}`);
    }
    return reasons;
  };

  const filtered = (() => {
    let rows = employees.filter(e => {
      const eff = effectiveName(e);
      const status = isAccessDisabled(e) ? 'inactive' : 'active';
      if (!includesFilter(e.personalNumber, filters.personalNumber)) return false;
      if (!includesFilter(eff.first, filters.firstName)) return false;
      if (!includesFilter(eff.last, filters.lastName)) return false;
      if (!includesFilter(e.email, filters.email)) return false;
      if (!includesFilter(e.phone, filters.phone)) return false;
      if (!includesFilter(formatDateTime(e.lastLoginAt), filters.lastLoginAt)) return false;
      if (filters.role && e.role !== filters.role) return false;
      if (filters.status && status !== filters.status) return false;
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

  const toggleManualAccess = async (e: Employee) => {
    const nextManualDisabled = !e.manualDisabled;
    const action = nextManualDisabled ? 'გამორთვა' : 'ჩართვა';
    if (!confirm(`დარწმუნებული ხართ რომ გსურთ მომხმარებლის ხელით ${action}?`)) return;
    setBusyId(e.id);
    try {
      const saved = await api.updateEmployeeAccess(e.id, nextManualDisabled, actor.pn);
      upsertEmployee(saved ?? {
        ...e,
        manualDisabled: nextManualDisabled,
        manualDisabledAt: nextManualDisabled ? new Date().toISOString() : null,
        manualDisabledBy: nextManualDisabled ? actor.pn : null,
      });
      notify('ok', nextManualDisabled ? 'წვდომა ხელით გამორთულია' : 'ხელით გამორთვა მოხსნილია');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'შეცდომა');
    } finally { setBusyId(null); }
  };

  const sendOneTimeCode = async (channel: api.OneTimeCodeChannel) => {
    if (!codeTarget) return;
    setBusyId(codeTarget.id);
    try {
      await api.resendTempPassword(codeTarget.id, actor.pn, channel);
      const label = channel === 'email' ? 'ელფოსტაზე' : channel === 'sms' ? 'SMS-ით' : 'ელფოსტაზე და SMS-ით';
      notify('ok', `ერთჯერადი კოდი გაიგზავნა ${label}`);
      setCodeTarget(null);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'შეცდომა');
    } finally { setBusyId(null); }
  };

  const sortIcon = (key: typeof sortBy) => sortBy !== key ? null : (sortDir === 'asc' ? <ChevronUp size={12} className="inline ml-1" /> : <ChevronDown size={12} className="inline ml-1" />);

  return (
    <div>
      <PageHeader title="მომხმარებლების მართვა" />

      <Card>
        {filtered.length === 0 ? <Empty text="მონაცემები არ მოიძებნა" /> : (
          <Table>
            <thead>
              <tr>
                <Th>
                  <div className="space-y-1 min-w-36">
                    <span className="cursor-pointer select-none" onClick={() => toggleSort('personalNumber')}>პირადი ნომერი{sortIcon('personalNumber')}</span>
                    <Input value={filters.personalNumber} onChange={e => setFilter('personalNumber', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-32">
                    <span className="cursor-pointer select-none" onClick={() => toggleSort('firstName')}>სახელი{sortIcon('firstName')}</span>
                    <Input value={filters.firstName} onChange={e => setFilter('firstName', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-32">
                    <span className="cursor-pointer select-none" onClick={() => toggleSort('lastName')}>გვარი{sortIcon('lastName')}</span>
                    <Input value={filters.lastName} onChange={e => setFilter('lastName', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-44">
                    <span className="cursor-pointer select-none" onClick={() => toggleSort('email')}>ელფოსტა{sortIcon('email')}</span>
                    <Input value={filters.email} onChange={e => setFilter('email', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-32">
                    <span>ტელეფონი</span>
                    <Input value={filters.phone} onChange={e => setFilter('phone', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-40">
                    <span className="cursor-pointer select-none" onClick={() => toggleSort('role')}>როლი{sortIcon('role')}</span>
                    <Select value={filters.role} onChange={e => setFilter('role', e.target.value as Role | '')} className="h-8 text-xs">
                      <option value="">ყველა</option>
                      {(['specialist','administrator','manager','director','admin'] as Role[]).map(r => (
                        <option key={r} value={r}>{ROLE_LABEL_KA[r]}</option>
                      ))}
                    </Select>
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-36">
                    <span className="cursor-pointer select-none" onClick={() => toggleSort('status')}>წვდომა{sortIcon('status')}</span>
                    <Select value={filters.status} onChange={e => setFilter('status', e.target.value as EmployeeTableFilters['status'])} className="h-8 text-xs">
                      <option value="">ყველა</option>
                      <option value="active">ჩართული</option>
                      <option value="inactive">გამორთული</option>
                    </Select>
                  </div>
                </Th>
                <Th>
                  <div className="space-y-1 min-w-36">
                    <span className="cursor-pointer select-none" onClick={() => toggleSort('lastLoginAt')}>ბოლო შესვლა{sortIcon('lastLoginAt')}</span>
                    <Input value={filters.lastLoginAt} onChange={e => setFilter('lastLoginAt', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                  </div>
                </Th>
                <Th>მოქმედებები</Th>
              </tr>
            </thead>
            <tbody>
              {current.map(e => {
                const accessDisabled = isAccessDisabled(e);
                const reasons = accessReasons(e);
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
                      <div className="space-y-1">
                        <Badge tone={accessDisabled ? 'red' : 'green'}>{accessDisabled ? 'გამორთული' : 'ჩართული'}</Badge>
                        {reasons.length > 0 && (
                          <div className="max-w-64 text-xs leading-5 text-slate-500">
                            {reasons.map(reason => <div key={reason}>{reason}</div>)}
                          </div>
                        )}
                      </div>
                    </Td>
                    <Td className="font-mono text-xs">{formatDateTime(e.lastLoginAt)}</Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={!e.manualDisabled}
                          disabled={busyId === e.id}
                          title={e.manualDisabled ? 'ხელით ჩართვა' : 'ხელით გამორთვა'}
                          onClick={() => toggleManualAccess(e)}
                          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-50 ${
                            e.manualDisabled ? 'bg-slate-300' : 'bg-teal-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                              e.manualDisabled ? 'translate-x-0.5' : 'translate-x-5'
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          title="ერთჯერადი კოდის გაგზავნა"
                          disabled={busyId === e.id}
                          onClick={() => setCodeTarget(e)}
                          className="p-1.5 rounded hover:bg-slate-100 text-slate-700 disabled:opacity-50"
                        >
                          <Mail size={14} />
                        </button>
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
            <div className="flex items-center gap-3">
              <span>სულ: {filtered.length}</span>
              <span className="flex items-center gap-2">
                გვერდზე
                <Select value={pageSize} onChange={e => { setPageSize(+e.target.value); setPage(1); }} className="h-8 text-xs">
                  <option value={10}>10</option><option value={25}>25</option><option value={50}>50</option>
                </Select>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>უკან</Button>
              <span>გვერდი {page} / {totalPages}</span>
              <Button variant="secondary" onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}>შემდეგი</Button>
            </div>
          </div>
        )}
      </Card>

      {codeTarget && (
        <Modal title="ერთჯერადი კოდის გაგზავნა" onClose={() => setCodeTarget(null)}>
          <div className="space-y-4">
            <div className="text-sm text-slate-700">
              აირჩიეთ როგორ გაეგზავნოს კოდი: <span className="font-medium">{codeTarget.firstName || effectiveName(codeTarget).first} {codeTarget.lastName || effectiveName(codeTarget).last}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Button variant="secondary" onClick={() => sendOneTimeCode('email')} disabled={busyId === codeTarget.id || !codeTarget.email}>
                <Mail size={14} /> ელფოსტა
              </Button>
              <Button variant="secondary" onClick={() => sendOneTimeCode('sms')} disabled={busyId === codeTarget.id || !codeTarget.phone}>
                <MessageSquare size={14} /> SMS
              </Button>
              <Button onClick={() => sendOneTimeCode('both')} disabled={busyId === codeTarget.id || !codeTarget.email || !codeTarget.phone}>
                <Mail size={14} /> ორივე
              </Button>
            </div>
            <div className="text-xs text-slate-500">
              ელფოსტა: {codeTarget.email || 'არ არის მითითებული'} · ტელეფონი: {codeTarget.phone || 'არ არის მითითებული'}
            </div>
          </div>
        </Modal>
      )}

      <ToastBar toast={toast} />
    </div>
  );
}

type ChildDraft = Child & { _new?: boolean };
type ChildErrors = Partial<Record<'personalNumber' | 'firstName' | 'lastName' | 'birthDate' | 'phone' | 'email', string>>;
type PersonLookupState = 'idle' | 'loading' | 'found' | 'not-found' | 'error';
type ChildTableFilters = {
  personalNumber: string;
  firstName: string;
  lastName: string;
  phone: string;
  parentName: string;
  lastVisitMonth: string;
  status: '' | ChildStatus;
};
type ChildStatus = 'active' | 'passive' | 'suspended';

function computeChildStatus(c: Child): ChildStatus {
  if (c.computedStatus === 'active' || c.computedStatus === 'passive' || c.computedStatus === 'suspended') {
    return c.computedStatus;
  }
  return 'suspended';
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
function formatVisitMonth(value?: string | null): string {
  if (!value) return '';
  const [year, month] = value.slice(0, 10).split('-');
  const monthNames = [
    '', 'იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი',
    'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი',
  ];
  const monthIndex = Number(month);
  if (!year || !monthNames[monthIndex]) return value;
  return `${year} ${monthNames[monthIndex]}`;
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
  const labels: Record<ChildStatus, string> = {
    active: 'აქტიური',
    passive: 'პასიური',
    suspended: 'შეჩერებული',
  };
  const colors: Record<ChildStatus, string> = {
    active: '#10B981',
    passive: '#F59E0B',
    suspended: '#7C3AED',
  };
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium text-white"
      style={{ backgroundColor: colors[s] }}
    >
      {labels[s]}
    </span>
  );
}

// ----- Children Excel upload modal (UPSERT) ----------------------------------
function ChildrenExcelModal({
  existing, onApply, onClose,
}: {
  existing: Child[];
  onApply: (merged: Child[], parsed: ParsedChildRow[], added: number, updated: number) => Promise<void> | void;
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
    void (async () => {
      const { merged, added, updated } = applyChildrenUpsert(existing, parsed);
      try {
        await onApply(merged, parsed, added, updated);
      } finally {
        setBusy(false);
      }
    })();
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

  const [filters, setFilters] = useState<ChildTableFilters>({
    personalNumber: '',
    firstName: '',
    lastName: '',
    phone: '',
    parentName: '',
    lastVisitMonth: '',
    status: '',
  });
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<'personalNumber' | 'firstName' | 'lastName' | 'birthDate' | 'phone' | 'parentName' | 'lastVisitMonth' | 'status'>('personalNumber');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [editing, setEditing] = useState<ChildDraft | null>(null);
  const [viewing, setViewing] = useState<Child | null>(null);
  const [errors, setErrors] = useState<ChildErrors>({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [deleteTarget, setDeleteTarget] = useState<Child | null>(null);
  const [excelOpen, setExcelOpen] = useState(false);
  const [personLookupState, setPersonLookupState] = useState<PersonLookupState>('idle');
  const [personLookupMessage, setPersonLookupMessage] = useState('');
  const [autoLookupEnabled, setAutoLookupEnabled] = useState(false);
  const lookupRequestId = useRef(0);

  const notify = (kind: 'ok' | 'err', text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  const canManage = api.canManageReference(actor.role);
  const canDelete = api.canDelete(actor.role);
  const setFilter = <K extends keyof ChildTableFilters>(key: K, value: ChildTableFilters[K]) => {
    setFilters(prev => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const filtered = (() => {
    let rows = children.filter(c => {
      const nm = childName(c);
      const lastVisit = c.lastVisitMonth ?? c.lastVisitDate ?? '';
      if (!includesFilter(c.personalNumber, filters.personalNumber)) return false;
      if (!includesFilter(nm.first, filters.firstName)) return false;
      if (!includesFilter(nm.last, filters.lastName)) return false;
      if (!includesFilter(c.phone, filters.phone)) return false;
      if (!includesFilter(c.parentName, filters.parentName)) return false;
      if (!includesFilter(`${lastVisit} ${formatVisitMonth(lastVisit)}`, filters.lastVisitMonth)) return false;
      if (filters.status && computeChildStatus(c) !== filters.status) return false;
      return true;
    });
    rows = [...rows].sort((a, b) => {
      const pick = (c: Child): string => {
        if (sortBy === 'firstName') return childName(c).first.toLowerCase();
        if (sortBy === 'lastName') return childName(c).last.toLowerCase();
        if (sortBy === 'status') return computeChildStatus(c);
        if (sortBy === 'lastVisitMonth') return c.lastVisitMonth ?? c.lastVisitDate ?? '';
        if (sortBy === 'birthDate') return c.birthDate ?? '';
        if (sortBy === 'phone') return c.phone ?? '';
        if (sortBy === 'parentName') return c.parentName ?? '';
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
    setPersonLookupState('idle');
    setPersonLookupMessage('');
    setAutoLookupEnabled(true);
    setEditing({
      id: '', personalNumber: '', fullName: '',
      firstName: '', lastName: '', birthDate: '',
      parentName: '', phone: '+995 ', email: '', address: '', note: '',
      lastVisitDate: null, lastVisitMonth: null, isForeigner: false,
      computedStatus: 'suspended', active: false, _new: true,
    });
  };

  const openEdit = (c: Child) => {
    setErrors({});
    setPersonLookupState('idle');
    setPersonLookupMessage('');
    setAutoLookupEnabled(false);
    const nm = childName(c);
    setEditing({
      ...c,
      firstName: c.firstName || nm.first,
      lastName: c.lastName || nm.last,
      _new: false,
    });
  };

  const resetPersonLookup = () => {
    lookupRequestId.current += 1;
    setPersonLookupState('idle');
    setPersonLookupMessage('');
  };

  const lookupPerson = useCallback(async (personalNumber: string) => {
    const pn = personalNumber.trim();
    if (!/^\d{11}$/.test(pn)) {
      setPersonLookupState('idle');
      setPersonLookupMessage('');
      return;
    }
    if (!isSupabaseConfigured) {
      setPersonLookupState('error');
      setPersonLookupMessage('RS.GE რეესტრის ძებნა არ არის კონფიგურირებული. სახელი და გვარი შეიყვანეთ ხელით.');
      return;
    }

    const requestId = ++lookupRequestId.current;
    setPersonLookupState('loading');
    setPersonLookupMessage('მიმდინარეობს RS.GE რეესტრში ძებნა...');
    try {
      const result = await api.lookupPersonByPersonalNumber(pn);
      if (lookupRequestId.current !== requestId) return;
      if (!result.found || (!result.firstName && !result.lastName)) {
        setPersonLookupState('not-found');
        setPersonLookupMessage('პირი ვერ მოიძებნა. შეამოწმეთ პირადი ნომერი ან შეიყვანეთ სახელი და გვარი ხელით.');
        return;
      }
      setEditing(current => {
        if (!current || current.isForeigner || current.personalNumber.trim() !== pn) return current;
        return { ...current, firstName: result.firstName, lastName: result.lastName };
      });
      setErrors(current => ({ ...current, firstName: undefined, lastName: undefined }));
      setPersonLookupState('found');
      setPersonLookupMessage('მონაცემები მოიძებნა. საჭიროების შემთხვევაში შეგიძლიათ შეასწოროთ.');
    } catch (error) {
      if (lookupRequestId.current !== requestId) return;
      setPersonLookupState('error');
      setPersonLookupMessage(
        error instanceof Error
          ? `${error.message}. სახელი და გვარი შეგიძლიათ ხელით შეიყვანოთ.`
          : 'RS.GE რეესტრთან დაკავშირება ვერ მოხერხდა. სახელი და გვარი შეგიძლიათ ხელით შეიყვანოთ.',
      );
    }
  }, []);

  const lookupPersonalNumber = editing?.personalNumber ?? '';
  const lookupIsForeigner = !!editing?.isForeigner;

  useEffect(() => {
    if (lookupIsForeigner || !autoLookupEnabled) return;
    const pn = lookupPersonalNumber.trim();
    if (!/^\d{11}$/.test(pn)) return;
    const timer = window.setTimeout(() => { void lookupPerson(pn); }, 450);
    return () => window.clearTimeout(timer);
  }, [lookupPersonalNumber, lookupIsForeigner, autoLookupEnabled, lookupPerson]);

  const closeEditor = () => {
    resetPersonLookup();
    setAutoLookupEnabled(false);
    setEditing(null);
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
    if (d.email && d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) {
      errs.email = 'ელფოსტის ფორმატი არასწორია';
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
        computedStatus: computeChildStatus(editing),
        active: computeChildStatus(editing) === 'active',
      };
      if (isSupabaseConfigured) {
        try {
          const saved = editing._new
            ? await api.createChild(payload, actor.pn)
            : await api.updateChild(payload, actor.pn);
          upsertChild(saved ?? payload);
        } catch (e) {
          notify('err', e instanceof Error ? e.message : 'შეცდომა');
          setBusy(false);
          return;
        }
      } else {
        upsertChild({ ...payload, id: payload.id || `c_${Date.now()}` });
      }
      notify('ok', 'შენახულია');
      closeEditor();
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
        upsertChild({ ...deleteTarget, active: false, computedStatus: 'suspended' });
      }
      notify('ok', 'წაშლილია');
      setDeleteTarget(null);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    } finally { setBusy(false); }
  };

  const openDelete = async (c: Child) => {
    if (!isSupabaseConfigured) {
      setDeleteTarget(c);
      return;
    }
    try {
      const guard = await api.canDeleteChild(c.personalNumber);
      if (!guard.ok) {
        notify('err', guard.reason ?? 'წაშლა შეუძლებელია');
        return;
      }
      setDeleteTarget(c);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    }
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
                onClick={(e) => { e.stopPropagation(); void openDelete(c); }}>
          <Trash2 size={14} />
        </button>
      )}
    </div>
  );

  const lastVisitCell = (c: Child) => {
    const value = c.lastVisitMonth ?? c.lastVisitDate;
    if (!value) return <span className="text-slate-400">—</span>;
    const d = daysSince(value);
    const stale = d !== null && d > 30;
    return <span className={`text-xs ${stale ? 'text-orange-600 font-medium' : ''}`}>{formatVisitMonth(value)}</span>;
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

      <Card>
        {filtered.length === 0 ? <Empty text={t('no_data')} /> : (
          <>
            {/* Desktop / tablet: table */}
            <div className="hidden md:block">
              <Table>
                <thead>
                  <tr>
                    <Th>
                      <div className="space-y-1 min-w-36">
                        <span className="cursor-pointer select-none" onClick={() => toggleSort('personalNumber')}>{t('personal_number')}{sortIcon('personalNumber')}</span>
                        <Input value={filters.personalNumber} onChange={e => setFilter('personalNumber', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                      </div>
                    </Th>
                    <Th>
                      <div className="space-y-1 min-w-32">
                        <span className="cursor-pointer select-none" onClick={() => toggleSort('firstName')}>სახელი{sortIcon('firstName')}</span>
                        <Input value={filters.firstName} onChange={e => setFilter('firstName', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                      </div>
                    </Th>
                    <Th>
                      <div className="space-y-1 min-w-32">
                        <span className="cursor-pointer select-none" onClick={() => toggleSort('lastName')}>გვარი{sortIcon('lastName')}</span>
                        <Input value={filters.lastName} onChange={e => setFilter('lastName', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                      </div>
                    </Th>
                    <Th>
                      <div className="space-y-1 min-w-32">
                        <span className="cursor-pointer select-none" onClick={() => toggleSort('phone')}>ტელეფონი{sortIcon('phone')}</span>
                        <Input value={filters.phone} onChange={e => setFilter('phone', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                      </div>
                    </Th>
                    <Th>
                      <div className="space-y-1 min-w-36">
                        <span className="cursor-pointer select-none" onClick={() => toggleSort('parentName')}>მშობელი{sortIcon('parentName')}</span>
                        <Input value={filters.parentName} onChange={e => setFilter('parentName', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                      </div>
                    </Th>
                    <Th>
                      <div className="space-y-1 min-w-36">
                        <span className="cursor-pointer select-none" onClick={() => toggleSort('lastVisitMonth')}>ბოლო ვიზიტი{sortIcon('lastVisitMonth')}</span>
                        <Input value={filters.lastVisitMonth} onChange={e => setFilter('lastVisitMonth', e.target.value)} placeholder="ფილტრი" className="h-8 text-xs" />
                      </div>
                    </Th>
                    <Th>
                      <div className="space-y-1 min-w-36">
                        <span className="cursor-pointer select-none" onClick={() => toggleSort('status')}>სტატუსი{sortIcon('status')}</span>
                        <Select value={filters.status} onChange={e => setFilter('status', e.target.value as ChildTableFilters['status'])} className="h-8 text-xs">
                          <option value="">ყველა</option>
                          <option value="active">აქტიური</option>
                          <option value="passive">პასიური</option>
                          <option value="suspended">შეჩერებული</option>
                        </Select>
                      </div>
                    </Th>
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
                        <Td>{nm.first || '—'}</Td>
                        <Td>{nm.last || '—'}</Td>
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
            <div className="flex items-center gap-3">
              <span>სულ: {filtered.length}</span>
              <span className="flex items-center gap-2">
                გვერდზე
                <Select value={pageSize} onChange={e => { setPageSize(+e.target.value); setPage(1); }} className="h-8 text-xs">
                  <option value={10}>10</option><option value={25}>25</option><option value={50}>50</option>
                </Select>
              </span>
            </div>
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
        <Modal title={editing._new ? 'ახალი ბავშვის დამატება' : 'ბავშვის რედაქტირება'} onClose={closeEditor}>
          <div className="space-y-3 max-h-[70vh] overflow-y-auto pr-1">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={!!editing.isForeigner}
                onChange={e => {
                  const isForeigner = e.target.checked;
                  resetPersonLookup();
                  setAutoLookupEnabled(!isForeigner);
                  setEditing({ ...editing, isForeigner });
                }} />
              უცხოელია (პასპორტი/ID)
            </label>
            <Field label="პ/ნ / პასპორტი *">
              <div className="relative">
                <Input
                  value={editing.personalNumber}
                  maxLength={editing.isForeigner ? 20 : 11}
                  inputMode={editing.isForeigner ? 'text' : 'numeric'}
                  className="w-full pr-11"
                  onChange={e => {
                    const personalNumber = editing.isForeigner
                      ? e.target.value
                      : e.target.value.replace(/\D/g, '').slice(0, 11);
                    resetPersonLookup();
                    setAutoLookupEnabled(!editing.isForeigner);
                    setErrors(current => ({ ...current, personalNumber: undefined }));
                    setEditing({ ...editing, personalNumber });
                  }}
                  placeholder={editing.isForeigner ? 'მაგ: FR-2018-1234' : '11 ციფრი'}
                />
                {!editing.isForeigner && (
                  <button
                    type="button"
                    title="RS.GE რეესტრში ხელახლა ძებნა"
                    aria-label="RS.GE რეესტრში ხელახლა ძებნა"
                    onClick={() => { setAutoLookupEnabled(true); void lookupPerson(editing.personalNumber); }}
                    disabled={personLookupState === 'loading' || !/^\d{11}$/.test(editing.personalNumber.trim())}
                    className="absolute inset-y-0 right-1 my-auto inline-flex h-8 w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {personLookupState === 'loading'
                      ? <Loader2 size={16} className="animate-spin" />
                      : <RefreshCw size={16} />}
                  </button>
                )}
              </div>
              {errors.personalNumber && <div className="text-xs text-red-600 mt-1">{errors.personalNumber}</div>}
              {!editing.isForeigner && personLookupMessage && (
                <div className={`mt-1.5 text-xs ${
                  personLookupState === 'found'
                    ? 'text-emerald-700'
                    : personLookupState === 'loading'
                      ? 'text-slate-500'
                      : 'text-red-600'
                }`}>
                  {personLookupMessage}
                </div>
              )}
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
              <DatePicker value={editing.birthDate ?? ''} onChange={value => setEditing({ ...editing, birthDate: value })} />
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
            <Field label="ელფოსტა">
              <Input type="email" maxLength={200} value={editing.email ?? ''}
                onChange={e => setEditing({ ...editing, email: e.target.value })}
                placeholder="example@mail.com" />
              {errors.email && <div className="text-xs text-red-600 mt-1">{errors.email}</div>}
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
              <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
                <span className="text-sm font-medium text-slate-600">სტატუსი</span>
                {statusBadge(computeChildStatus(editing))}
              </div>
            )}
            <div className="flex gap-2 pt-2 justify-end">
              <Button variant="secondary" onClick={closeEditor} disabled={busy}>{t('close')}</Button>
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
                  <div className="text-slate-500">დაბ. თარიღი</div><div>{formatDateKa(viewing.birthDate)}</div>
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
                  <div className="text-slate-500">ელფოსტა</div>
                  <div>{viewing.email ? <a href={`mailto:${viewing.email}`} className="text-teal-700 hover:underline">{viewing.email}</a> : '—'}</div>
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
          onApply={async (merged, parsed, added, updated) => {
            if (isSupabaseConfigured) {
              const byPn = new Map(children.map(c => [c.personalNumber, c]));
              const mergedByPn = new Map(merged.map(c => [c.personalNumber, c]));
              for (const row of parsed) {
                const next = mergedByPn.get(row.personalNumber);
                if (!next) continue;
                if (byPn.has(row.personalNumber)) await api.updateChild(next, actor.pn);
                else await api.createChild(next, actor.pn);
              }
              await loadBasics();
            } else {
              setChildren(merged);
            }
            setExcelOpen(false);
            notify('ok', `Excel ატვირთვა: + დამატებული ${added} · განახლებული ${updated}`);
          }}
        />
      )}

      <ToastBar toast={toast} />
    </div>
  );
}

export function ReferenceData() {
  const t = useT();
  const { programs, funders, statuses, visitTimes, upsertRef, setRefs } = useStore();
  const actor = useActor();
  const [tab, setTab] = useState<api.RefKind>('programs');
  const data = tab === 'programs' ? programs : tab === 'funders' ? funders : tab === 'statuses' ? statuses : visitTimes;
  const [editing, setEditing] = useState<(RefItem & { _new?: boolean }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const notify = (kind: 'ok' | 'err', text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };
  const storeRefKind = (kind: api.RefKind) => kind === 'visit_times' ? 'visitTimes' : kind;
  const loadRefKind = (kind: api.RefKind) => {
    if (kind === 'programs') return api.getPrograms();
    if (kind === 'funders') return api.getFunders();
    if (kind === 'statuses') return api.getStatuses();
    return api.getVisitTimes();
  };

  const canManage = api.canManageReference(actor.role);
  const canApprove = api.canApprove(actor.role);

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      const saved = editing._new
        ? await api.createRef(tab, editing, actor.role, actor.pn)
        : await api.updateRef(tab, editing, actor.role, actor.pn);
      upsertRef(storeRefKind(tab), saved ?? { ...editing, state: actor.role === 'manager' && editing.state === 'active' ? 'pending' : editing.state });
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
      const saved = await api.approveRef(tab, editing, actor.pn);
      upsertRef(storeRefKind(tab), saved ?? { ...editing, state: 'active' });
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
      setRefs(storeRefKind(tab), await loadRefKind(tab));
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
        {([
          ['programs', t('programs_tab')],
          ['funders', t('funders_tab')],
          ['statuses', t('statuses_tab')],
          ['visit_times', 'ვიზიტის დრო'],
        ] as const).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-md text-sm font-medium ${tab === k ? 'bg-teal-700 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>{label}</button>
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
        <Modal title={tab === 'visit_times' ? 'ვიზიტის დრო' : t(tab === 'programs' ? 'programs_tab' : tab === 'funders' ? 'funders_tab' : 'statuses_tab')} onClose={() => setEditing(null)}>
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
  const { tariffs, employees, programs, funders, statuses, visitTimes, setTariffs } = useStore();
  const actor = useActor();
  const [editing, setEditing] = useState<(Tariff & { _new?: boolean }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [history, setHistory] = useState<Tariff[]>([]);
  const [filters, setFilters] = useState({
    personalNumber: '',
    firstName: '',
    lastName: '',
    programCode: '',
    funderCode: '',
    statusCode: '',
    visitTime: '',
    price: '',
    validFrom: '',
    active: '',
  });
  const notify = (kind: 'ok' | 'err', text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  const canManage = api.canManageReference(actor.role);
  const programName = (code: string) => programs.find(p => p.code === code)?.name ?? code;
  const funderName = (code: string) => funders.find(p => p.code === code)?.name ?? code;
  const statusName = (code: string) => statuses.find(p => p.code === code)?.name ?? code;
  const visitTimeOptions = (visitTimes.filter(x => x.state === 'active').length > 0 ? visitTimes.filter(x => x.state === 'active') : VISIT_TIME_OPTIONS.map(value => ({ id: value, code: value, name: value, state: 'active' as const })))
    .map(x => x.name || x.code);
  const updateFilter = (key: keyof typeof filters, value: string) => setFilters(current => ({ ...current, [key]: value }));
  const contains = (value: string | number | null | undefined, needle: string) =>
    String(value ?? '').toLowerCase().includes(needle.trim().toLowerCase());
  const employeeName = (personalNumber: string) => {
    const employee = employees.find(e => e.personalNumber === personalNumber);
    return effectiveName(employee ?? { fullName: '' });
  };
  const filteredTariffs = tariffs.filter(tariff => {
    const name = employeeName(tariff.personalNumber);
    return (
      contains(tariff.personalNumber, filters.personalNumber) &&
      contains(name.first, filters.firstName) &&
      contains(name.last, filters.lastName) &&
      (!filters.programCode || tariff.programCode === filters.programCode) &&
      (!filters.funderCode || tariff.funderCode === filters.funderCode) &&
      (!filters.statusCode || tariff.statusCode === filters.statusCode) &&
      (!filters.visitTime || tariff.visitTime === filters.visitTime) &&
      contains(Number(tariff.price || 0).toFixed(2), filters.price) &&
      contains(tariff.validFrom, filters.validFrom) &&
      (!filters.active || String(tariff.active) === filters.active)
    );
  });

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
      setTariffs(await api.getTariffs());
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
      setTariffs(await api.getTariffs());
      notify('ok', 'წაშლილია');
      setEditing(null);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader title={t('tariffs')} subtitle={t('tariffs_key_subtitle')} actions={canManage ? (
        <Button onClick={() => setEditing({ id: '', personalNumber: '', programCode: '', funderCode: '', statusCode: '', visitTime: '', price: 0, active: true, validFrom: new Date().toISOString().slice(0,10), _new: true })}>
          <Plus size={16} /> {t('add')}
        </Button>) : undefined} />
      <Card>
        {tariffs.length === 0 ? <Empty text={t('no_data')} /> : (
        <Table>
          <thead><tr>
            <Th>
              <div className="space-y-1 min-w-36">
                <div>{t('personal_number')}</div>
                <Input value={filters.personalNumber} onChange={e => updateFilter('personalNumber', e.target.value)} className="w-full h-8 py-1 text-xs" />
              </div>
            </Th>
            <Th>
              <div className="space-y-1 min-w-32">
                <div>სახელი</div>
                <Input value={filters.firstName} onChange={e => updateFilter('firstName', e.target.value)} className="w-full h-8 py-1 text-xs" />
              </div>
            </Th>
            <Th>
              <div className="space-y-1 min-w-32">
                <div>გვარი</div>
                <Input value={filters.lastName} onChange={e => updateFilter('lastName', e.target.value)} className="w-full h-8 py-1 text-xs" />
              </div>
            </Th>
            <Th>
              <div className="space-y-1 min-w-44">
                <div>{t('program')}</div>
                <Select value={filters.programCode} onChange={e => updateFilter('programCode', e.target.value)} className="w-full h-8 py-1 text-xs">
                  <option value="">ყველა</option>
                  {programs.map(p => <option key={p.id} value={p.code}>{p.name}</option>)}
                </Select>
              </div>
            </Th>
            <Th>
              <div className="space-y-1 min-w-44">
                <div>{t('funder')}</div>
                <Select value={filters.funderCode} onChange={e => updateFilter('funderCode', e.target.value)} className="w-full h-8 py-1 text-xs">
                  <option value="">ყველა</option>
                  {funders.map(p => <option key={p.id} value={p.code}>{p.name}</option>)}
                </Select>
              </div>
            </Th>
            <Th>
              <div className="space-y-1 min-w-36">
                <div>{t('status')}</div>
                <Select value={filters.statusCode} onChange={e => updateFilter('statusCode', e.target.value)} className="w-full h-8 py-1 text-xs">
                  <option value="">ყველა</option>
                  {statuses.map(p => <option key={p.id} value={p.code}>{p.name}</option>)}
                </Select>
              </div>
            </Th>
            <Th>
              <div className="space-y-1 min-w-28">
                <div>ვიზიტის დრო</div>
                <Select value={filters.visitTime} onChange={e => updateFilter('visitTime', e.target.value)} className="w-full h-8 py-1 text-xs">
                  <option value="">ყველა</option>
                  {visitTimeOptions.map(value => <option key={value} value={value}>{value}</option>)}
                </Select>
              </div>
            </Th>
            <Th>
              <div className="space-y-1 min-w-24">
                <div>{t('price')}</div>
                <Input value={filters.price} onChange={e => updateFilter('price', e.target.value)} className="w-full h-8 py-1 text-xs" />
              </div>
            </Th>
            <Th>
              <div className="space-y-1 min-w-32">
                <div>ძალაშია თარიღიდან</div>
                <Input value={filters.validFrom} onChange={e => updateFilter('validFrom', e.target.value)} className="w-full h-8 py-1 text-xs" />
              </div>
            </Th>
            <Th>
              <div className="space-y-1 min-w-28">
                <div>{t('state')}</div>
                <Select value={filters.active} onChange={e => updateFilter('active', e.target.value)} className="w-full h-8 py-1 text-xs">
                  <option value="">ყველა</option>
                  <option value="true">{t('active')}</option>
                  <option value="false">{t('inactive')}</option>
                </Select>
              </div>
            </Th>
          </tr></thead>
          <tbody>
            {filteredTariffs.map(x => {
              const emp = employees.find(e => e.personalNumber === x.personalNumber);
              const name = effectiveName(emp ?? { fullName: '' });
              return (
                <tr key={x.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => canManage && setEditing(x)}>
                  <Td className="font-mono text-xs">{x.personalNumber}</Td>
                  <Td>{name.first || '—'}</Td>
                  <Td>{name.last || '—'}</Td>
                  <Td>{programName(x.programCode)}</Td>
                  <Td>{funderName(x.funderCode)}</Td>
                  <Td>{statusName(x.statusCode)}</Td>
                  <Td>{x.visitTime || '—'}</Td>
                  <Td className="font-medium">{Number(x.price || 0).toFixed(2)}</Td>
                  <Td className="text-xs">{formatDateKa(x.validFrom)}</Td>
                  <Td>{x.active ? <Badge tone="green">{t('active')}</Badge> : <Badge tone="slate">{t('inactive')}</Badge>}</Td>
                </tr>
              );
            })}
            {filteredTariffs.length === 0 && (
              <tr>
                <td className="px-4 py-6 border-b border-slate-100 text-center text-slate-400" colSpan={10}>{t('no_data')}</td>
              </tr>
            )}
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
            <Field label="ვიზიტის დრო">
              <Select value={editing.visitTime ?? ''} onChange={e => setEditing({ ...editing, visitTime: e.target.value })}>
                <option value="">{t('dash_placeholder')}</option>
                {visitTimeOptions.map(value => <option key={value} value={value}>{value}</option>)}
              </Select>
            </Field>
            <Field label={t('price')}><Input type="number" value={editing.price} onChange={e => setEditing({ ...editing, price: +e.target.value })} /></Field>
            <Field label="ფასის ძალაში შესვლის თარიღი"><DatePicker value={editing.validFrom ?? ''} onChange={value => setEditing({ ...editing, validFrom: value })} /></Field>
            {!editing._new && history.length > 0 && (
              <div className="pt-2">
                <div className="text-xs font-medium text-slate-600 mb-1">ტარიფის ისტორია</div>
                <div className="border border-slate-200 rounded-md overflow-hidden text-xs">
                  <div className="grid grid-cols-[88px_minmax(170px,1fr)_120px] bg-slate-50 px-3 py-1 font-medium text-slate-600">
                    <div>ფასი</div><div>ძალაშია</div><div>სტატუსი</div>
                  </div>
                  {history.map(h => (
                    <div key={h.id} className="grid grid-cols-[88px_minmax(170px,1fr)_120px] items-center px-3 py-1 border-t border-slate-100">
                      <div className="font-medium">{Number(h.price || 0).toFixed(2)}</div>
                      <div className="whitespace-nowrap">{formatDateKa(h.validFrom)} → {h.validTo ? formatDateKa(h.validTo) : '…'}</div>
                      <div className="text-left">{h.validTo ? <Badge tone="slate">დახურული</Badge> : <Badge tone="green">მიმდინარე</Badge>}</div>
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
