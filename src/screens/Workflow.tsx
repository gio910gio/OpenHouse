import { useState } from 'react';
import { useStore } from '../store';
import { useT } from '../i18n';
import { Card, PageHeader, Button, Select, Badge, Table, Th, Td, Empty, Input } from '../ui/primitives';
import { Field, Modal, NotSavedBanner } from '../ui/shared';
import { Play, Lock, Plus, Unlock } from 'lucide-react';
import { payrollTaxes } from '../lib/pay';
import { errorText } from '../lib/common';
import { getDeviations, reopenMonth } from '../lib/api';
import { MonthPicker } from '../ui/MonthPicker';
import { usePlan } from '../lib/usePlan';

export function MonthClosing() {
  const t = useT();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const { closed, status, reload } = usePlan(year, month);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const label = `${String(month).padStart(2, '0')}.${year}`;

  const reopen = async () => {
    setBusy(true);
    setError('');
    try { await reopenMonth(year, month); setAsking(false); reload(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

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
        <p className="text-sm text-slate-500">დახურვის ღილაკი მზადდება. ის იმუშავებს მხოლოდ მაშინ, როცა თვის ყველა აცდენა გადაწყვეტილია.</p>
        {closed && <Button variant="secondary" onClick={() => { setError(''); setAsking(true); }}><Unlock size={16} /> თვის გახსნა</Button>}
      </Card>
      {asking && (
        <Modal title={`თვის გახსნა — ${label}`} onClose={() => setAsking(false)}>
          <div className="space-y-4 text-sm">
            <p>ნამდვილად გავხსნათ {label}? გახსნილ თვეში წარდგენილი, რეპორტები და აცდენები ისევ შეიცვლება.</p>
            {error && <div role="alert" className="text-red-600">{error}</div>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAsking(false)}>არა</Button>
              <Button disabled={busy} onClick={reopen}>დიახ, გავხსნათ</Button>
            </div>
          </div>
        </Modal>
      )}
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
  const [open, setOpen] = useState(0);
  const compute = async () => {
    setError('');
    try {
      await computePayroll(year, month);
      setOpen((await getDeviations({ year, month })).filter(d => d.kind !== 'price_differs' && d.state !== 'approved').length);
    } catch (e) { setError(errorText(e)); }
  };

  return (
    <div>
      <PageHeader title={t('payroll')} actions={
        <>
          <Button onClick={compute}><Play size={16} /> {t('compute')}</Button>
          {canAddManual && <Button variant="secondary" onClick={() => setManual({ employeePn: '', gross: 0, comment: '' })}><Plus size={16} /> {t('manual_addition')}</Button>}
        </>
      } />
      <NotSavedBanner />
      <Card className="p-4 mb-4 flex gap-2">
        <MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} />
      </Card>
      {open > 0 && list.length > 0 && <Card className="mb-4 border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{open} აცდენა დადასტურებული არ არის. ეს ვიზიტები ჯამში არ შედის.</Card>}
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
