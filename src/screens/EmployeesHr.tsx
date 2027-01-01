import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { Card, PageHeader, Button, Input, Select, Badge, Table, Th, Td, Empty } from '../ui/primitives';
import type { RefItem, Role, FixedSalaryVersion, Tariff, Employee, EmploymentPeriod } from '../types';
import { Plus, Upload, ArrowLeft, Check, Clock, Pencil, Trash2, FileDown, AlertTriangle, RefreshCw, Loader2 } from 'lucide-react';
import * as api from '../lib/api';
import { ROLE_LABEL, canManageEmployee, cleanPhone, effectiveName, errorText, includesFilter, manageableRoles, todayIso } from '../lib/common';
import { Field, Modal, ToastBar, useActor, useToast } from '../ui/shared';
import {
  downloadEmployeesTemplate,
  parseEmployeesExcel,
  type ParsedEmployeeRow,
  type ParseError,
} from '../lib/excel';
import { DatePicker, formatDateKa } from '../ui/DatePicker';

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

type PersonLookupState = 'idle' | 'loading' | 'found' | 'not-found' | 'error';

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

function canEdit(role: Role) {
  return role === 'manager' || role === 'director' || role === 'admin';
}
function canSetFixedSalary(role: Role) {
  return role === 'director' || role === 'admin';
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
    phone: cleanPhone(form.phone),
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

export function EmployeesHr() {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (selectedId) {
    return <EmployeeCard id={selectedId} onBack={() => setSelectedId(null)} />;
  }

  return <EmployeesList onOpen={setSelectedId} />;
}

function EmployeesList({ onOpen }: { onOpen: (id: string) => void }) {
  const { employees, refreshPeople, upsertEmployee } = useStore();
  const actor = useActor();
  const [createOpen, setCreateOpen] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const { toast, notify } = useToast();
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

  const createEmployee = async (form: EmployeeForm) => {
    const employee = formToEmployee(form);
    if (employees.some(e => e.personalNumber === employee.personalNumber)) {
      throw new Error('პირადი ნომერი უკვე არსებობს');
    }
    if (employee.email && employees.some(e => (e.email ?? '').toLowerCase() === employee.email?.toLowerCase())) {
      throw new Error('ელფოსტა უკვე არსებობს');
    }
    upsertEmployee(await api.createEmployee(employee, actor.pn));
    notify('ok', 'თანამშრომელი დამატებულია');
    setCreateOpen(false);
  };

  const openDelete = async (employee: Employee) => {
    try {
      const hasReferences = await api.checkEmployeeHasReferences(employee.personalNumber);
      if (hasReferences) {
        notify('err', 'წაშლა შეუძლებელია — არსებობს დაკავშირებული ჩანაწერები');
        return;
      }
      setDeleteReason('');
      setDeleteTarget(employee);
    } catch (err) {
      notify('err', errorText(err));
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    if (!deleteReason.trim()) {
      notify('err', 'მიზეზი სავალდებულოა');
      return;
    }
    setDeleteBusy(true);
    try {
      await api.softDeleteEmployee(deleteTarget.id, deleteReason, actor.pn);
      await refreshPeople();
      notify('ok', 'წაშლილია');
      setDeleteTarget(null);
      setDeleteReason('');
    } catch (err) {
      notify('err', errorText(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const employeeFromExcelRow = (row: ParsedEmployeeRow, current?: Employee): Employee => {
    const currentName = current ? effectiveName(current) : { first: '', last: '' };
    const firstName = row.firstName ?? current?.firstName ?? currentName.first;
    const lastName = row.lastName ?? current?.lastName ?? currentName.last;
    const fullName = `${firstName ?? ''} ${lastName ?? ''}`.trim();
    return {
      id: current?.id ?? makeLocalId(),
      personalNumber: row.personalNumber,
      fullName,
      firstName,
      lastName,
      email: row.email ?? current?.email,
      phone: row.phone ?? current?.phone,
      language: current?.language ?? 'ka',
      status: current?.status ?? 'active',
      role: row.role ?? current?.role ?? 'specialist',
      active: current?.active ?? true,
      mustChangePassword: current?.mustChangePassword ?? true,
      hireDate: current?.hireDate ?? null,
      leaveDate: current?.leaveDate ?? null,
      accountStatus: row.accountStatus ?? current?.accountStatus ?? 'active',
      pensionEnrolled: row.pensionEnrolled ?? current?.pensionEnrolled ?? false,
      iban: row.iban ?? current?.iban ?? null,
      hasFixedSalary: row.hasFixedSalary ?? current?.hasFixedSalary ?? false,
      hasPerVisit: row.hasPerVisit ?? current?.hasPerVisit ?? true,
      hasBonus: row.hasBonus ?? current?.hasBonus ?? false,
    };
  };

  const importEmployees = async (rowsToImport: ParsedEmployeeRow[]) => {
    let added = 0;
    let updated = 0;
    const byPn = new Map(employees.map(e => [e.personalNumber, e]));

    // თარიღები „დასაქმების ისტორიაში“ იწერება; ბარათზე იქიდან გადადის
    const saveDates = async (employee: Employee, row: ParsedEmployeeRow) => {
      if (!row.hireDate && !row.leaveDate) return;
      const [latest] = await api.getEmploymentPeriods(employee.id);
      const hireDate = row.hireDate ?? latest?.hireDate;
      const leaveDate = row.leaveDate ?? latest?.leaveDate ?? null;
      if (!hireDate) throw new Error('წასვლის თარიღს დაქირავების თარიღიც სჭირდება');
      if (leaveDate && leaveDate <= hireDate) throw new Error('წასვლის თარიღი დაქირავების თარიღზე გვიანი უნდა იყოს');
      if (!latest) await api.addEmploymentPeriod({ employeeId: employee.id, hireDate, leaveDate, comment: 'Excel-იდან' }, actor.pn);
      else if (latest.hireDate !== hireDate || latest.leaveDate !== leaveDate) await api.updateEmploymentPeriod(latest.id, { hireDate, leaveDate }, actor.pn);
    };

    try {
      for (const row of rowsToImport) {
        const current = byPn.get(row.personalNumber);
        const next = employeeFromExcelRow(row, current);
        try {
          const saved = current ? await api.updateEmployee(next, actor.pn) ?? next : await api.createEmployee(next, actor.pn);
          await saveDates(saved, row);
          const hrPatch: Parameters<typeof api.updateEmployeeHr>[1] = {};
          if (row.accountStatus !== undefined) hrPatch.accountStatus = row.accountStatus;
          if (current) {
            if (row.pensionEnrolled !== undefined) hrPatch.pensionEnrolled = row.pensionEnrolled;
            if (row.iban !== undefined) hrPatch.iban = row.iban;
            if (row.hasFixedSalary !== undefined) hrPatch.hasFixedSalary = row.hasFixedSalary;
            if (row.hasPerVisit !== undefined) hrPatch.hasPerVisit = row.hasPerVisit;
            if (row.hasBonus !== undefined) hrPatch.hasBonus = row.hasBonus;
          }
          if (Object.keys(hrPatch).length > 0) await api.updateEmployeeHr(saved.id, hrPatch, actor.pn);
        } catch (e) {
          throw new Error(`სტრიქონი ${row.rowNumber}: ${errorText(e)}. მანამდე შენახულია ${added + updated} ჩანაწერი, დანარჩენი არ ატვირთულა.`);
        }
        if (current) updated++; else added++;
      }
    } finally {
      await refreshPeople();
    }
    notify('ok', `Excel ატვირთვა: დამატებული ${added} · განახლებული ${updated}`);
    setExcelOpen(false);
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
      <PageHeader title="თანამშრომლები" subtitle="თანამშრომლის ბარათი, როლი, ხელფასი და მუშაობის პერიოდი" actions={
        canEdit(actor.role) ? (
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setExcelOpen(true)}>
              <Upload size={16} /> Excel-ით ატვირთვა
            </Button>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus size={16} /> ახალი თანამშრომელი
            </Button>
          </div>
        ) : undefined
      } />

      <Card>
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
                          <span className="text-xs text-slate-500">{formatDateKa(e.leaveDate)}</span>
                        )}
                      </div>
                    </Td>
                    <Td className="text-xs">{formatDateKa(e.hireDate)}</Td>
                    <Td className="text-xs">{formatDateKa(e.leaveDate)}</Td>
                    <Td>{e.pensionEnrolled ? <Check size={14} className="text-emerald-600" /> : <span className="text-slate-400">✗</span>}</Td>
                    <Td>{e.iban ? <Check size={14} className="text-emerald-600" /> : <span className="text-slate-400">—</span>}</Td>
                    <Td>
                      <div className="flex items-center gap-1">
                        <button className="p-1.5 rounded hover:bg-slate-100" title="რედაქტირება" onClick={ev => { ev.stopPropagation(); onOpen(e.id); }}>
                          <Pencil size={14} />
                        </button>
                        {canManageEmployee(actor.role, e) && e.personalNumber !== actor.pn && (
                          <button
                            className="p-1.5 rounded text-red-600 hover:bg-red-50"
                            title="წაშლა"
                            onClick={ev => { ev.stopPropagation(); void openDelete(e); }}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </Td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={10} className="px-4 py-10 text-center text-sm text-slate-400">მონაცემები არ მოიძებნა</td></tr>}
            </tbody>
          </Table>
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
      {excelOpen && (
        <EmployeesExcelModal
          existing={employees}
          onApply={importEmployees}
          onClose={() => setExcelOpen(false)}
        />
      )}
      {deleteTarget && (
        <Modal title="თანამშრომლის წაშლა" onClose={() => deleteBusy ? undefined : setDeleteTarget(null)}>
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              {deleteTarget.fullName} — {deleteTarget.personalNumber}
            </p>
            <Field label="მიზეზი">
              <textarea
                rows={4}
                value={deleteReason}
                onChange={e => setDeleteReason(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                placeholder="სავალდებულო კომენტარი"
                disabled={deleteBusy}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleteBusy}>გაუქმება</Button>
              <Button variant="danger" onClick={confirmDelete} disabled={deleteBusy || !deleteReason.trim()}>
                <Trash2 size={14} /> დადასტურება
              </Button>
            </div>
          </div>
        </Modal>
      )}
      <ToastBar toast={toast} />
    </div>
  );
}

type Tab = 'basic' | 'comp' | 'tariffs' | 'visits' | 'payroll';

function EmployeesExcelModal({
  existing,
  onApply,
  onClose,
}: {
  existing: Employee[];
  onApply: (rows: ParsedEmployeeRow[]) => Promise<void>;
  onClose: () => void;
}) {
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState<ParsedEmployeeRow[]>([]);
  const [errors, setErrors] = useState<ParseError[]>([]);
  const [busy, setBusy] = useState(false);

  const existingByPn = useMemo(() => new Map(existing.map(e => [e.personalNumber, e])), [existing]);
  const validationErrors = useMemo<ParseError[]>(() => {
    const result: ParseError[] = [];
    const existingEmailOwners = new Map<string, string>();
    existing.forEach(e => {
      if (e.email) existingEmailOwners.set(e.email.toLowerCase(), e.personalNumber);
    });
    const parsedEmailOwners = new Map<string, string>();

    parsed.forEach(row => {
      const current = existingByPn.get(row.personalNumber);
      if (!current && !row.firstName?.trim()) result.push({ row: row.rowNumber, message: 'ახალ თანამშრომელს სახელი სჭირდება' });
      if (!current && !row.lastName?.trim()) result.push({ row: row.rowNumber, message: 'ახალ თანამშრომელს გვარი სჭირდება' });

      if (row.email) {
        const email = row.email.toLowerCase();
        const existingOwner = existingEmailOwners.get(email);
        if (existingOwner && existingOwner !== row.personalNumber) {
          result.push({ row: row.rowNumber, message: `ელფოსტა უკვე გამოიყენება: ${row.email}` });
        }
        const parsedOwner = parsedEmailOwners.get(email);
        if (parsedOwner && parsedOwner !== row.personalNumber) {
          result.push({ row: row.rowNumber, message: `ელფოსტა ფაილში მეორდება: ${row.email}` });
        }
        parsedEmailOwners.set(email, row.personalNumber);
      }
    });

    return result;
  }, [existing, existingByPn, parsed]);

  const allErrors = [...errors, ...validationErrors];
  const wouldAdd = parsed.filter(p => !existingByPn.has(p.personalNumber)).length;
  const wouldUpdate = parsed.length - wouldAdd;

  const onFile = async (file: File) => {
    setFileName(file.name);
    setParsing(true);
    setErrors([]);
    setParsed([]);
    try {
      const result = await parseEmployeesExcel(file);
      setParsed(result.rows);
      setErrors(result.errors);
    } catch (err) {
      setErrors([{ row: 0, message: errorText(err) }]);
    } finally {
      setParsing(false);
    }
  };

  const apply = async () => {
    setBusy(true);
    try {
      await onApply(parsed);
    } catch (e) {
      setErrors([{ row: 0, message: errorText(e) }]);
      setParsed([]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Excel ატვირთვა — თანამშრომლები" onClose={busy ? () => undefined : onClose}>
      <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
        <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-xs text-slate-700 leading-relaxed">
          <div className="font-medium mb-1">წესი:</div>
          <ul className="list-disc list-inside space-y-0.5">
            <li>თანამშრომელი პირადი ნომრით იძებნება</li>
            <li>ახალი → ემატება, არსებული → ახლდება</li>
            <li><strong>ცარიელი უჯრები იგნორდება</strong> — ძველი მონაცემი რჩება</li>
            <li>ძველი ჩანაწერები არ იშლება Excel-ში არყოფნისთვის</li>
            <li>ახალ თანამშრომელზე სახელი და გვარი სავალდებულოა</li>
          </ul>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={downloadEmployeesTemplate}>
            <FileDown size={14} /> შაბლონის ჩამოტვირთვა
          </Button>
          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium bg-teal-700 text-white hover:bg-teal-800 cursor-pointer">
            <Upload size={14} /> ფაილის არჩევა
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onFile(f); }} />
          </label>
          {fileName && <span className="text-xs text-slate-600 self-center">{fileName}</span>}
        </div>

        {parsing && <div className="text-sm text-slate-500">იტვირთება...</div>}

        {!parsing && (parsed.length > 0 || allErrors.length > 0) && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-emerald-50 border border-emerald-200 rounded-md py-2">
                <div className="text-lg font-semibold text-emerald-700">+ {wouldAdd}</div>
                <div className="text-xs text-emerald-700">დაემატება</div>
              </div>
              <div className="bg-blue-50 border border-blue-200 rounded-md py-2">
                <div className="text-lg font-semibold text-blue-700">↻ {wouldUpdate}</div>
                <div className="text-xs text-blue-700">განახლდება</div>
              </div>
              <div className="bg-red-50 border border-red-200 rounded-md py-2">
                <div className="text-lg font-semibold text-red-700">! {allErrors.length}</div>
                <div className="text-xs text-red-700">შეცდომა</div>
              </div>
            </div>

            {allErrors.length > 0 && (
              <div className="border border-red-200 rounded-md max-h-48 overflow-y-auto">
                <div className="px-3 py-2 bg-red-50 text-xs font-medium text-red-800 border-b border-red-200 flex items-center gap-1">
                  <AlertTriangle size={12} /> შეცდომები
                </div>
                <table className="w-full text-xs">
                  <tbody>
                    {allErrors.map((error, i) => (
                      <tr key={i} className="border-b border-red-100 last:border-0">
                        <td className="px-3 py-1 font-mono text-red-700 w-20">{error.row ? `სტრ. ${error.row}` : '—'}</td>
                        <td className="px-3 py-1 text-red-700">{error.message}</td>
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
                      <th className="px-3 py-1 text-left font-medium">როლი</th>
                      <th className="px-3 py-1 text-left font-medium">სტატუსი</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.slice(0, 10).map(row => {
                      const exists = existingByPn.has(row.personalNumber);
                      const current = existingByPn.get(row.personalNumber);
                      const firstName = row.firstName ?? current?.firstName ?? effectiveName(current ?? {}).first;
                      const lastName = row.lastName ?? current?.lastName ?? effectiveName(current ?? {}).last;
                      return (
                        <tr key={row.rowNumber} className="border-b border-slate-100 last:border-0">
                          <td className="px-3 py-1 font-mono">{row.personalNumber}</td>
                          <td className="px-3 py-1">{`${firstName ?? ''} ${lastName ?? ''}`.trim() || '—'}</td>
                          <td className="px-3 py-1">{ROLE_LABEL[row.role ?? current?.role ?? 'specialist']}</td>
                          <td className="px-3 py-1">
                            {exists ? <Badge tone="blue">↻ განახლება</Badge> : <Badge tone="green">+ ახალი</Badge>}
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
          <Button onClick={apply} disabled={busy || parsing || parsed.length === 0 || allErrors.length > 0}>
            {busy ? 'მუშავდება...' : `დადასტურება (${parsed.length})`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

const refName = (list: RefItem[], code: string) => list.find(x => x.code === code)?.name || code;

function EmployeeCard({ id, onBack }: { id: string; onBack: () => void }) {
  const {
    employees, tariffs, reports, payroll, programs, funders, statuses,
    upsertEmployee,
  } = useStore();
  const actor = useActor();
  const emp = employees.find(e => e.id === id);
  const [tab, setTab] = useState<Tab>('basic');
  const { toast, notify } = useToast();
  const [salaryModal, setSalaryModal] = useState(false);
  const [fsv, setFsv] = useState<FixedSalaryVersion[]>([]);
  const [periods, setPeriods] = useState<EmploymentPeriod[]>([]);
  const [periodModal, setPeriodModal] = useState<{ kind: 'new' | 'edit'; period?: EmploymentPeriod } | null>(null);
  const [profileDraft, setProfileDraft] = useState<EmployeeForm>(() => emp ? employeeToForm(emp) : emptyEmployeeForm());
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);


  const empPn = emp?.personalNumber;
  useEffect(() => {
    let alive = true;
    const failed = (e: unknown) => { if (alive) setLoadError(errorText(e)); };
    setLoadError('');
    api.getFixedSalaryHistory(id).then(list => { if (alive) setFsv(list); }).catch(failed);
    api.getEmploymentPeriods(id).then(list => { if (alive) setPeriods(list); }).catch(failed);
    return () => { alive = false; };
  }, [id]);

  const visitsHistory = useMemo(() => {
    const map = new Map<string, { y: number; m: number; visits: number; children: Set<string>; amount: number }>();
    for (const r of reports) {
      if (r.employeePn !== empPn) continue;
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
  }, [reports, empPn]);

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
  const canEditThis = canManageEmployee(actor.role, emp);
  const canSetSalary = canEditThis && canSetFixedSalary(actor.role);
  const canChangeRole = canEditThis && canSetFixedSalary(actor.role) && emp.personalNumber !== actor.pn;
  const hasOpenPeriod = periods.some(p => p.leaveDate === null);

  const saveProfile = async () => {
    const next = formToEmployee(profileDraft);
    if (!/^\d{11}$/.test(next.personalNumber)) return notify('err', 'პირადი ნომერი უნდა იყოს 11 ციფრი');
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

    setSaving(true);
    try {
      const savedProfile = await api.updateEmployee(updated, actor.pn);
      const savedHr = await api.updateEmployeeHr(emp.id, {
          iban: next.iban,
          pensionEnrolled: next.pensionEnrolled,
          hasFixedSalary: next.hasFixedSalary,
          hasPerVisit: next.hasPerVisit,
          hasBonus: next.hasBonus,
        }, actor.pn);
      upsertEmployee(savedHr ?? savedProfile ?? updated);
      notify('ok', 'შენახულია');
    } catch (e) {
      notify('err', errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const reloadEmploymentPeriods = async () => {
    const list = await api.getEmploymentPeriods(emp.id);
    setPeriods(list);
    const saved = await api.getEmployeeById(emp.id);
    if (saved) upsertEmployee(saved);
    setPeriodModal(null);
    notify('ok', 'შენახულია');
  };

  const empTariffs = tariffs.filter(t => t.personalNumber === emp.personalNumber && (!t.validTo || t.validTo > (t.validFrom ?? '')));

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
                როლის ცვლილება მოლოდინში — {ROLE_LABEL[emp.pendingRole]} ეფექტური {formatDateKa(emp.statusChangeEffective)}
              </Badge>
            )}
          </div>
        </div>
      </div>

      {loadError && <Card className="p-3 mb-4 border-red-200 bg-red-50 text-sm text-red-800">ისტორია ვერ ჩაიტვირთა: {loadError}</Card>}

      <div className="flex gap-1 mb-4 overflow-x-auto border-b border-slate-200">
        {([
          ['basic', 'ძირითადი ინფო'],
          ['comp', 'კომპენსაცია'],
          ['tariffs', 'ტარიფები'],
          ['visits', 'ვიზიტების ისტორია'],
          ['payroll', 'ხელფასების ისტორია'],
        ] as [Tab, string][]).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`shrink-0 px-4 py-2 text-sm font-medium border-b-2 ${tab === k ? 'border-teal-700 text-teal-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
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
              <Select value={profileDraft.role} disabled={!canChangeRole}
                onChange={e => setProfileDraft(prev => ({ ...prev, role: e.target.value as Role }))}>
                {[...new Set([emp.role, ...manageableRoles(actor.role)])].map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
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
              <Button onClick={() => saveProfile()} disabled={saving}>{saving ? 'ინახება...' : 'შენახვა'}</Button>
            </div>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between p-5 border-b border-slate-200">
            <div className="text-sm font-medium text-slate-700">დასაქმების ისტორია</div>
            {canEditThis && (
              <Button
                onClick={() => setPeriodModal({ kind: 'new' })}
                disabled={hasOpenPeriod}
                title={hasOpenPeriod ? 'ახალი პერიოდის დამატებამდე მიმდინარე პერიოდს მიუთითეთ დასრულების თარიღი' : 'ახალი პერიოდი'}
              >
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
                    <Td className="text-xs">{formatDateKa(p.hireDate)}</Td>
                    <Td className="text-xs">{p.leaveDate ? formatDateKa(p.leaveDate) : <Badge tone="green">მიმდინარე</Badge>}</Td>
                    <Td>{p.leaveReason || '—'}</Td>
                    <Td className="text-xs text-slate-500">{p.comment}</Td>
                    <Td>
                      {canEditThis && (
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
                disabled={!canSetSalary}
                onChange={e => setProfileDraft(prev => ({ ...prev, hasFixedSalary: e.target.checked }))} />
              ფიქსირებული ხელფასი
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={profileDraft.hasPerVisit}
                disabled={!canSetSalary}
                onChange={e => setProfileDraft(prev => ({ ...prev, hasPerVisit: e.target.checked }))} />
              ვიზიტზე დაფუძნებული
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={profileDraft.hasBonus}
                disabled={!canSetSalary}
                onChange={e => setProfileDraft(prev => ({ ...prev, hasBonus: e.target.checked }))} />
              ბონუსი
            </label>
            {canSetSalary && (
              <div className="flex justify-end pt-2">
                <Button onClick={() => saveProfile()} disabled={saving}>{saving ? 'ინახება...' : 'შენახვა'}</Button>
              </div>
            )}
          </Card>

          <Card>
            <div className="flex items-center justify-between p-4 border-b border-slate-200">
              <div className="font-medium text-slate-700">ფიქსირებული ხელფასის ისტორია</div>
              {canSetSalary && (
                <Button onClick={() => setSalaryModal(true)}><Plus size={14} /> ახალი ფიქსირებული ხელფასი</Button>
              )}
            </div>
            {fsv.length === 0 ? <Empty text="ჩანაწერები არ მოიძებნა" /> : (
              <Table>
                <thead><tr><Th>ძალაშია</Th><Th>ძალა იკარგება</Th><Th>თანხა</Th><Th>კომენტარი</Th><Th>შემქმნელი</Th></tr></thead>
                <tbody>
                  {fsv.map(v => (
                    <tr key={v.id}>
                      <Td className="text-xs">{formatDateKa(v.validFrom)}</Td>
                      <Td className="text-xs">{v.validTo ? formatDateKa(v.validTo) : '…'}</Td>
                      <Td className="font-medium">{v.amount.toFixed(2)}</Td>
                      <Td className="text-slate-600">{v.comment || '—'}</Td>
                      <Td>{employees.find(e => e.id === v.createdBy)?.fullName ?? '—'}</Td>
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
                    <Td>{refName(programs, t.programCode)}</Td>
                    <Td>{refName(funders, t.funderCode)}</Td>
                    <Td>{refName(statuses, t.statusCode)}</Td>
                    <Td className="font-medium">{t.price.toFixed(2)}</Td>
                    <Td className="text-xs">{formatDateKa(t.validFrom)}</Td>
                    <Td className="text-xs">{t.validTo ? formatDateKa(t.validTo) : '…'}</Td>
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
            const saved = await api.addFixedSalaryVersion({ employeeId: emp.id, ...data }, actor.pn);
            const hist = await api.getFixedSalaryHistory(emp.id);
            setFsv(hist);
            if (saved) upsertEmployee(saved);
            setProfileDraft(prev => ({ ...prev, hasFixedSalary: true }));
            notify('ok', 'დამატებულია');
            setSalaryModal(false);
          } catch (e) {
            notify('err', errorText(e));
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
  const actor = useActor();
  const [form, setForm] = useState<EmployeeForm>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [personLookupState, setPersonLookupState] = useState<PersonLookupState>('idle');
  const [personLookupMessage, setPersonLookupMessage] = useState('');
  const lookupRequestId = useRef(0);
  const update = <K extends keyof EmployeeForm>(key: K, value: EmployeeForm[K]) => {
    setForm(prev => ({ ...prev, [key]: value }));
  };

  const resetPersonLookup = () => {
    lookupRequestId.current += 1;
    setPersonLookupState('idle');
    setPersonLookupMessage('');
  };

  const lookupPerson = useCallback(async (personalNumber: string) => {
    const pn = personalNumber.trim();
    if (!/^\d{11}$/.test(pn)) {
      resetPersonLookup();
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

      setForm(current => {
        if (current.personalNumber.trim() !== pn) return current;
        return { ...current, firstName: result.firstName, lastName: result.lastName };
      });
      setPersonLookupState('found');
      setPersonLookupMessage('მონაცემები მოიძებნა. საჭიროების შემთხვევაში შეგიძლიათ შეასწოროთ.');
    } catch (lookupError) {
      if (lookupRequestId.current !== requestId) return;
      setPersonLookupState('error');
      setPersonLookupMessage(
        lookupError instanceof Error
          ? `${lookupError.message}. სახელი და გვარი შეგიძლიათ ხელით შეიყვანოთ.`
          : 'RS.GE რეესტრთან დაკავშირება ვერ მოხერხდა. სახელი და გვარი შეგიძლიათ ხელით შეიყვანოთ.',
      );
    }
  }, []);

  useEffect(() => {
    const pn = form.personalNumber.trim();
    if (!/^\d{11}$/.test(pn)) return;
    const timer = window.setTimeout(() => { void lookupPerson(pn); }, 450);
    return () => window.clearTimeout(timer);
  }, [form.personalNumber, lookupPerson]);

  const validate = () => {
    if (!form.personalNumber.trim()) return 'პირადი ნომერი სავალდებულოა';
    if (!/^\d{11}$/.test(form.personalNumber.trim())) return 'პირადი ნომერი უნდა იყოს 11 ციფრი';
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
            <div className="relative">
              <Input
                value={form.personalNumber}
                maxLength={11}
                inputMode="numeric"
                className="w-full pr-11"
                onChange={e => {
                  resetPersonLookup();
                  update('personalNumber', e.target.value.replace(/\D/g, '').slice(0, 11));
                }}
                placeholder="11 ციფრი"
              />
              <button
                type="button"
                title="RS.GE რეესტრში ხელახლა ძებნა"
                aria-label="RS.GE რეესტრში ხელახლა ძებნა"
                onClick={() => { void lookupPerson(form.personalNumber); }}
                disabled={personLookupState === 'loading' || !/^\d{11}$/.test(form.personalNumber.trim())}
                className="absolute inset-y-0 right-1 my-auto inline-flex h-8 w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {personLookupState === 'loading'
                  ? <Loader2 size={16} className="animate-spin" />
                  : <RefreshCw size={16} />}
              </button>
            </div>
            {personLookupMessage && (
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
          <Field label="როლი">
            <Select value={form.role} onChange={e => update('role', e.target.value as Role)}>
              {manageableRoles(actor.role).map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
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
            <input type="checkbox" checked={form.hasFixedSalary} disabled={!canSetFixedSalary(actor.role)} onChange={e => update('hasFixedSalary', e.target.checked)} />
            ფიქსირებული ხელფასი
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.hasPerVisit} onChange={e => update('hasPerVisit', e.target.checked)} />
            ვიზიტზე დაფუძნებული
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.hasBonus} disabled={!canSetFixedSalary(actor.role)} onChange={e => update('hasBonus', e.target.checked)} />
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
              setError(errorText(e));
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
  const [hireDate, setHireDate] = useState(period?.hireDate ?? todayIso());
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
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={kind === 'new' ? 'ახალი დასაქმების პერიოდი' : 'დასაქმების პერიოდის რედაქტირება'} onClose={onClose}>
      <div className="space-y-3">
        {error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        <Field label="მოსვლის თარიღი *">
          <DatePicker value={hireDate} onChange={setHireDate} />
        </Field>
        <Field label="წასვლის თარიღი">
          <DatePicker value={leaveDate} onChange={setLeaveDate} placeholder="აირჩიეთ წასვლის თარიღი" />
          {leaveDate && (
            <p className="mt-1 text-xs text-slate-500">
              წასვლის თვის ბოლომდე — სრული უფლება, მერე მხოლოდ ნახვა. აპში ბოლო დღე: {formatDateKa(api.lastAccessDate(leaveDate))}
            </p>
          )}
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

function FixedSalaryModal({ onClose, onSave }: { onClose: () => void; onSave: (d: { amount: number; validFrom: string; comment: string }) => Promise<void> }) {
  const [amount, setAmount] = useState(0);
  const [validFrom, setValidFrom] = useState(todayIso());
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="ახალი ფიქსირებული ხელფასი" onClose={onClose}>
      <div className="space-y-3">
        <Field label="თანხა"><Input type="number" min={0} step="0.01" value={amount || ''} onChange={e => setAmount(+e.target.value)} /></Field>
        <Field label="ძალაშია თარიღიდან"><DatePicker value={validFrom} onChange={setValidFrom} /></Field>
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

