import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useStore } from '../store';
import * as api from '../lib/api';
import type { Bonus } from '../types';
import { canManageEmployee, errorText, formatDateTime } from '../lib/common';
import { usePlan } from '../lib/usePlan';
import { Badge, Button, Card, Empty, Input, PageHeader, Select, Table, Td, Th } from '../ui/primitives';
import { Field, Modal, ToastBar, useActor, useToast } from '../ui/shared';
import { MonthPicker } from '../ui/MonthPicker';

/** თვის ერთჯერადი ბონუსები. */
export function Bonuses() {
  const { employees } = useStore();
  const actor = useActor();
  const { toast, notify } = useToast();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const { closed } = usePlan(year, month);
  const [rows, setRows] = useState<Bonus[] | null>(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [draft, setDraft] = useState<{ employeeId: string; amount: number; comment: string } | null>(null);
  const [cancelling, setCancelling] = useState<Bonus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setRows(null);
    setError('');
    api.getBonuses(year, month).then(list => { if (alive) setRows(list); }).catch(e => { if (alive) setError(errorText(e)); });
    return () => { alive = false; };
  }, [year, month, version]);

  const label = `${String(month).padStart(2, '0')}.${year}`;
  const canEdit = !error && (actor.role === 'admin' || !closed);
  const nameOf = (id: string) => employees.find(e => e.id === id)?.fullName ?? '—';
  const byPn = (pn: string | null) => employees.find(e => e.personalNumber === pn)?.fullName ?? pn ?? '—';
  const total = (rows ?? []).filter(b => !b.cancelledAt).reduce((sum, b) => sum + b.amount, 0);

  const run = async (action: () => Promise<void>, done: string, close: () => void) => {
    setBusy(true);
    try {
      await action();
      notify('ok', done);
      close();
      setVersion(v => v + 1);
    } catch (e) {
      notify('err', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="ბონუსები" subtitle="ერთჯერადი ბონუსი კონკრეტულ თვეზე; ხელფასის გათვლაში თავისით შედის" actions={
        <Button disabled={!canEdit} onClick={() => setDraft({ employeeId: '', amount: 0, comment: '' })}><Plus size={16} /> ბონუსის დამატება</Button>
      } />
      <Card className="mb-4 p-4"><MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} /></Card>
      {closed && <Card className="mb-4 border-violet-200 bg-violet-50 p-4 text-sm text-violet-900">თვე დახურულია. ბონუსს ცვლის მხოლოდ ადმინი.</Card>}
      <Card>
        {error ? <div className="p-10 text-center text-sm text-red-700">{error}</div>
          : rows === null ? <Empty text="იტვირთება..." />
          : rows.length === 0 ? <Empty text="ამ თვეში ბონუსი არ არის" /> : (
            <Table>
              <thead><tr><Th>თანამშრომელი</Th><Th>თანხა (დარიცხული)</Th><Th>მიზეზი</Th><Th>ვინ დაამატა</Th><Th>{' '}</Th></tr></thead>
              <tbody>
                {rows.map(b => (
                  <tr key={b.id} className={b.cancelledAt ? 'text-slate-400' : ''}>
                    <Td className="font-medium">{nameOf(b.employeeId)}</Td>
                    <Td className={b.cancelledAt ? 'line-through' : 'font-medium'}>{b.amount.toFixed(2)} ₾</Td>
                    <Td>{b.comment}</Td>
                    <Td className="text-xs">{byPn(b.createdBy)} · {formatDateTime(b.createdAt)}</Td>
                    <Td>{b.cancelledAt
                      ? <Badge>გაუქმდა · {byPn(b.cancelledBy)}</Badge>
                      : canEdit && <Button variant="secondary" onClick={() => setCancelling(b)}>გაუქმება</Button>}</Td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr className="bg-slate-50 font-medium"><Td>სულ</Td><Td>{total.toFixed(2)} ₾</Td><Td>{''}</Td><Td>{''}</Td><Td>{''}</Td></tr></tfoot>
            </Table>
          )}
      </Card>

      {draft && (
        <Modal title={`ბონუსი — ${label}`} onClose={() => setDraft(null)}>
          <form className="space-y-3" onSubmit={e => {
            e.preventDefault();
            void run(() => api.addBonus(year, month, draft), 'ბონუსი დამატებულია', () => setDraft(null));
          }}>
            <Field label="თანამშრომელი">
              <Select required aria-label="თანამშრომელი" className="w-full" value={draft.employeeId} onChange={e => setDraft({ ...draft, employeeId: e.target.value })}>
                <option value="">—</option>
                {employees.filter(e => canManageEmployee(actor.role, e)).map(e => <option key={e.id} value={e.id}>{e.fullName}</option>)}
              </Select>
            </Field>
            <Field label="თანხა, ₾ (გადასახადების გამოკლებამდე)">
              <Input required aria-label="თანხა" type="number" min={0.01} step="0.01" value={draft.amount || ''} onChange={e => setDraft({ ...draft, amount: +e.target.value })} />
            </Field>
            <Field label="მიზეზი">
              <Input required aria-label="მიზეზი" className="w-full" value={draft.comment} onChange={e => setDraft({ ...draft, comment: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setDraft(null)}>დახურვა</Button>
              <Button type="submit" disabled={busy}>{busy ? 'ინახება...' : 'შენახვა'}</Button>
            </div>
          </form>
        </Modal>
      )}
      {cancelling && (
        <Modal title="ბონუსის გაუქმება" onClose={() => setCancelling(null)}>
          <p className="text-sm">{nameOf(cancelling.employeeId)}, {cancelling.amount.toFixed(2)} ₾, {label}. ჩანაწერი სიაში გაუქმებულად დარჩება და ხელფასში აღარ ჩაითვლება.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCancelling(null)}>დახურვა</Button>
            <Button variant="danger" disabled={busy} onClick={() => run(() => api.cancelBonus(cancelling.id), 'ბონუსი გაუქმებულია', () => setCancelling(null))}>გაუქმება</Button>
          </div>
        </Modal>
      )}
      <ToastBar toast={toast} />
    </div>
  );
}
