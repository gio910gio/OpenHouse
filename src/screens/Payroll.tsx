import { useCallback, useEffect, useState } from 'react';
import { Lock, Plus } from 'lucide-react';
import { useStore } from '../store';
import { useT } from '../i18n';
import { Badge, Button, Card, Empty, Input, PageHeader, Select, Table, Td, Th } from '../ui/primitives';
import { Field, Modal, ToastBar, useToast } from '../ui/shared';
import { MonthPicker } from '../ui/MonthPicker';
import { MONTHS_FULL } from '../ui/DatePicker';
import type { PayrollAddition, PayrollRow } from '../types';
import * as api from '../lib/api';
import { errorText } from '../lib/common';
import { money, PAYER_NAME, PAYERS } from '../lib/pay';

const HEAD = ['ვიზიტები', 'ფიქსირებული', 'გამომუშავება', 'ბონუსი', 'დამატება', 'დარიცხული', 'საპენსიო', 'საშემოსავლო', 'ხელზე ასაღები'];

type Sums = Omit<PayrollRow, 'employeePn' | 'payer' | 'pensionEnrolled'>;

function Amounts({ row, strong = false }: { row: Sums; strong?: boolean }) {
  const cell = (n: number, className = '') => <Td className={`whitespace-nowrap ${strong ? 'font-semibold' : className}`}>{n.toFixed(2)}</Td>;
  return <><Td className={strong ? 'font-semibold' : ''}>{row.visits}</Td>{cell(row.fixed)}{cell(row.earned)}{cell(row.bonus)}{cell(row.addition)}{cell(row.gross, 'font-medium')}{cell(row.pension, 'text-slate-500')}{cell(row.incomeTax, 'text-slate-500')}{cell(row.net, 'font-semibold')}</>;
}

/** თვის ხელფასი: ღია თვეში წინასწარი გათვლა, დახურულში — შენახული და უცვლელი. */
export function Payroll() {
  const t = useT();
  const { employees } = useStore();
  const { toast, notify } = useToast();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [data, setData] = useState<api.PayrollMonth | null>(null);
  const [additions, setAdditions] = useState<PayrollAddition[]>([]);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(v => v + 1), []);
  const [form, setForm] = useState<{ employeeId: string; amount: string; comment: string } | null>(null);
  const [cancelling, setCancelling] = useState<PayrollAddition | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { setData(null); }, [year, month]);
  useEffect(() => {
    let alive = true;
    setError('');
    Promise.all([api.getPayrollMonth(year, month), api.getPayrollAdditions({ year, month })])
      .then(([d, a]) => { if (alive) { setData(d); setAdditions(a.filter(x => !x.cancelledAt)); } })
      .catch(e => { if (alive) setError(errorText(e)); });
    return () => { alive = false; };
  }, [year, month, version]);

  const nameByPn = (pn: string) => employees.find(e => e.personalNumber === pn)?.fullName ?? pn;
  const nameById = (id: string) => employees.find(e => e.id === id)?.fullName ?? '—';
  const rows = [...(data?.rows ?? [])].sort((a, b) => nameByPn(a.employeePn).localeCompare(nameByPn(b.employeePn), 'ka'));
  const totalOf = (list: PayrollRow[]): Sums => {
    const sum = (key: keyof Sums) => money(list.reduce((total, r) => total + r[key], 0));
    return {
      visits: sum('visits'), fixed: sum('fixed'), earned: sum('earned'), bonus: sum('bonus'), addition: sum('addition'),
      gross: sum('gross'), pension: sum('pension'), incomeTax: sum('incomeTax'), net: sum('net'),
    };
  };
  const sheets = PAYERS.map(payer => ({ payer, rows: rows.filter(r => r.payer === payer) })).filter(x => x.rows.length);
  const run = async (action: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await action();
      setForm(null); setCancelling(null);
      notify('ok', done);
      reload();
    } catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
  };
  const save = () => {
    if (!form) return;
    const amount = Number(form.amount);
    if (!form.employeeId) { setProblem('აირჩიეთ თანამშრომელი'); return; }
    if (!Number.isFinite(amount) || amount === 0) { setProblem('ჩაწერეთ თანხა'); return; }
    if (!form.comment.trim()) { setProblem('ჩაწერეთ კომენტარი'); return; }
    void run(() => api.addPayrollAddition(year, month, form.employeeId, amount, form.comment.trim()), 'დაემატა');
  };
  const waiting = data && !data.closed ? [
    data.openVisits > 0 && `${data.openVisits} აცდენა გადასაწყვეტია`, data.openTariffs > 0 && `${data.openTariffs} ახალი ტარიფი დასამტკიცებელია`,
  ].filter(Boolean).join(', ') : '';

  return (
    <div>
      <PageHeader title={t('payroll')} subtitle="თვის დახურვისას ხელფასი ინახება და მერე აღარ იცვლება." actions={data && !data.closed
        ? <Button variant="secondary" onClick={() => { setForm({ employeeId: '', amount: '', comment: '' }); setProblem(''); }}><Plus size={16} /> {t('manual_addition')}</Button> : undefined} />
      <Card className="mb-4 flex flex-wrap items-center gap-3 p-4">
        <MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} />
        {data && (data.closed ? <Badge tone="violet"><Lock size={12} className="mr-1" /> დახურულია, შენახული ხელფასი</Badge> : <Badge tone="blue">თვე ღიაა, წინასწარი გათვლა</Badge>)}
      </Card>
      {waiting && <Card className="mb-4 border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{waiting}. ეს ვიზიტები ჯამში არ შედის.</Card>}
      {data?.changed && <Card className="mb-4 border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">დახურვის შემდეგ მონაცემები შეიცვალა და შენახულ ხელფასს აღარ ემთხვევა. თუ ცვლილება უნდა აისახოს, თვე გახსენით და თავიდან დახურეთ.</Card>}
      {error ? <Card><div className="p-10 text-center text-sm text-red-700">{error}. <button className="underline" onClick={reload}>სცადეთ თავიდან</button></div></Card>
        : !data ? <Card><Empty text="იტვირთება..." /></Card>
        : rows.length === 0 ? <Card><Empty text="ამ თვეში ხელფასი არავის ერიცხება" /></Card>
        : sheets.map(({ payer, rows: list }) => (
          <Card key={payer} className="mb-4">
            <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">ხელფასის უწყისი — {PAYER_NAME[payer]}</div>
            <Table>
              <thead><tr><Th>{t('name')}</Th>{HEAD.map(h => <Th key={h}>{h}</Th>)}</tr></thead>
              <tbody data-payer={payer}>
                {list.map(r => <tr key={r.employeePn}><Td className="font-medium">{nameByPn(r.employeePn)}</Td><Amounts row={r} /></tr>)}
                <tr className="bg-slate-50" data-total><Td className="font-semibold">სულ</Td><Amounts row={totalOf(list)} strong /></tr>
              </tbody>
            </Table>
          </Card>
        ))}
      {additions.length > 0 && (
        <Card className="mt-4">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">ხელით დამატებული</div>
          <Table>
            <thead><tr><Th>{t('name')}</Th><Th>თანხა</Th><Th>{t('comment')}</Th><Th>ვინ დაამატა</Th>{!data?.closed && <Th>{' '}</Th>}</tr></thead>
            <tbody>{additions.map(a => (
              <tr key={a.id} data-addition>
                <Td className="font-medium">{nameById(a.employeeId)}</Td><Td>{a.amount.toFixed(2)}</Td><Td>{a.comment}</Td><Td>{nameByPn(a.createdBy)}</Td>
                {!data?.closed && <Td><Button variant="secondary" className="!px-2.5 !py-1 !text-xs !text-red-700" onClick={() => { setCancelling(a); setProblem(''); }}>გაუქმება</Button></Td>}
              </tr>
            ))}</tbody>
          </Table>
        </Card>
      )}
      {form && (
        <Modal title={`${t('manual_addition')} — ${MONTHS_FULL[month - 1]} ${year}`} onClose={() => setForm(null)}>
          <div className="space-y-4 text-sm">
            <Field label={t('name')}>
              <Select value={form.employeeId} aria-label="თანამშრომელი" className="w-full" onChange={e => { setForm({ ...form, employeeId: e.target.value }); setProblem(''); }}>
                <option value="">აირჩიეთ</option>
                {employees.map(e => <option key={e.id} value={e.id}>{e.fullName}</option>)}
              </Select>
            </Field>
            <Field label="დარიცხული თანხა, ₾ (დაკავება — მინუსით)"><Input type="number" step="0.01" aria-label="თანხა" className="w-40" value={form.amount} onChange={e => { setForm({ ...form, amount: e.target.value }); setProblem(''); }} /></Field>
            <Field label={t('comment')}><Input value={form.comment} aria-label="კომენტარი" maxLength={500} className="w-full" onChange={e => { setForm({ ...form, comment: e.target.value }); setProblem(''); }} /></Field>
            <p className="text-slate-500">ამ თანხასაც საშემოსავლო და, თუ ჩართულია, საპენსიო აკლდება.</p>
            {problem && <div role="alert" className="text-red-600">{problem}</div>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setForm(null)}>{t('close')}</Button>
              <Button disabled={busy} onClick={save}>{t('save')}</Button>
            </div>
          </div>
        </Modal>
      )}
      {cancelling && (
        <Modal title="დამატების გაუქმება" onClose={() => setCancelling(null)}>
          <div className="space-y-4 text-sm">
            <p>ნამდვილად გავაუქმოთ: {nameById(cancelling.employeeId)}, {cancelling.amount.toFixed(2)} ₾ ({cancelling.comment})?</p>
            {problem && <div role="alert" className="text-red-600">{problem}</div>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setCancelling(null)}>არა</Button>
              <Button variant="danger" disabled={busy} onClick={() => void run(() => api.cancelPayrollAddition(cancelling.id), 'გაუქმდა')}>დიახ, გავაუქმოთ</Button>
            </div>
          </div>
        </Modal>
      )}
      <ToastBar toast={toast} />
    </div>
  );
}

/** დახურული თვეების ხელფასი ერთ თანამშრომელზე. */
export function PayrollHistory({ employeePn, employeeId }: { employeePn: string; employeeId: string }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof api.getPayrollHistory>> | null>(null);
  const [additions, setAdditions] = useState<PayrollAddition[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    setRows(null); setError('');
    Promise.all([api.getPayrollHistory(employeePn), api.getPayrollAdditions({ employeeId })])
      .then(([r, a]) => { if (alive) { setRows(r); setAdditions(a.filter(x => !x.cancelledAt)); } })
      .catch(e => { if (alive) setError(errorText(e)); });
    return () => { alive = false; };
  }, [employeePn, employeeId]);

  return (
    <Card>
      {error ? <div className="p-10 text-center text-sm text-red-700">{error}</div>
        : rows === null ? <Empty text="იტვირთება..." />
        : rows.length === 0 ? <Empty text="დახურული თვის ხელფასი ჯერ არ არის" /> : (
        <Table>
          <thead><tr><Th>თვე</Th><Th>ორგანიზაცია</Th>{HEAD.map(h => <Th key={h}>{h}</Th>)}<Th>დამატების კომენტარი</Th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={`${r.year}-${r.month}-${r.payer}`}>
              <Td className="whitespace-nowrap font-medium">{MONTHS_FULL[r.month - 1]} {r.year}</Td><Td className="whitespace-nowrap">{PAYER_NAME[r.payer]}</Td><Amounts row={r} />
              <Td className="text-xs text-slate-500">{r.payer === 'open_house' && additions.filter(a => a.year === r.year && a.month === r.month).map(a => `${a.comment}: ${a.amount.toFixed(2)}`).join('; ')}</Td>
            </tr>
          ))}</tbody>
        </Table>
      )}
    </Card>
  );
}

export function MyPayroll() {
  const { employees, currentUserPn } = useStore();
  const me = employees.find(e => e.personalNumber === currentUserPn);
  return (
    <div>
      <PageHeader title="ჩემი ხელფასი" subtitle="ხელფასი აქ თვის დახურვის შემდეგ ჩნდება." />
      {me ? <PayrollHistory employeePn={me.personalNumber} employeeId={me.id} /> : <Card><Empty text="იტვირთება..." /></Card>}
    </div>
  );
}
