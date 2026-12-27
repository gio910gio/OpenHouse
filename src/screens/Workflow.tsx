import { useState } from 'react';
import { useStore } from '../store';
import { useT } from '../i18n';
import { Card, PageHeader, Button, Select, Badge, Table, Th, Td, Empty, Input } from '../ui/primitives';
import { Field, Modal } from './BasicScreens';
import type { Deviation, DeviationKind } from '../types';
import { Play, CheckCircle2, XCircle, Lock, Plus, FileDown } from 'lucide-react';
import { YEARS } from '../lib/months';

const KIND_LABEL: Record<DeviationKind, string> = {
  visits_gt_plan: 'deviation_visits_gt',
  price_differs: 'deviation_price',
  child_outside_plan: 'deviation_outside',
  visits_lt_plan: 'deviation_visits_lt',
};

export function Comparison() {
  const t = useT();
  const { deviations, employees, children, runComparison, resolveDeviation } = useStore();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [resolve, setResolve] = useState<{ dev: Deviation; action: 'approved' | 'rejected' } | null>(null);
  const [note, setNote] = useState('');

  const [runError, setRunError] = useState('');
  const list = deviations.filter(d => d.year === year && d.month === month);

  return (
    <div>
      <PageHeader title={t('comparison')} actions={
        <Button onClick={() => { setRunError(''); runComparison(year, month).catch(() => setRunError('გეგმა ბაზიდან ვერ ჩაიტვირთა, სცადეთ თავიდან')); }}><Play size={16} /> {t('run_comparison')}</Button>
      } />
      <Card className="p-4 mb-4 flex gap-2">
        <Select value={year} onChange={e => setYear(+e.target.value)}>
          {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
        </Select>
        <Select value={month} onChange={e => setMonth(+e.target.value)}>
          {Array.from({ length: 12 }, (_, i) => i + 1).map(m => <option key={m} value={m}>{t('month')} {m}</option>)}
        </Select>
      </Card>
      {runError && <Card className="p-4 mb-4 border-red-200 bg-red-50 text-sm text-red-800">{runError}</Card>}
      <Card>
        {list.length === 0 ? <Empty text={t('no_data')} /> : (
          <Table>
            <thead><tr>
              <Th>{t('kind')}</Th><Th>{t('specialist')}</Th><Th>{t('child')}</Th><Th>{t('program')}</Th>
              <Th>{t('plan_v')}</Th><Th>{t('report_v')}</Th><Th>{t('tariff')}</Th><Th>{t('report_price')}</Th>
              <Th>{t('state')}</Th><Th>{t('actions')}</Th>
            </tr></thead>
            <tbody>
              {list.map(d => {
                const emp = employees.find(e => e.personalNumber === d.employeePn);
                const child = children.find(c => c.personalNumber === d.childPn);
                return (
                  <tr key={d.id} className={!d.required ? 'bg-slate-50' : ''}>
                    <Td><Badge tone={d.kind === 'visits_lt_plan' ? 'slate' : 'amber'}>{t(KIND_LABEL[d.kind])}</Badge></Td>
                    <Td>{emp?.fullName}</Td>
                    <Td>{child?.fullName}</Td>
                    <Td className="font-mono text-xs">{d.programCode}/{d.funderCode}/{d.statusCode}</Td>
                    <Td>{d.planVisits}</Td>
                    <Td className={d.reportVisits > d.planVisits ? 'text-red-600 font-medium' : ''}>{d.reportVisits}</Td>
                    <Td>{d.tariffPrice.toFixed(2)}</Td>
                    <Td className={d.reportPrice !== d.tariffPrice ? 'text-amber-700 font-medium' : ''}>{d.reportPrice.toFixed(2)}</Td>
                    <Td><Badge tone={d.state === 'approved' ? 'green' : d.state === 'rejected' ? 'red' : 'amber'}>{t(d.state)}</Badge></Td>
                    <Td>
                      {d.state === 'pending' && d.required && (
                        <div className="flex gap-1">
                          <button onClick={() => { setResolve({ dev: d, action: 'approved' }); setNote(''); }} className="p-1 text-green-600 hover:bg-green-50 rounded"><CheckCircle2 size={16} /></button>
                          <button onClick={() => { setResolve({ dev: d, action: 'rejected' }); setNote(''); }} className="p-1 text-red-600 hover:bg-red-50 rounded"><XCircle size={16} /></button>
                        </div>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      {resolve && (
        <Modal title={resolve.action === 'approved' ? t('approve') : t('reject')} onClose={() => setResolve(null)}>
          <div className="space-y-3">
            <Field label={t('comment')}>
              <Input value={note} onChange={e => setNote(e.target.value)} placeholder={t('reason_placeholder')} />
            </Field>
            <div className="flex gap-2 pt-2">
              <Button variant={resolve.action === 'approved' ? 'primary' : 'danger'} onClick={() => { resolveDeviation(resolve.dev.id, resolve.action, note); setResolve(null); }}>
                {resolve.action === 'approved' ? t('confirm_approve') : t('confirm_reject')}
              </Button>
              <Button variant="secondary" onClick={() => setResolve(null)}>{t('close')}</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function Corrections() {
  const t = useT();
  const { deviations, reports, employees, children, upsertReport, currentUserPn, addAudit } = useStore();
  const rejected = deviations.filter(d => d.state === 'rejected');
  const user = employees.find(e => e.personalNumber === currentUserPn);
  const mine = user?.role === 'specialist' ? rejected.filter(d => d.employeePn === user.personalNumber) : rejected;

  const fixReport = (dev: typeof rejected[0]) => {
    const report = reports.find(r => r.year === dev.year && r.month === dev.month && r.employeePn === dev.employeePn);
    if (!report) return;
    const updated = {
      ...report,
      state: 'in_correction' as const,
      items: report.items.map(i =>
        i.childPn === dev.childPn && i.programCode === dev.programCode && i.funderCode === dev.funderCode && i.statusCode === dev.statusCode
          ? { ...i, correctionMode: true } : i),
    };
    upsertReport(updated);
    addAudit({ actorPn: currentUserPn ?? '', action: 'correction_opened', entity: 'report_item', entityId: report.id, details: { devId: dev.id } });
  };

  return (
    <div>
      <PageHeader title={t('corrections')} subtitle={t('rejected_awaiting')} />
      <Card>
        {mine.length === 0 ? <Empty text={t('no_data')} /> : (
          <Table>
            <thead><tr><Th>{t('period')}</Th><Th>{t('specialist')}</Th><Th>{t('child')}</Th><Th>{t('kind')}</Th><Th>{t('note')}</Th><Th>{t('actions')}</Th></tr></thead>
            <tbody>
              {mine.map(d => {
                const emp = employees.find(e => e.personalNumber === d.employeePn);
                const child = children.find(c => c.personalNumber === d.childPn);
                return (
                  <tr key={d.id}>
                    <Td>{d.year}-{String(d.month).padStart(2, '0')}</Td>
                    <Td>{emp?.fullName}</Td>
                    <Td>{child?.fullName}</Td>
                    <Td><Badge tone="red">{t(KIND_LABEL[d.kind])}</Badge></Td>
                    <Td className="text-xs text-slate-600">{d.resolutionNote}</Td>
                    <Td><Button variant="secondary" onClick={() => fixReport(d)}>{t('open_correction')}</Button></Td>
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

export function MonthClosing() {
  const t = useT();
  const { closings, deviations, currentUserPn, closeMonth } = useStore();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [err, setErr] = useState<string | null>(null);
  const closing = closings.find(c => c.year === year && c.month === month);
  const blockers = deviations.filter(d => d.year === year && d.month === month && d.required && d.state === 'pending');

  const close = () => {
    setErr(null);
    const res = closeMonth(year, month, currentUserPn ?? '');
    if (!res.ok) setErr(res.reason ?? t('cannot_close'));
  };

  return (
    <div>
      <PageHeader title={t('month_closing')} />
      <Card className="p-6 max-w-2xl">
        <div className="flex gap-2 mb-4">
          <Select value={year} onChange={e => setYear(+e.target.value)}>
            {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
          </Select>
          <Select value={month} onChange={e => setMonth(+e.target.value)}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map(m => <option key={m} value={m}>{t('month')} {m}</option>)}
          </Select>
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between py-2 border-b">
            <span className="text-sm text-slate-600">{t('state')}</span>
            {closing?.closed ? <Badge tone="green"><Lock size={12} /> {t('closed')}</Badge> : <Badge tone="blue">{t('open')}</Badge>}
          </div>
          <div className="flex items-center justify-between py-2 border-b">
            <span className="text-sm text-slate-600">{t('unresolved_blockers')}</span>
            <Badge tone={blockers.length > 0 ? 'red' : 'green'}>{blockers.length}</Badge>
          </div>
          {closing?.closed && (
            <div className="text-xs text-slate-500">{t('closed_by')} {closing.closedBy} · {closing.closedAt}</div>
          )}
          {err && <div className="text-sm text-red-600">{err}</div>}
          {!closing?.closed && (
            <Button onClick={close} disabled={blockers.length > 0}><Lock size={16} /> {t('close_month')}</Button>
          )}
        </div>
      </Card>
    </div>
  );
}

export function MonthlyReport() {
  const t = useT();
  const { reports, employees, children } = useStore();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [groupBy, setGroupBy] = useState<'specialist' | 'child' | 'program' | 'funder'>('specialist');

  const periodReports = reports.filter(r => r.year === year && r.month === month);
  const rows = periodReports.flatMap(r => r.items.map(i => ({
    pn: r.employeePn, ...i,
  })));

  const groups = rows.reduce<Record<string, { key: string; visits: number; amount: number }>>((acc, row) => {
    const emp = employees.find(e => e.personalNumber === row.pn);
    const child = children.find(c => c.personalNumber === row.childPn);
    const key = groupBy === 'specialist' ? emp?.fullName ?? row.pn
      : groupBy === 'child' ? child?.fullName ?? row.childPn
      : groupBy === 'program' ? row.programCode : row.funderCode;
    if (!acc[key]) acc[key] = { key, visits: 0, amount: 0 };
    acc[key].visits += row.visits;
    acc[key].amount += row.visits * row.price;
    return acc;
  }, {});

  return (
    <div>
      <PageHeader title={t('monthly_report')} actions={
        <Button variant="secondary"><FileDown size={16} /> {t('export')} Excel/PDF</Button>
      } />
      <Card className="p-4 mb-4 flex gap-2 flex-wrap">
        <Select value={year} onChange={e => setYear(+e.target.value)}>
          {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
        </Select>
        <Select value={month} onChange={e => setMonth(+e.target.value)}>
          {Array.from({ length: 12 }, (_, i) => i + 1).map(m => <option key={m} value={m}>{t('month')} {m}</option>)}
        </Select>
        <Select value={groupBy} onChange={e => setGroupBy(e.target.value as typeof groupBy)}>
          <option value="specialist">{t('group_by_specialist')}</option>
          <option value="child">{t('group_by_child')}</option>
          <option value="program">{t('group_by_program')}</option>
          <option value="funder">{t('group_by_funder')}</option>
        </Select>
      </Card>
      <Card>
        {Object.values(groups).length === 0 ? <Empty text={t('no_data')} /> : (
          <Table>
            <thead><tr><Th>{t('group')}</Th><Th>{t('visits')}</Th><Th>{t('amount')}</Th></tr></thead>
            <tbody>
              {Object.values(groups).map(g => (
                <tr key={g.key}>
                  <Td className="font-medium">{g.key}</Td>
                  <Td>{g.visits}</Td>
                  <Td className="font-medium">{g.amount.toFixed(2)}</Td>
                </tr>
              ))}
              <tr className="bg-slate-50">
                <Td className="font-semibold">{t('total')}</Td>
                <Td className="font-semibold">{Object.values(groups).reduce((s, g) => s + g.visits, 0)}</Td>
                <Td className="font-semibold">{Object.values(groups).reduce((s, g) => s + g.amount, 0).toFixed(2)}</Td>
              </tr>
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

export function Payroll() {
  const t = useT();
  const { payroll, employees, computePayroll, addManualPayroll, currentUserPn } = useStore();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [manual, setManual] = useState<{ employeePn: string; gross: number; comment: string } | null>(null);
  const user = employees.find(e => e.personalNumber === currentUserPn);
  const canAddManual = user && (user.role === 'director' || user.role === 'admin');

  const list = payroll.filter(p => p.year === year && p.month === month);

  return (
    <div>
      <PageHeader title={t('payroll')} actions={
        <>
          <Button onClick={() => computePayroll(year, month)}><Play size={16} /> {t('compute')}</Button>
          {canAddManual && <Button variant="secondary" onClick={() => setManual({ employeePn: '', gross: 0, comment: '' })}><Plus size={16} /> {t('manual_addition')}</Button>}
          <Button variant="secondary"><FileDown size={16} /> {t('export')}</Button>
        </>
      } />
      <Card className="p-4 mb-4 flex gap-2">
        <Select value={year} onChange={e => setYear(+e.target.value)}>
          {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
        </Select>
        <Select value={month} onChange={e => setMonth(+e.target.value)}>
          {Array.from({ length: 12 }, (_, i) => i + 1).map(m => <option key={m} value={m}>{t('month')} {m}</option>)}
        </Select>
      </Card>
      <Card>
        {list.length === 0 ? <Empty text={t('no_data')} /> : (
          <Table>
            <thead><tr><Th>{t('name')}</Th><Th>{t('gross')}</Th><Th>{t('pension')}</Th><Th>{t('income_tax')}</Th><Th>{t('net')}</Th><Th>{' '}</Th></tr></thead>
            <tbody>
              {list.map(p => {
                const emp = employees.find(e => e.personalNumber === p.employeePn);
                return (
                  <tr key={p.id}>
                    <Td>{emp?.fullName}{p.manual && <Badge tone="amber">{t('manual_addition')}</Badge>}</Td>
                    <Td>{p.gross.toFixed(2)}</Td>
                    <Td className="text-slate-500">{p.pension.toFixed(2)}</Td>
                    <Td className="text-slate-500">{p.incomeTax.toFixed(2)}</Td>
                    <Td className="font-semibold">{p.net.toFixed(2)}</Td>
                    <Td className="text-xs text-slate-500">{p.comment}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      {manual && (
        <Modal title={t('manual_addition')} onClose={() => setManual(null)}>
          <div className="space-y-3">
            <Field label={t('name')}>
              <Select value={manual.employeePn} onChange={e => setManual({ ...manual, employeePn: e.target.value })}>
                <option value="">—</option>
                {employees.map(e => <option key={e.id} value={e.personalNumber}>{e.fullName}</option>)}
              </Select>
            </Field>
            <Field label={t('gross')}><Input type="number" value={manual.gross} onChange={e => setManual({ ...manual, gross: +e.target.value })} /></Field>
            <Field label={t('comment')}><Input value={manual.comment} onChange={e => setManual({ ...manual, comment: e.target.value })} /></Field>
            <div className="flex gap-2 pt-2">
              <Button disabled={!manual.employeePn || !manual.comment.trim()} onClick={() => {
                const pension = manual.gross * 0.02;
                const incomeTax = (manual.gross - pension) * 0.20;
                addManualPayroll({ year, month, employeePn: manual.employeePn, gross: manual.gross, pension, incomeTax, net: manual.gross - pension - incomeTax, manual: true, comment: manual.comment });
                setManual(null);
              }}>{t('save')}</Button>
              <Button variant="secondary" onClick={() => setManual(null)}>{t('close')}</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
