import { useState } from 'react';
import { useStore } from '../store';
import { useT } from '../i18n';
import { Card, PageHeader, Button, Select, Badge, Table, Th, Td, Empty, Input } from '../ui/primitives';
import { Field, Modal, NotSavedBanner } from '../ui/shared';
import type { DeviationKind } from '../types';
import { Play, Lock, Plus } from 'lucide-react';
import { payrollTaxes } from '../lib/pay';
import { errorText } from '../lib/common';
import { MonthPicker } from '../ui/MonthPicker';
import { usePlan } from '../lib/usePlan';

export const KIND_LABEL: Record<DeviationKind, string> = {
  visits_gt_plan: 'deviation_visits_gt',
  price_differs: 'deviation_price',
  child_outside_plan: 'deviation_outside',
  visits_lt_plan: 'deviation_visits_lt',
};

export function Comparison() {
  const t = useT();
  const { deviations, employees, children, runComparison } = useStore();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [runError, setRunError] = useState('');
  const list = deviations.filter(d => d.year === year && d.month === month);

  return (
    <div>
      <PageHeader title={t('comparison')} actions={
        <Button onClick={() => { setRunError(''); runComparison(year, month).catch(() => setRunError('გეგმა ბაზიდან ვერ ჩაიტვირთა, სცადეთ თავიდან')); }}><Play size={16} /> {t('run_comparison')}</Button>
      } />
      <NotSavedBanner />
      <Card className="p-4 mb-4 flex gap-2">
        <MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} />
      </Card>
      {runError && <Card className="p-4 mb-4 border-red-200 bg-red-50 text-sm text-red-800">{runError}</Card>}
      <Card>
        {list.length === 0 ? <Empty text={t('no_data')} /> : (
          <Table>
            <thead><tr>
              <Th>{t('kind')}</Th><Th>{t('specialist')}</Th><Th>{t('child')}</Th><Th>{t('program')}</Th>
              <Th>{t('plan_v')}</Th><Th>{t('report_v')}</Th><Th>{t('tariff')}</Th><Th>{t('report_price')}</Th>
              <Th>{t('state')}</Th>
            </tr></thead>
            <tbody>
              {list.map(d => {
                const emp = employees.find(e => e.personalNumber === d.employeePn);
                const child = children.find(c => c.personalNumber === d.childPn);
                return (
                  <tr key={d.id} className={!d.required ? 'bg-slate-50' : ''}>
                    <Td><Badge tone={d.kind === 'visits_lt_plan' ? 'slate' : 'amber'}>{t(KIND_LABEL[d.kind])}</Badge></Td>
                    <Td>{emp?.fullName ?? d.employeePn}</Td>
                    <Td>{child?.fullName ?? d.childPn}</Td>
                    <Td className="font-mono text-xs">{d.programCode}/{d.funderCode}/{d.statusCode}</Td>
                    <Td>{d.planVisits}</Td>
                    <Td className={d.reportVisits > d.planVisits ? 'text-red-600 font-medium' : ''}>{d.reportVisits}</Td>
                    <Td>{d.tariffPrice.toFixed(2)}</Td>
                    <Td className={d.reportPrice !== d.tariffPrice ? 'text-amber-700 font-medium' : ''}>{d.reportPrice.toFixed(2)}</Td>
                    <Td><Badge tone={d.state === 'approved' ? 'green' : d.state === 'rejected' ? 'red' : 'amber'}>{t(d.state)}</Badge></Td>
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

export function Corrections() {
  const t = useT();
  const { deviations, employees, children, currentUserPn, previewRole } = useStore();
  const mine = deviations.filter(d => d.state === 'rejected' && (previewRole !== 'specialist' || d.employeePn === currentUserPn));

  return (
    <div>
      <PageHeader title={t('corrections')} subtitle={t('rejected_awaiting')} />
      <NotSavedBanner />
      <Card>
        {mine.length === 0 ? <Empty text={t('no_data')} /> : (
          <Table>
            <thead><tr><Th>{t('period')}</Th><Th>{t('specialist')}</Th><Th>{t('child')}</Th><Th>{t('kind')}</Th><Th>{t('note')}</Th></tr></thead>
            <tbody>
              {mine.map(d => {
                const emp = employees.find(e => e.personalNumber === d.employeePn);
                const child = children.find(c => c.personalNumber === d.childPn);
                return (
                  <tr key={d.id}>
                    <Td>{d.year}-{String(d.month).padStart(2, '0')}</Td>
                    <Td>{emp?.fullName ?? d.employeePn}</Td>
                    <Td>{child?.fullName ?? d.childPn}</Td>
                    <Td><Badge tone="red">{t(KIND_LABEL[d.kind])}</Badge></Td>
                    <Td className="text-xs text-slate-600">{d.resolutionNote}</Td>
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
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const { closed, status } = usePlan(year, month);

  return (
    <div>
      <PageHeader title={t('month_closing')} />
      <Card className="p-6 max-w-2xl space-y-4">
        <MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} />
        <div className="flex items-center justify-between border-b py-2">
          <span className="text-sm text-slate-600">{t('state')}</span>
          {status === 'loading' ? <Badge>იტვირთება...</Badge>
            : status === 'error' ? <Badge tone="red">ვერ ჩაიტვირთა</Badge>
            : closed ? <Badge tone="green"><Lock size={12} /> {t('closed')}</Badge> : <Badge tone="blue">{t('open')}</Badge>}
        </div>
        <p className="text-sm text-slate-500">დახურვის ღილაკი მზადდება: ჯერ აცდენების გადაწყვეტილებები უნდა ინახებოდეს ბაზაში.</p>
      </Card>
    </div>
  );
}

export function Payroll() {
  const t = useT();
  const { payroll, employees, computePayroll, addManualPayroll, previewRole } = useStore();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [manual, setManual] = useState<{ employeePn: string; gross: number; comment: string } | null>(null);
  const [error, setError] = useState('');
  const canAddManual = previewRole === 'director' || previewRole === 'admin';

  const list = payroll.filter(p => p.year === year && p.month === month);

  return (
    <div>
      <PageHeader title={t('payroll')} actions={
        <>
          <Button onClick={() => { setError(''); computePayroll(year, month).catch(e => setError(errorText(e))); }}><Play size={16} /> {t('compute')}</Button>
          {canAddManual && <Button variant="secondary" onClick={() => setManual({ employeePn: '', gross: 0, comment: '' })}><Plus size={16} /> {t('manual_addition')}</Button>}
        </>
      } />
      <NotSavedBanner />
      <Card className="p-4 mb-4 flex gap-2">
        <MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} />
      </Card>
      {error && <Card className="mb-4 border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</Card>}
      <Card>
        {list.length === 0 ? <Empty text={t('no_data')} /> : (
          <Table>
            <thead><tr><Th>{t('name')}</Th><Th>ფიქსირებული</Th><Th>გამომუშავება</Th><Th>ბონუსი</Th><Th>დარიცხული</Th><Th>{t('pension')}</Th><Th>{t('income_tax')}</Th><Th>{t('net')}</Th><Th>{' '}</Th></tr></thead>
            <tbody>
              {list.map(p => {
                const emp = employees.find(e => e.personalNumber === p.employeePn);
                return (
                  <tr key={p.id}>
                    <Td>{emp?.fullName}{p.manual && <Badge tone="amber">{t('manual_addition')}</Badge>}</Td>
                    <Td>{p.fixed.toFixed(2)}</Td>
                    <Td>{p.earned.toFixed(2)}</Td>
                    <Td>{p.bonus.toFixed(2)}</Td>
                    <Td className="font-medium">{p.gross.toFixed(2)}</Td>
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
              <Button disabled={!manual.employeePn || !manual.comment.trim() || !manual.gross} onClick={() => {
                const enrolled = !!employees.find(e => e.personalNumber === manual.employeePn)?.pensionEnrolled;
                addManualPayroll({ year, month, employeePn: manual.employeePn, fixed: 0, earned: 0, bonus: 0, gross: manual.gross, ...payrollTaxes(manual.gross, enrolled), manual: true, comment: manual.comment.trim() });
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
