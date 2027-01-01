import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import * as api from '../lib/api';
import type { BonusOrder } from '../types';
import { canManageEmployee, errorText, todayIso } from '../lib/common';
import { bonusGross, money, payrollTaxes } from '../lib/pay';
import { usePlan } from '../lib/usePlan';
import { Badge, Button, Card, Empty, Input, PageHeader, Select, Table, Td, Th } from '../ui/primitives';
import { Field, Modal, ToastBar, useActor, useToast } from '../ui/shared';
import { MonthPicker } from '../ui/MonthPicker';
import { DatePicker, formatDateKa } from '../ui/DatePicker';

type Line = { employeeId: string; amount: number };
const MODE_LABEL = { net: 'თანხა ხელზეა', gross: 'თანხას გადასახადი აკლდება' } as const;
const monthLabel = (year: number, month: number) => `${String(month).padStart(2, '0')}.${year}`;

/** ბონუსის ბრძანებები თვის მიხედვით. */
export function Bonuses() {
  const { employees } = useStore();
  const actor = useActor();
  const { toast, notify } = useToast();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const { closed } = usePlan(year, month);
  const [orders, setOrders] = useState<BonusOrder[] | null>(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [creating, setCreating] = useState(false);
  const [cancelling, setCancelling] = useState<BonusOrder | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setOrders(null);
    setError('');
    api.getBonusOrders({ year, month }).then(list => { if (alive) setOrders(list); }).catch(e => { if (alive) setError(errorText(e)); });
    return () => { alive = false; };
  }, [year, month, version]);

  const canEdit = !error && (actor.role === 'admin' || !closed);
  const employee = (id: string) => employees.find(e => e.id === id);
  const byPn = (pn: string | null) => employees.find(e => e.personalNumber === pn)?.fullName ?? pn ?? '—';

  const cancel = async () => {
    if (!cancelling) return;
    setBusy(true);
    try {
      await api.cancelBonusOrder(cancelling.id);
      notify('ok', `ბრძანება №${cancelling.number} გაუქმებულია`);
      setCancelling(null);
      setVersion(v => v + 1);
    } catch (e) {
      notify('err', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="ბონუსები" subtitle="ბრძანება ერთ ან რამდენიმე თანამშრომელზე; არჩეული თვის ხელფასში თავისით შედის" actions={
        <Button disabled={!!error} onClick={() => setCreating(true)}><Plus size={16} /> ახალი ბრძანება</Button>
      } />
      <Card className="mb-4 p-4"><MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} /></Card>
      {closed && <Card className="mb-4 border-violet-200 bg-violet-50 p-4 text-sm text-violet-900">თვე დახურულია. ბონუსს ცვლის მხოლოდ ადმინი.</Card>}

      {error ? <Card className="p-10 text-center text-sm text-red-700">{error}</Card>
        : orders === null ? <Card><Empty text="იტვირთება..." /></Card>
        : orders.length === 0 ? <Card><Empty text="ამ თვეში ბონუსის ბრძანება არ არის" /></Card> : (
          <div className="space-y-4">
            {orders.map(o => (
              <Card key={o.id} className={o.cancelledAt ? 'opacity-60' : ''}>
                <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                  <div>
                    <h2 className="font-semibold text-slate-900">ბრძანება №{o.number} · {formatDateKa(o.orderDate)}</h2>
                    <p className="mt-0.5 text-sm text-slate-700">მიზეზი: {o.reason}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{MODE_LABEL[o.taxMode]} · გასცა: {byPn(o.createdBy)}</p>
                  </div>
                  {o.cancelledAt ? <Badge tone="red">გაუქმებულია · {byPn(o.cancelledBy)}</Badge>
                    : canEdit && <Button variant="secondary" onClick={() => setCancelling(o)}>გაუქმება</Button>}
                </div>
                <LinesTable lines={o.lines} mode={o.taxMode} name={id => employee(id)?.fullName ?? '—'} enrolled={id => !!employee(id)?.pensionEnrolled} />
              </Card>
            ))}
          </div>
        )}

      {creating && <OrderModal year={year} month={month} onClose={() => setCreating(false)} onSaved={(y, m) => {
        setCreating(false);
        notify('ok', 'ბრძანება შენახულია');
        setYear(y);
        setMonth(m);
        setVersion(v => v + 1);
      }} />}
      {cancelling && (
        <Modal title={`ბრძანება №${cancelling.number} — გაუქმება`} onClose={() => setCancelling(null)}>
          <p className="text-sm">გაუქმდება მთელი ბრძანება ({cancelling.lines.length} თანამშრომელი, {monthLabel(cancelling.year, cancelling.month)}). სიაში გაუქმებულად დარჩება და ხელფასში აღარ ჩაითვლება.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCancelling(null)}>დახურვა</Button>
            <Button variant="danger" disabled={busy} onClick={cancel}>გაუქმება</Button>
          </div>
        </Modal>
      )}
      <ToastBar toast={toast} />
    </div>
  );
}

function LinesTable({ lines, mode, name, enrolled }: { lines: Line[]; mode: BonusOrder['taxMode']; name: (id: string) => string; enrolled: (id: string) => boolean }) {
  const rows = lines.map(l => {
    const gross = bonusGross(l.amount, mode, enrolled(l.employeeId));
    return { ...l, gross, ...payrollTaxes(gross, enrolled(l.employeeId)) };
  });
  const sum = (key: 'gross' | 'pension' | 'incomeTax' | 'net') => money(rows.reduce((total, r) => total + r[key], 0)).toFixed(2);
  return (
    <Table>
      <thead><tr><Th>თანამშრომელი</Th><Th>დარიცხული</Th><Th>საპენსიო 2%</Th><Th>საშემოსავლო 20%</Th><Th>ხელზე</Th></tr></thead>
      <tbody>{rows.map(r => (
        <tr key={r.employeeId}><Td className="font-medium">{name(r.employeeId)}</Td><Td>{r.gross.toFixed(2)}</Td><Td>{r.pension.toFixed(2)}</Td><Td>{r.incomeTax.toFixed(2)}</Td><Td className="font-medium">{r.net.toFixed(2)}</Td></tr>
      ))}</tbody>
      {rows.length > 1 && <tfoot><tr className="bg-slate-50 font-medium"><Td>სულ</Td><Td>{sum('gross')}</Td><Td>{sum('pension')}</Td><Td>{sum('incomeTax')}</Td><Td>{sum('net')}</Td></tr></tfoot>}
    </Table>
  );
}

function OrderModal({ year: initialYear, month: initialMonth, onClose, onSaved }: { year: number; month: number; onClose: () => void; onSaved: (year: number, month: number) => void }) {
  const { employees } = useStore();
  const actor = useActor();
  const [year, setYear] = useState(initialYear);
  const [month, setMonth] = useState(initialMonth);
  const [orderDate, setOrderDate] = useState(todayIso());
  const [reason, setReason] = useState('');
  const [mode, setMode] = useState<BonusOrder['taxMode']>('net');
  const [lines, setLines] = useState<Line[]>([{ employeeId: '', amount: 0 }]);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const allowed = employees.filter(e => canManageEmployee(actor.role, e));
  const change = (index: number, patch: Partial<Line>) => setLines(list => list.map((l, i) => i === index ? { ...l, ...patch } : l));
  const ready = lines.filter(l => l.employeeId && l.amount > 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim() || !orderDate) { setProblem('შეავსეთ თარიღი და მიზეზი'); return; }
    if (ready.length !== lines.length) { setProblem('ყველა სტრიქონში აირჩიეთ თანამშრომელი და ჩაწერეთ თანხა'); return; }
    setBusy(true);
    setProblem('');
    try {
      await api.createBonusOrder({ year, month, orderDate, reason: reason.trim(), taxMode: mode, lines });
      onSaved(year, month);
    } catch (err) {
      setProblem(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Modal wide title="ბონუსის ბრძანება" onClose={onClose}>
      <form className="space-y-4" onSubmit={submit} onChange={() => setProblem('')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="რომელი თვის ხელფასში შევიდეს"><MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} /></Field>
          <Field label="ბრძანების თარიღი"><DatePicker value={orderDate} onChange={setOrderDate} /></Field>
        </div>
        <Field label="მიზეზი"><Input aria-label="მიზეზი" className="w-full" value={reason} onChange={e => setReason(e.target.value)} /></Field>
        <fieldset className="text-sm">
          <legend className="mb-1 text-xs font-medium text-slate-600">ჩაწერილი თანხა</legend>
          <label className="flex items-start gap-2 py-1"><input type="radio" name="mode" className="mt-1" checked={mode === 'net'} onChange={() => setMode('net')} />
            <span><strong>ხელზე ასაღებია</strong> — თანამშრომელი ზუსტად ამ თანხას იღებს, საპენსიო და საშემოსავლო ზემოდან ემატება</span></label>
          <label className="flex items-start gap-2 py-1"><input type="radio" name="mode" className="mt-1" checked={mode === 'gross'} onChange={() => setMode('gross')} />
            <span><strong>გამოაკლდეს</strong> — ამ თანხას საპენსიო და საშემოსავლო აკლდება</span></label>
        </fieldset>
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-600">თანამშრომლები და თანხა, ₾</div>
          {lines.map((l, i) => (
            <div key={i} className="flex items-center gap-2">
              <Select aria-label={`თანამშრომელი ${i + 1}`} className="min-w-0 flex-1" value={l.employeeId} onChange={e => change(i, { employeeId: e.target.value })}>
                <option value="">აირჩიეთ</option>
                {allowed.filter(e => e.id === l.employeeId || !lines.some(x => x.employeeId === e.id)).map(e => <option key={e.id} value={e.id}>{e.fullName}</option>)}
              </Select>
              <Input aria-label={`თანხა ${i + 1}`} type="number" min={0} step="0.01" className="w-28" value={l.amount || ''} onChange={e => change(i, { amount: +e.target.value })} />
              <button type="button" aria-label={`სტრიქონის წაშლა ${i + 1}`} disabled={lines.length === 1} className="rounded p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-30" onClick={() => setLines(list => list.filter((_, x) => x !== i))}><Trash2 size={16} /></button>
            </div>
          ))}
          <Button type="button" variant="secondary" disabled={lines.length >= allowed.length} onClick={() => setLines(list => [...list, { employeeId: '', amount: list[list.length - 1].amount }])}><Plus size={14} /> თანამშრომელი</Button>
        </div>
        {ready.length > 0 && (
          <div className="rounded-md border border-slate-200">
            <LinesTable lines={ready} mode={mode} name={id => employees.find(e => e.id === id)?.fullName ?? '—'} enrolled={id => !!employees.find(e => e.id === id)?.pensionEnrolled} />
          </div>
        )}
        {problem && <div role="alert" className="text-sm text-red-600">{problem}</div>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>დახურვა</Button>
          <Button type="submit" disabled={busy}>{busy ? 'ინახება...' : 'ბრძანების გაცემა'}</Button>
        </div>
      </form>
    </Modal>
  );
}
