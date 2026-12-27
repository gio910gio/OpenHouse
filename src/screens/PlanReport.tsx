import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { useT } from '../i18n';
import { Card, PageHeader, Button, Input, Select, Badge, Table, Th, Td, Empty } from '../ui/primitives';
import type { MonthlyPlan, PlanItem, Report, ReportItem, Tariff } from '../types';
import { Plus, Upload, Download, Copy, Trash2 } from 'lucide-react';
import * as api from '../lib/api';

function uid() { return Math.random().toString(36).slice(2, 10); }

function MonthPicker({ year, month, setYear, setMonth }: { year: number; month: number; setYear: (y: number) => void; setMonth: (m: number) => void }) {
  const t = useT();
  return (
    <div className="flex items-center gap-2">
      <Select value={year} onChange={e => setYear(+e.target.value)}>
        {[2024, 2025, 2026].map(y => <option key={y} value={y}>{y}</option>)}
      </Select>
      <Select value={month} onChange={e => setMonth(+e.target.value)}>
        {Array.from({ length: 12 }, (_, i) => i + 1).map(m => <option key={m} value={m}>{t('month')} {m}</option>)}
      </Select>
    </div>
  );
}

export function ManagerPlans() {
  const t = useT();
  const { plans, employees, children, programs, funders, statuses, upsertPlan, currentUserPn, addAudit, addNotification } = useStore();
  const actor = employees.find(e => e.personalNumber === currentUserPn);
  const canManagePlans = actor?.role === 'manager' || actor?.role === 'director' || actor?.role === 'admin';
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [editing, setEditing] = useState<MonthlyPlan | null>(null);
  const monthPlans = plans.filter(p => p.year === year && p.month === month);

  const newPlan = (employeePn: string): MonthlyPlan => ({
    id: uid(), year, month, employeePn, managerPn: currentUserPn ?? '', state: 'draft', items: [],
  });

  return (
    <div>
      <PageHeader title={t('plans')} actions={
        canManagePlans ? <>
          <Button variant="secondary"><Download size={16} /> {t('download_template')}</Button>
          <Button variant="secondary"><Upload size={16} /> {t('upload_excel')}</Button>
        </> : undefined
      } />
      {!canManagePlans && (
        <Card className="p-4 mb-4 border-amber-200 bg-amber-50 text-amber-800 text-sm">
          მენეჯერის გეგმის შექმნა და რედაქტირება შეუძლია მხოლოდ მენეჯერს, დირექტორს ან ადმინისტრატორს.
        </Card>
      )}
      <Card className="p-4 mb-4 flex items-center gap-3">
        <MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} />
        <div className="flex-1" />
        {canManagePlans && (
          <Select onChange={e => { if (e.target.value) setEditing(newPlan(e.target.value)); e.target.value = ''; }}>
            <option value="">+ {t('add_for_specialist')}</option>
            {employees.filter(e => e.role === 'specialist').map(e => <option key={e.id} value={e.personalNumber}>{e.fullName}</option>)}
          </Select>
        )}
      </Card>
      <Card>
        {monthPlans.length === 0 ? <Empty text={t('no_data')} /> : (
          <Table>
            <thead><tr><Th>{t('name')}</Th><Th>{t('items')}</Th><Th>{t('total_visits')}</Th><Th>{t('state')}</Th></tr></thead>
            <tbody>
              {monthPlans.map(p => {
                const emp = employees.find(e => e.personalNumber === p.employeePn);
                const totalVisits = p.items.reduce((s, i) => s + i.visits, 0);
                return (
                  <tr key={p.id} className={canManagePlans ? 'hover:bg-slate-50 cursor-pointer' : ''} onClick={() => canManagePlans && setEditing(p)}>
                    <Td>{emp?.fullName}</Td>
                    <Td>{p.items.length}</Td>
                    <Td className="font-medium">{totalVisits}</Td>
                    <Td><Badge tone={p.state === 'approved' ? 'green' : p.state === 'submitted' ? 'blue' : 'amber'}>{t(p.state)}</Badge></Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      {editing && canManagePlans && (
        <PlanEditor plan={editing} onClose={() => setEditing(null)} onSave={(p) => {
          upsertPlan(p);
          addAudit({ actorPn: currentUserPn ?? '', action: 'plan_saved', entity: 'monthly_plan', entityId: p.id, details: { state: p.state } });
          if (p.state === 'submitted') addNotification({ recipientPn: p.employeePn, title: 'New plan', body: `Plan for ${p.year}-${p.month} assigned` });
          setEditing(null);
        }} children={children} programs={programs} funders={funders} statuses={statuses} />
      )}
    </div>
  );
}

function PlanEditor({ plan, onClose, onSave, children, programs, funders, statuses }: {
  plan: MonthlyPlan; onClose: () => void; onSave: (p: MonthlyPlan) => void;
  children: { id: string; personalNumber: string; fullName: string }[];
  programs: { code: string; name: string }[]; funders: { code: string; name: string }[]; statuses: { code: string; name: string }[];
}) {
  const t = useT();
  const [p, setP] = useState(plan);
  const addRow = () => setP({ ...p, items: [...p.items, { id: uid(), planId: p.id, childPn: '', programCode: '', funderCode: '', statusCode: '', visits: 0, price: 0 }] });
  const updateRow = (id: string, patch: Partial<PlanItem>) => setP({ ...p, items: p.items.map(i => i.id === id ? { ...i, ...patch } : i) });
  const removeRow = (id: string) => setP({ ...p, items: p.items.filter(i => i.id !== id) });

  return (
    <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-lg shadow-xl w-full max-w-5xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="p-5 border-b flex items-center justify-between">
          <div className="font-medium">{t('plans')} — {p.year}-{String(p.month).padStart(2, '0')}</div>
          <Badge tone={p.state === 'approved' ? 'green' : p.state === 'submitted' ? 'blue' : 'amber'}>{t(p.state)}</Badge>
        </div>
        <div className="p-5 overflow-auto flex-1">
          <div className="flex justify-end mb-3"><Button onClick={addRow}><Plus size={16} /> {t('add')}</Button></div>
          <Table>
            <thead><tr>
              <Th>{t('child')}</Th><Th>{t('program')}</Th><Th>{t('funder')}</Th><Th>{t('status')}</Th>
              <Th>{t('visits')}</Th><Th>{t('price')}</Th><Th>{' '}</Th>
            </tr></thead>
            <tbody>
              {p.items.map(item => (
                <tr key={item.id}>
                  <Td><Select value={item.childPn} onChange={e => updateRow(item.id, { childPn: e.target.value })}>
                    <option value="">{t('dash_placeholder')}</option>{children.map(c => <option key={c.id} value={c.personalNumber}>{c.fullName}</option>)}
                  </Select></Td>
                  <Td><Select value={item.programCode} onChange={e => updateRow(item.id, { programCode: e.target.value })}>
                    <option value="">{t('dash_placeholder')}</option>{programs.map(x => <option key={x.code} value={x.code}>{x.code}</option>)}
                  </Select></Td>
                  <Td><Select value={item.funderCode} onChange={e => updateRow(item.id, { funderCode: e.target.value })}>
                    <option value="">{t('dash_placeholder')}</option>{funders.map(x => <option key={x.code} value={x.code}>{x.code}</option>)}
                  </Select></Td>
                  <Td><Select value={item.statusCode} onChange={e => updateRow(item.id, { statusCode: e.target.value })}>
                    <option value="">{t('dash_placeholder')}</option>{statuses.map(x => <option key={x.code} value={x.code}>{x.code}</option>)}
                  </Select></Td>
                  <Td><Input type="number" value={item.visits} onChange={e => updateRow(item.id, { visits: +e.target.value })} className="w-20" /></Td>
                  <Td><Input type="number" value={item.price} onChange={e => updateRow(item.id, { price: +e.target.value })} className="w-24" /></Td>
                  <Td><button onClick={() => removeRow(item.id)} className="text-red-600 hover:bg-red-50 p-1 rounded"><Trash2 size={16} /></button></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <div className="p-5 border-t flex gap-2">
          <Button onClick={() => onSave({ ...p, state: 'draft' })}>{t('save')}</Button>
          <Button variant="primary" onClick={() => onSave({ ...p, state: 'submitted' })}>{t('submit')}</Button>
          <div className="flex-1" />
          <Button variant="secondary" onClick={onClose}>{t('close')}</Button>
        </div>
      </div>
    </div>
  );
}

export function SpecialistReport() {
  const t = useT();
  const { reports, children, programs, funders, statuses, tariffs, currentUserPn, upsertReport, addAudit, addNotification, employees, plans } = useStore();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const pn = currentUserPn ?? '';
  const user = employees.find(e => e.personalNumber === pn);
  const isSpecialist = user?.role === 'specialist';
  const [selectedPn, setSelectedPn] = useState(isSpecialist ? pn : '');
  const targetPn = isSpecialist ? pn : selectedPn;
  const [saving, setSaving] = useState(false);
  const [colleagueVisits, setColleagueVisits] = useState<api.ColleagueVisit[]>([]);

  // სპეციალისტი სხვის რეპორტს ვერ კითხულობს; ბაზა აძლევს მხოლოდ სახელს და რაოდენობას.
  useEffect(() => {
    if (!isSpecialist) return;
    let alive = true;
    api.getColleagueVisits(year, month)
      .then(rows => { if (alive) setColleagueVisits(rows); })
      .catch(() => { if (alive) setColleagueVisits([]); });
    return () => { alive = false; };
  }, [isSpecialist, year, month, reports]);

  const existing = reports.find(r => r.year === year && r.month === month && r.employeePn === targetPn);
  const [report, setReport] = useState<Report | null>(existing ?? null);

  useEffect(() => {
    setReport(reports.find(r => r.year === year && r.month === month && r.employeePn === targetPn) ?? null);
  }, [year, month, targetPn, reports]);

  const createNew = () => setReport({ id: uid(), year, month, employeePn: targetPn, state: 'draft', items: [] });

  const copyFromPrev = () => {
    const pm = month === 1 ? 12 : month - 1;
    const py = month === 1 ? year - 1 : year;
    const prev = reports.find(r => r.year === py && r.month === pm && r.employeePn === targetPn);
    if (!prev) return;
    const id = uid();
    setReport({ id, year, month, employeePn: targetPn, state: 'draft', items: prev.items.map(i => ({ ...i, id: uid(), reportId: id })) });
  };

  const specialistTariffs = tariffs.filter(x => x.personalNumber === targetPn && x.active);
  const programName = (code: string) => programs.find(p => p.code === code)?.name ?? code;
  const funderName = (code: string) => funders.find(p => p.code === code)?.name ?? code;
  const statusName = (code: string) => statuses.find(p => p.code === code)?.name ?? code;
  const findTariffForItem = (item: ReportItem) => {
    if (item.tariffId) {
      const byId = specialistTariffs.find(x => x.id === item.tariffId);
      if (byId) return byId;
    }
    return specialistTariffs.find(x =>
      x.programCode === item.programCode &&
      x.funderCode === item.funderCode &&
      x.statusCode === item.statusCode &&
      Number(x.price) === Number(item.price)
    );
  };
  const tariffLabel = (tariff: Tariff) => [
    programName(tariff.programCode),
    funderName(tariff.funderCode),
    statusName(tariff.statusCode),
    tariff.visitTime || null,
    `${Number(tariff.price).toFixed(2)} ₾`,
  ].filter(Boolean).join(' · ');
  const addRow = () => report && setReport({
    ...report,
    items: [...report.items, {
      id: uid(),
      reportId: report.id,
      childPn: '',
      tariffId: null,
      programCode: '',
      funderCode: '',
      statusCode: '',
      visitTime: null,
      visits: 0,
      price: 0,
      overridePrice: false,
      correctionMode: false,
    }],
  });
  const updateRow = (id: string, patch: Partial<ReportItem>) => report && setReport({ ...report, items: report.items.map(i => i.id === id ? { ...i, ...patch } : i) });
  const removeRow = (id: string) => report && setReport({ ...report, items: report.items.filter(i => i.id !== id) });
  const applyTariff = (id: string, tariffId: string) => {
    const tariff = specialistTariffs.find(x => x.id === tariffId);
    if (!tariff) {
      updateRow(id, { tariffId: null, programCode: '', funderCode: '', statusCode: '', visitTime: null, price: 0, overridePrice: false });
      return;
    }
    updateRow(id, {
      tariffId: tariff.id,
      programCode: tariff.programCode,
      funderCode: tariff.funderCode,
      statusCode: tariff.statusCode,
      visitTime: tariff.visitTime ?? null,
      price: tariff.price,
      overridePrice: false,
    });
  };

  const save = async (state: Report['state']) => {
    if (!report) return;
    const r = { ...report, state };
    setSaving(true);
    try {
      const saved = await api.saveReport(r);
      upsertReport(saved);
      setReport(saved);
      addAudit({ actorPn: pn, action: `report_${state}`, entity: 'report', entityId: saved.id, details: {} });
      if (state === 'submitted') {
        const me = employees.find(e => e.personalNumber === pn);
        if (me?.managerPn) addNotification({ recipientPn: me.managerPn, title: 'Report submitted', body: `${me.fullName} submitted ${year}-${month}` });
      }
    } catch (error) {
      alert(error instanceof Error ? error.message : 'რეპორტი ვერ შეინახა');
    } finally {
      setSaving(false);
    }
  };

  const plan = plans.find(p => p.year === year && p.month === month && p.employeePn === targetPn);
  const otherReports = reports.filter(r => r.year === year && r.month === month && r.employeePn !== targetPn);
  const currentChildPns = new Set((report?.items.length ? report.items : plan?.items ?? []).map(i => i.childPn).filter(Boolean));
  const otherReportRows: api.ColleagueVisit[] = isSpecialist ? colleagueVisits : otherReports.flatMap(r =>
    r.items
      .filter(i => currentChildPns.has(i.childPn))
      .map(i => ({
        employeeName: employees.find(e => e.personalNumber === r.employeePn)?.fullName ?? r.employeePn,
        childPn: i.childPn, programCode: i.programCode, visits: i.visits,
      }))
  );
  // იგივე წესს ბაზაც ამოწმებს (save_report)
  const isAdmin = user?.role === 'admin';
  const canEditReport = isAdmin || (targetPn === pn && (!report || report.state === 'draft' || report.state === 'in_correction'));

  return (
    <div>
      <PageHeader title={t('reports')} actions={
        <>
          <Button variant="secondary"><Download size={16} /> {t('download_template')}</Button>
          <Button variant="secondary"><Upload size={16} /> {t('upload_excel')}</Button>
          <Button variant="secondary" onClick={copyFromPrev} disabled={!canEditReport}><Copy size={16} /> {t('previous_month')}</Button>
        </>
      } />
      <Card className="p-4 mb-4 flex items-center gap-3 flex-wrap">
        <MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} />
        {!isSpecialist && (
          <Select value={selectedPn} onChange={e => setSelectedPn(e.target.value)}>
            <option value="">{t('select_specialist')}</option>
            {employees.filter(e => e.role === 'specialist').map(e => <option key={e.id} value={e.personalNumber}>{e.fullName}</option>)}
          </Select>
        )}
        {!report && targetPn && canEditReport && <Button onClick={createNew}><Plus size={16} /> {t('new_report')}</Button>}
        {report && <Badge tone={report.state === 'finalized' ? 'green' : report.state === 'in_correction' ? 'amber' : 'blue'}>{t(report.state)}</Badge>}
      </Card>

      {plan && (
        <Card className="p-4 mb-4 bg-slate-50">
          <div className="text-xs font-medium text-slate-600 mb-2">{t('plan_reference')} ({plan.items.length} {t('rows')})</div>
          <div className="text-xs text-slate-500">
            {plan.items.map(i => `${i.childPn.slice(0, 4)}.. · ${programName(i.programCode)} · ${i.visits}v`).join(' · ')}
          </div>
        </Card>
      )}

      {report ? (
        <Card>
          {canEditReport && <div className="p-4 flex justify-end"><Button onClick={addRow}><Plus size={16} /> {t('add')}</Button></div>}
          <fieldset disabled={!canEditReport} className="min-w-0">
          <Table>
            <thead><tr>
              <Th>{t('child')}</Th><Th>{t('tariff')}</Th><Th>{t('program')}</Th><Th>{t('funder')}</Th><Th>{t('status')}</Th>
              <Th>ვიზიტის დრო</Th><Th>{t('visits')}</Th><Th>{t('price')}</Th><Th>ჯამი</Th><Th>{' '}</Th>
            </tr></thead>
            <tbody>
              {report.items.map(item => {
                const selectedTariff = findTariffForItem(item);
                const total = Number(item.visits || 0) * Number(item.price || 0);
                const child = children.find(c => c.personalNumber === item.childPn);
                return (
                  <tr key={item.id} className={item.correctionMode ? 'bg-amber-50' : ''}>
                    <Td>
                      <div className="min-w-56 space-y-2">
                        <Input
                          value={item.childPn}
                          onChange={e => updateRow(item.id, { childPn: e.target.value })}
                          placeholder="პირადი ნომერი"
                        />
                        <Select value={item.childPn} onChange={e => updateRow(item.id, { childPn: e.target.value })}>
                          <option value="">{t('dash_placeholder')}</option>
                          {children.map(c => <option key={c.id} value={c.personalNumber}>{c.fullName}</option>)}
                        </Select>
                        {child && <div className="text-xs text-slate-500">{child.fullName}</div>}
                      </div>
                    </Td>
                    <Td>
                      <Select value={selectedTariff?.id ?? ''} onChange={e => applyTariff(item.id, e.target.value)} className="min-w-72">
                        <option value="">{t('dash_placeholder')}</option>
                        {specialistTariffs.map(x => <option key={x.id} value={x.id}>{tariffLabel(x)}</option>)}
                      </Select>
                    </Td>
                    <Td className="text-sm font-medium">{item.programCode ? programName(item.programCode) : '—'}</Td>
                    <Td className="text-sm">{item.funderCode ? funderName(item.funderCode) : '—'}</Td>
                    <Td className="text-sm">{item.statusCode ? statusName(item.statusCode) : '—'}</Td>
                    <Td className="text-sm">{item.visitTime || selectedTariff?.visitTime || '—'}</Td>
                    <Td><Input type="number" min={0} value={item.visits} onChange={e => updateRow(item.id, { visits: +e.target.value })} className="w-20" /></Td>
                    <Td className="text-sm font-medium">{Number(item.price || 0).toFixed(2)} ₾</Td>
                    <Td className="text-sm font-medium">{total.toFixed(2)} ₾</Td>
                    <Td><button onClick={() => removeRow(item.id)} className="text-red-600 p-1"><Trash2 size={16} /></button></Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          </fieldset>
          <div className={canEditReport ? 'p-4 border-t flex gap-2' : 'hidden'}>
            <Button onClick={() => save('draft')} disabled={saving}>{saving ? 'იტვირთება...' : t('save')}</Button>
            <Button onClick={() => save('submitted')} disabled={saving}>{t('submit')}</Button>
          </div>
        </Card>
      ) : <Empty text={t('no_data')} />}

      {otherReportRows.length > 0 && (
        <Card className="p-4 mt-4">
          <div className="text-sm font-medium mb-3">{t('same_children_other')}</div>
          <Table>
            <thead><tr><Th>{t('specialist')}</Th><Th>{t('child')}</Th><Th>{t('program')}</Th><Th>{t('visits')}</Th></tr></thead>
            <tbody>
              {otherReportRows.map((row, index) => (
                <tr key={index}>
                  <Td>{row.employeeName}</Td>
                  <Td>{children.find(c => c.personalNumber === row.childPn)?.fullName ?? row.childPn}</Td>
                  <Td>{programName(row.programCode)}</Td>
                  <Td>{row.visits}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="text-xs text-slate-500 mt-2">{t('prices_not_displayed')}</div>
        </Card>
      )}
    </div>
  );
}

export function PreviousMonthCopy() {
  const t = useT();
  return (
    <div>
      <PageHeader title={t('previous_month')} subtitle={t('previous_month_hint')} />
      <Card className="p-8 text-center text-slate-500 text-sm">
        {t('previous_month_inline')}
      </Card>
    </div>
  );
}
