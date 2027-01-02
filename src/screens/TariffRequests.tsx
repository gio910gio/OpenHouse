import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../store';
import { Badge, Button, Card, Input, Table, Td, Th } from '../ui/primitives';
import { Field, Modal, ToastBar, useToast } from '../ui/shared';
import type { RefItem, TariffRequest } from '../types';
import * as api from '../lib/api';
import { errorText } from '../lib/common';

const nameOf = (list: RefItem[], code: string) => list.find(x => x.code === code)?.name ?? code;

/** სპეციალისტის რეპორტში ჩაწერილი ახალი ტარიფები: დირექტორი ადასტურებს, ფასს ცვლის ან უარყოფს. */
export function TariffRequests({ canDecide }: { canDecide: boolean }) {
  const { employees, programs, funders, statuses, visitTimes, reports, setTariffs, refreshReports } = useStore();
  const { toast, notify } = useToast();
  const [list, setList] = useState<TariffRequest[]>([]);
  const [error, setError] = useState('');
  const [decision, setDecision] = useState<{ item: TariffRequest; approve: boolean } | null>(null);
  const [price, setPrice] = useState('');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    setError('');
    Promise.all([api.getTariffRequests(), refreshReports()]).then(([rows]) => setList(rows)).catch(e => setError(errorText(e)));
  }, [refreshReports]);
  useEffect(load, [load]);

  const employee = (pn: string) => employees.find(e => e.personalNumber === pn)?.fullName ?? pn;
  const label = (q: TariffRequest) => `${nameOf(programs, q.programCode)} · ${nameOf(funders, q.funderCode)} · ${nameOf(statuses, q.statusCode)} · ${nameOf(visitTimes, q.visitTime)}`;
  const usage = (q: TariffRequest) => {
    const items = (reports.find(r => r.year === q.year && r.month === q.month && r.employeePn === q.employeePn)?.items ?? [])
      .filter(i => i.programCode === q.programCode && i.funderCode === q.funderCode && i.statusCode === q.statusCode && i.visitTime === q.visitTime);
    return `${new Set(items.map(i => i.childPn)).size} ბავშვი, ${items.reduce((sum, i) => sum + i.visits, 0)} ვიზიტი`;
  };
  const ask = (item: TariffRequest, approve: boolean) => { setDecision({ item, approve }); setPrice(String(item.price)); setNote(''); setProblem(''); };
  const confirm = async () => {
    if (!decision) return;
    const value = Number(price);
    if (decision.approve && (!Number.isFinite(value) || value <= 0)) { setProblem('ფასი უნდა იყოს 0-ზე მეტი'); return; }
    if (!decision.approve && !note.trim()) { setProblem('ჩაწერეთ უარის მიზეზი'); return; }
    setBusy(true);
    try {
      await api.decideTariffRequest(decision.item.id, decision.approve, value, note.trim());
      setDecision(null);
      notify('ok', decision.approve ? 'ტარიფი დამტკიცდა და სიაში დაემატა' : 'რეპორტი სპეციალისტს დაუბრუნდა');
      setTariffs(await api.getTariffs());
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
      load();
    }
  };

  if (error) return <Card className="mb-4 p-4 text-sm text-red-700">ახალი ტარიფები ვერ ჩაიტვირთა: {error}. <button className="underline" onClick={load}>სცადეთ თავიდან</button></Card>;
  return (
    <>
      {list.length > 0 && (
        <Card className="mb-4 border-amber-200">
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">ახალი ტარიფები რეპორტებიდან: {list.length}</div>
          <Table>
            <thead><tr><Th>თვე</Th><Th>სპეციალისტი</Th><Th>ტარიფი</Th><Th>რეპორტში</Th><Th>ფასი</Th><Th>{' '}</Th></tr></thead>
            <tbody>{list.map(q => (
              <tr key={q.id} data-request>
                <Td className="whitespace-nowrap">{String(q.month).padStart(2, '0')}.{q.year}</Td>
                <Td className="font-medium">{employee(q.employeePn)}</Td>
                <Td>{label(q)}</Td>
                <Td>{usage(q)}</Td>
                <Td className="whitespace-nowrap font-medium">{q.price.toFixed(2)} ₾</Td>
                <Td>
                  <div className="flex flex-wrap items-center gap-2">
                    {q.state === 'rejected' && <><Badge tone="red">სპეციალისტთანაა ჩასასწორებლად</Badge><span className="text-xs text-slate-500">{q.note}</span></>}
                    {!canDecide && q.state === 'pending' && <Badge tone="amber">ელოდება დირექტორს</Badge>}
                    {canDecide && <Button className="!px-2.5 !py-1 !text-xs" onClick={() => ask(q, true)}>დადასტურება</Button>}
                    {canDecide && q.state === 'pending' && <Button variant="secondary" className="!px-2.5 !py-1 !text-xs !text-red-700" onClick={() => ask(q, false)}>უარყოფა</Button>}
                  </div>
                </Td>
              </tr>
            ))}</tbody>
          </Table>
        </Card>
      )}
      {decision && (
        <Modal title={decision.approve ? 'ახალი ტარიფის დადასტურება' : 'ახალი ტარიფის უარყოფა'} onClose={() => setDecision(null)}>
          <div className="space-y-4 text-sm">
            <div>
              <div className="font-medium">{employee(decision.item.employeePn)}</div>
              <div className="text-slate-600">{label(decision.item)}</div>
              <div className="text-slate-600">სპეციალისტმა ჩაწერა: {decision.item.price.toFixed(2)} ₾</div>
            </div>
            {decision.approve ? (
              <Field label="დასამტკიცებელი ფასი (შეგიძლიათ შეცვალოთ)">
                <Input type="number" min={0} step="0.01" aria-label="დასამტკიცებელი ფასი" value={price} className="w-40" onChange={e => { setPrice(e.target.value); setProblem(''); }} />
              </Field>
            ) : (
              <Field label="უარის მიზეზი">
                <Input value={note} maxLength={500} aria-label="უარის მიზეზი" className="w-full" onChange={e => { setNote(e.target.value); setProblem(''); }} />
              </Field>
            )}
            <p className="rounded-md bg-slate-50 p-3 text-slate-700">
              {decision.approve ? 'ტარიფი ტარიფების სიაში დაემატება და ამ რეპორტში ეს ფასი ჩაითვლება.' : 'რეპორტი სპეციალისტს დაუბრუნდება და მხოლოდ ეს ნაწილი გაეხსნება შესაცვლელად.'}
            </p>
            {problem && <div role="alert" className="text-red-600">{problem}</div>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDecision(null)}>დახურვა</Button>
              <Button variant={decision.approve ? 'primary' : 'danger'} disabled={busy} onClick={() => void confirm()}>{busy ? 'ინახება...' : decision.approve ? 'ვადასტურებ' : 'უარყოფა და დაბრუნება'}</Button>
            </div>
          </div>
        </Modal>
      )}
      <ToastBar toast={toast} />
    </>
  );
}
