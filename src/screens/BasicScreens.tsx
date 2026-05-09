import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { useT, useLang, Lang } from '../i18n';
import { Card, PageHeader, Button, Input, Select, Badge, Table, Th, Td, Empty } from '../ui/primitives';
import type { Role, RefItem, Tariff, Employee, Child } from '../types';
import { Plus, Trash2, Check } from 'lucide-react';
import * as api from '../lib/api';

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

export function Employees() {
  const t = useT();
  const { employees, loadBasics } = useStore();
  const actor = useActor();
  const [editing, setEditing] = useState<(Employee & { _new?: boolean }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const notify = (kind: 'ok' | 'err', text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  const canManage = api.canManageReference(actor.role);

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      if (editing._new) await api.createEmployee(editing, actor.pn);
      else await api.updateEmployee(editing, actor.pn);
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
      await api.deleteEmployee(editing, actor.pn);
      await loadBasics();
      notify('ok', 'წაშლილია');
      setEditing(null);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader title={t('employees')} actions={canManage ? (
        <Button onClick={() => setEditing({ id: '', personalNumber: '', fullName: '', role: 'specialist', active: true, mustChangePassword: true, _new: true })}>
          <Plus size={16} /> {t('add')}
        </Button>) : undefined} />
      <Card>
        {employees.length === 0 ? <Empty text={t('no_data')} /> : (
        <Table>
          <thead><tr><Th>{t('personal_number')}</Th><Th>{t('name')}</Th><Th>{t('role')}</Th><Th>{t('state')}</Th></tr></thead>
          <tbody>
            {employees.map(e => (
              <tr key={e.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => canManage && setEditing(e)}>
                <Td className="font-mono text-xs">{e.personalNumber}</Td>
                <Td>{e.fullName}</Td>
                <Td><Badge tone="teal">{t(e.role)}</Badge></Td>
                <Td>{e.active ? <Badge tone="green">{t('active')}</Badge> : <Badge tone="slate">{t('inactive')}</Badge>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>)}
      </Card>
      {editing && (
        <Modal title={t('employees')} onClose={() => setEditing(null)}>
          <div className="space-y-3">
            <Field label={t('personal_number')}><Input value={editing.personalNumber} onChange={e => setEditing({ ...editing, personalNumber: e.target.value })} /></Field>
            <Field label={t('name')}><Input value={editing.fullName} onChange={e => setEditing({ ...editing, fullName: e.target.value })} /></Field>
            <Field label={t('role')}>
              <Select value={editing.role} onChange={e => setEditing({ ...editing, role: e.target.value as Role })}>
                <option value="specialist">{t('specialist')}</option>
                <option value="manager">{t('manager')}</option>
                <option value="director">{t('director')}</option>
                <option value="administrator">{t('administrator')}</option>
                <option value="admin">{t('admin')}</option>
              </Select>
            </Field>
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

export function Children() {
  const t = useT();
  const { children, loadBasics } = useStore();
  const actor = useActor();
  const [editing, setEditing] = useState<(Child & { _new?: boolean }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const notify = (kind: 'ok' | 'err', text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  const canManage = api.canManageReference(actor.role);

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      if (editing._new) await api.createChild(editing, actor.pn);
      else await api.updateChild(editing, actor.pn);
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
      await api.deleteChild(editing, actor.pn);
      await loadBasics();
      notify('ok', 'წაშლილია');
      setEditing(null);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'შეცდომა');
    } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader title={t('children')} actions={canManage ? (
        <Button onClick={() => setEditing({ id: '', personalNumber: '', fullName: '', active: true, _new: true })}>
          <Plus size={16} /> {t('add')}
        </Button>) : undefined} />
      <Card>
        {children.length === 0 ? <Empty text={t('no_data')} /> : (
        <Table>
          <thead><tr><Th>{t('personal_number')}</Th><Th>{t('name')}</Th><Th>{t('birth_date')}</Th><Th>{t('state')}</Th></tr></thead>
          <tbody>
            {children.map(c => (
              <tr key={c.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => canManage && setEditing(c)}>
                <Td className="font-mono text-xs">{c.personalNumber}</Td>
                <Td>{c.fullName}</Td>
                <Td>{c.birthDate ?? '—'}</Td>
                <Td>{c.active ? <Badge tone="green">{t('active')}</Badge> : <Badge tone="slate">{t('inactive')}</Badge>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>)}
      </Card>
      {editing && (
        <Modal title={t('children')} onClose={() => setEditing(null)}>
          <div className="space-y-3">
            <Field label={t('personal_number')}><Input value={editing.personalNumber} onChange={e => setEditing({ ...editing, personalNumber: e.target.value })} /></Field>
            <Field label={t('name')}><Input value={editing.fullName} onChange={e => setEditing({ ...editing, fullName: e.target.value })} /></Field>
            <Field label={t('birth_date')}><Input type="date" value={editing.birthDate ?? ''} onChange={e => setEditing({ ...editing, birthDate: e.target.value })} /></Field>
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
