import { useCallback, useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import { useStore } from '../store';
import { useT } from '../i18n';
import { Card, PageHeader, Button, Input, Select, Badge, Table, Th, Td, Empty } from '../ui/primitives';
import { Field, Modal, ToastBar, useToast } from '../ui/shared';
import { MonthPicker } from '../ui/MonthPicker';
import type { Deviation, DeviationKind, RefItem, TariffRequest } from '../types';
import * as api from '../lib/api';
import { errorText, formatDateTime } from '../lib/common';
import { compareMonth, comparisonKey, type ComparisonRow } from '../lib/comparison';
import { usePlan } from '../lib/usePlan';

const KIND_LABEL: Record<DeviationKind, string> = {
  visits_gt_plan: 'წარდგენილზე მეტი ვიზიტი',
  price_differs: 'ფასი ტარიფს არ ემთხვევა',
  child_outside_plan: 'ბავშვი წარდგენილში არ არის',
};
const STATE_LABEL = { pending: 'მოლოდინში', approved: 'დადასტურებული', rejected: 'უარყოფილი' } as const;
const STATE_TONE = { pending: 'amber', approved: 'green', rejected: 'red' } as const;

const nameOf = (list: RefItem[], code: string | null) => list.find(x => x.code === code)?.name || code || '—';

function useNames() {
  const { children, employees, programs, funders, statuses, visitTimes, rejectionReasons } = useStore();
  return {
    child: (pn: string) => children.find(c => c.personalNumber === pn)?.fullName ?? pn,
    employee: (pn: string | null) => employees.find(e => e.personalNumber === pn)?.fullName ?? pn ?? '',
    program: (code: string) => nameOf(programs, code),
    funder: (code: string) => nameOf(funders, code),
    status: (code: string) => nameOf(statuses, code),
    time: (code: string | null) => nameOf(visitTimes, code),
    reason: (code: string | null) => (code ? nameOf(rejectionReasons, code) : ''),
  };
}

/** თვის აცდენები ბაზიდან; გახსნისას ბაზა მათ თავიდან ითვლის. */
function useDeviations(year: number, month: number) {
  const refreshReports = useStore(s => s.refreshReports);
  const [list, setList] = useState<Deviation[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(v => v + 1), []);

  useEffect(() => { setStatus('loading'); }, [year, month]);
  useEffect(() => {
    let alive = true;
    (async () => {
      await api.refreshDeviations(year, month);
      const [rows] = await Promise.all([api.getDeviations({ year, month }), refreshReports()]);
      if (alive) { setList(rows); setStatus('ready'); }
    })().catch(e => { if (alive) { setError(errorText(e)); setStatus('error'); } });
    return () => { alive = false; };
  }, [year, month, version, refreshReports]);

  return { list, status, error, reload };
}

function LoadError({ text, onRetry }: { text: string; onRetry: () => void }) {
  return <div className="p-10 text-center text-sm text-red-700">{text}. <button className="underline" onClick={onRetry}>სცადეთ თავიდან</button></div>;
}

type Show = 'pending' | 'returned' | 'diff' | 'noplan' | 'all';

/** სპეციალისტს გასასწორებლად დაუბრუნდა; ფასზე უარი არ ბრუნდება. */
const isReturned = (d: Deviation) => d.state === 'rejected' && d.kind !== 'price_differs';
const monthLabel = (year: number, month: number) => `${String(month).padStart(2, '0')}.${year}`;

/** შედარება, გადაწყვეტილება და დაბრუნებული ჩანაწერები ერთ გვერდზე. */
export function Discrepancies({ onOpenReport }: { onOpenReport: () => void }) {
  const t = useT();
  const names = useNames();
  const { reports, rejectionReasons, previewRole, openDiscrepancies } = useStore();
  const { toast, notify } = useToast();
  const now = new Date();
  const [year, setYear] = useState(openDiscrepancies?.year ?? now.getFullYear());
  const [month, setMonth] = useState(openDiscrepancies?.month ?? now.getMonth() + 1);
  const [show, setShow] = useState<Show>(openDiscrepancies?.show ?? 'diff');
  const plan = usePlan(year, month);
  const { list, status, error, reload } = useDeviations(year, month);
  const [decision, setDecision] = useState<{ item: Deviation; approve: boolean } | null>(null);
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [returnedAll, setReturnedAll] = useState<Deviation[]>([]);

  useEffect(() => { useStore.setState({ openDiscrepancies: null }); }, []);
  useEffect(() => { api.getDeviations({ state: 'rejected' }).then(rows => setReturnedAll(rows.filter(isReturned))).catch(() => undefined); }, [list]);

  /** მეტობას მხოლოდ დირექტორი ადასტურებს; დაბრუნება მენეჯერსაც შეუძლია */
  const canApprove = previewRole === 'director' || previewRole === 'admin';
  const canDecide = plan.status === 'ready' && (!plan.closed || previewRole === 'admin');
  const pending = list.filter(d => d.state === 'pending').length;
  const returned = list.filter(isReturned).length;
  const otherMonths = [...new Set(returnedAll.filter(d => d.year !== year || d.month !== month).map(d => d.year * 100 + d.month))].sort();
  const compared = compareMonth(year, month, reports, plan.lines);
  const noPlan = compared.filter(r => r.planned === null).length;
  const rows = compared
    .map(r => ({ ...r, deviations: list.filter(d => comparisonKey(plan.lines, d) === r.key) }))
    .map(r => ({ ...r, waiting: r.deviations.some(d => d.state === 'pending') }))
    .filter(r => show === 'all' || (show === 'pending' ? r.waiting : show === 'returned' ? r.deviations.some(isReturned) : show === 'noplan' ? r.planned === null : (r.planned !== null && r.planned !== r.reported) || r.deviations.length > 0))
    .sort((a, b) => Number(b.waiting) - Number(a.waiting) || names.child(a.childPn).localeCompare(names.child(b.childPn), 'ka') || a.key.localeCompare(b.key));

  const ask = (item: Deviation, approve: boolean) => { setDecision({ item, approve }); setReason(''); setComment(''); setProblem(''); };
  const confirm = async () => {
    if (!decision) return;
    if (!decision.approve && !reason && !comment.trim()) { setProblem('აირჩიეთ მიზეზი ან დაწერეთ კომენტარი'); return; }
    setBusy(true);
    try {
      await api.resolveDeviation(decision.item, decision.approve, reason, comment.trim());
      setDecision(null);
      notify('ok', decision.approve ? 'დადასტურდა' : decision.item.kind === 'price_differs' ? 'უარი ჩაიწერა, მოქმედებს ტარიფი' : 'დაბრუნდა სპეციალისტთან');
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
      reload();
    }
  };

  /** ბავშვის ვიზიტების აცდენები; ფასისა ცალკე წყდება */
  const excess = (r: { deviations: Deviation[] }) => r.deviations.filter(d => d.kind !== 'price_differs');
  const result = (r: ComparisonRow) => {
    if (r.planned === null) return <Badge tone="slate">წარდგენილი ჯერ არ არის</Badge>;
    if (r.planned === 0 && r.reported > 0) return <Badge tone="amber">წარდგენილში არ არის</Badge>;
    if (r.reported > r.planned) return <Badge tone="amber">მეტია {r.reported - r.planned}-ით</Badge>;
    if (r.reported < r.planned) return <Badge tone="blue">ნაკლებია {r.planned - r.reported}-ით</Badge>;
    return <Badge tone="green">ემთხვევა</Badge>;
  };
  /** სპეციალისტის ჩაწერილი მიზეზი, რატომ არის მეტი. */
  const excessReason = (d: Deviation) => d.kind === 'price_differs' ? '' : reports.find(r => r.year === d.year && r.month === d.month && r.employeePn === d.employeePn)?.items
    .find(i => i.childPn === d.childPn && i.programCode === d.programCode && i.funderCode === d.funderCode && i.statusCode === d.statusCode && (i.visitTime ?? null) === d.visitTime)?.excessReason ?? '';
  /** კონკრეტული სპეციალისტის ჩანაწერი ერთი წინადადებით. */
  const detail = (d: Deviation) => d.kind === 'price_differs'
    ? `ფასი ${d.reportPrice.toFixed(2)} ₾, ტარიფი ${d.tariffPrice.toFixed(2)} ₾`
    : `${d.ownVisits} ვიზიტი`;

  const failed = plan.status === 'error' || status === 'error';
  const loading = plan.status === 'loading' || status === 'loading';

  return (
    <div>
      <PageHeader title="აცდენები" subtitle="წარდგენილი დარდება გაგზავნილ რეპორტებს. მეტობას დირექტორი ადასტურებს; გასასწორებლად აბრუნებს მენეჯერი ან დირექტორი." />
      <Card className="mb-4 flex flex-wrap items-center gap-3 p-4">
        <MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} />
        <Select value={show} aria-label="რა გამოჩნდეს" onChange={e => setShow(e.target.value as Show)}>
          <option value="pending">გადასაწყვეტი</option>
          <option value="returned">დაბრუნებული გასასწორებლად</option>
          <option value="diff">ყველა განსხვავება</option>
          <option value="noplan">წარდგენილი ჯერ არ არის</option>
          <option value="all">ყველა ბავშვი</option>
        </Select>
        <div className="ml-auto flex flex-wrap gap-x-4 text-sm text-slate-600">
          <span>გადასაწყვეტია: <span className="font-semibold text-slate-900">{pending}</span></span>
          <span>სპეციალისტი ასწორებს: <span className="font-semibold text-slate-900">{returned}</span></span>
        </div>
      </Card>
      {otherMonths.length > 0 && (
        <Card className="mb-4 flex flex-wrap items-center gap-2 border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          გასასწორებელი სხვა თვეშიც დარჩა:
          {otherMonths.map(ym => (
            <Button key={ym} variant="secondary" className="!px-2.5 !py-1 !text-xs" onClick={() => { setYear(Math.floor(ym / 100)); setMonth(ym % 100); setShow('returned'); }}>{monthLabel(Math.floor(ym / 100), ym % 100)}</Button>
          ))}
        </Card>
      )}
      {!failed && !loading && noPlan > 0 && show !== 'noplan' && (
        <Card className="mb-4 flex flex-wrap items-center gap-2 p-4 text-sm text-slate-700">
          წარდგენილი ჯერ არ არის: {noPlan} ჩანაწერი. სანამ სია არ გადაიგზავნება, აცდენა არ ითვლება.
          <Button variant="secondary" className="!px-2.5 !py-1 !text-xs" onClick={() => setShow('noplan')}>ნახვა</Button>
        </Card>
      )}
      {plan.closed && !canDecide && <Card className="mb-4 border-violet-200 bg-violet-50 p-4 text-sm text-violet-900">თვე დახურულია, გადაწყვეტილება აღარ იცვლება.</Card>}
      <Card>
        {failed ? <LoadError text={error || 'წარდგენილი ვერ ჩაიტვირთა'} onRetry={() => { plan.reload(); reload(); }} />
          : loading ? <Empty text="იტვირთება..." />
          : rows.length === 0 ? <Empty text={show === 'pending' ? 'გადასაწყვეტი აცდენა არ არის' : show === 'returned' ? 'გასასწორებელი არაფერია' : show === 'diff' ? 'განსხვავება არ არის' : show === 'noplan' ? 'ყველა ჩანაწერს წარდგენილი აქვს' : 'ამ თვეში არც წარდგენილია და არც გაგზავნილი რეპორტი'} /> : (
          <Table>
            <thead><tr><Th>{t('child')}</Th><Th>{t('funder')}</Th><Th>დრო</Th><Th>წარდგენილი</Th><Th>რეპორტი</Th><Th>შედეგი</Th><Th>სპეციალისტები</Th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.key} className="align-top">
                  <Td><div className="font-medium">{names.child(r.childPn)}</div><div className="text-xs text-slate-500">{r.programCodes.map(names.program).join(', ')}</div></Td>
                  <Td>{names.funder(r.funderCode)}</Td>
                  <Td className="whitespace-nowrap">{names.time(r.visitTime)}</Td>
                  <Td>{r.planned ?? '—'}</Td>
                  <Td className="font-medium">{r.reported}</Td>
                  <Td>
                    {result(r)}
                    {canDecide && excess(r).some(d => d.state !== 'approved') && (canApprove
                      ? <div className="mt-2"><Button className="!px-2.5 !py-1 !text-xs" onClick={() => ask(excess(r).find(d => d.state !== 'approved')!, true)}>მეტობის დადასტურება</Button></div>
                      : <div className="mt-1 text-xs text-slate-500">ადასტურებს დირექტორი</div>)}
                  </Td>
                  <Td>
                    {r.deviations.length === 0 ? <span className="text-slate-600">{r.bySpecialist.map(x => `${names.employee(x.employeePn)} — ${x.visits}`).join(', ') || '—'}</span> : (
                      <ul className="divide-y divide-slate-100">
                        {r.deviations.map(d => (
                          <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-1.5 first:pt-0 last:pb-0">
                            <div className="min-w-44 flex-1">
                              <div>{names.employee(d.employeePn)} — {detail(d)}</div>
                              {excessReason(d) && <div className="text-xs text-slate-700">სპეციალისტის მიზეზი: {excessReason(d)}</div>}
                              {d.state !== 'pending' && (
                                <div className="text-xs text-slate-500">
                                  {[names.reason(d.reasonCode), d.resolutionNote].filter(Boolean).join('. ')}
                                  <div>{names.employee(d.decidedBy)} · {formatDateTime(d.decidedAt)}</div>
                                </div>
                              )}
                            </div>
                            <Badge tone={STATE_TONE[d.state]}>{isReturned(d) ? 'დაბრუნებული' : STATE_LABEL[d.state]}</Badge>
                            {isReturned(d) && <button className="text-xs text-blue-700 underline" onClick={() => {
                              useStore.setState({ openReport: { year: d.year, month: d.month, employeePn: d.employeePn } });
                              onOpenReport();
                            }}>რეპორტის ნახვა</button>}
                            {canDecide && (
                              <div className="flex gap-2">
                                {d.kind === 'price_differs' && canApprove && d.state !== 'approved' && <Button className="!px-2.5 !py-1 !text-xs" onClick={() => ask(d, true)}>დადასტურება</Button>}
                                {d.state !== 'rejected' && (canApprove || d.state === 'pending') && <Button variant="secondary" className="!px-2.5 !py-1 !text-xs !text-red-700" onClick={() => ask(d, false)}>{d.kind === 'price_differs' ? 'უარყოფა' : 'დაბრუნება'}</Button>}
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {decision && (
        <Modal title={decision.approve ? 'აცდენის დადასტურება' : decision.item.kind === 'price_differs' ? 'ფასზე უარი' : 'დაბრუნება გასასწორებლად'} onClose={() => setDecision(null)}>
          <div className="space-y-4 text-sm">
            <div>
              <div className="font-medium">{names.child(decision.item.childPn)}{(!decision.approve || decision.item.kind === 'price_differs') && ` · ${names.employee(decision.item.employeePn)}`}</div>
              <div className="text-slate-600">{KIND_LABEL[decision.item.kind]}{decision.approve && decision.item.kind !== 'price_differs' ? '' : `: ${detail(decision.item)}`}{decision.item.kind === 'visits_gt_plan' && `; წარდგენილია ${decision.item.planVisits}, სულ ჩატარდა ${decision.item.reportVisits}`}</div>
              {excessReason(decision.item) && <div className="text-slate-600">სპეციალისტის მიზეზი: {excessReason(decision.item)}</div>}
            </div>
            <p className="rounded-md bg-slate-50 p-3 text-slate-700">
              {decision.item.kind === 'price_differs'
                ? decision.approve ? 'ხელფასში სპეციალისტის ფასი ჩაითვლება.' : 'ხელფასში ტარიფის ფასი ჩაითვლება. სპეციალისტს გასწორება არ სჭირდება.'
                : decision.approve ? 'ამ ბავშვის ყველა სპეციალისტის ვიზიტი ანაზღაურდება.' : 'სპეციალისტს შეტყობინება მიუვა და მხოლოდ ეს ბავშვი გაეხსნება გასასწორებლად.'}
            </p>
            {!decision.approve && (
              <Field label="მიზეზი (ან დაწერეთ კომენტარი)">
                <Select value={reason} aria-label="უარის მიზეზი" className="w-full" onChange={e => setReason(e.target.value)}>
                  <option value="">აირჩიეთ</option>
                  {rejectionReasons.filter(r => r.state === 'active').map(r => <option key={r.code} value={r.code}>{r.name}</option>)}
                </Select>
              </Field>
            )}
            <Field label={decision.approve ? 'კომენტარი (არ არის სავალდებულო)' : 'კომენტარი'}>
              <Input value={comment} aria-label="კომენტარი" maxLength={500} className="w-full" onChange={e => setComment(e.target.value)} />
            </Field>
            {problem && <div role="alert" className="text-red-600">{problem}</div>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDecision(null)}>{t('close')}</Button>
              <Button variant={decision.approve ? 'primary' : 'danger'} disabled={busy} onClick={() => void confirm()}>
                {busy ? 'ინახება...' : decision.approve ? 'ვადასტურებ' : decision.item.kind === 'price_differs' ? 'უარყოფა' : 'დაბრუნება'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      <ToastBar toast={toast} />
    </div>
  );
}

/** სპეციალისტის გვერდი: მისთვის დაბრუნებული ჩანაწერები ყველა ღია თვიდან. */
export function Corrections({ onOpenReport }: { onOpenReport: () => void }) {
  const t = useT();
  const names = useNames();
  const [rows, setRows] = useState<Deviation[] | null>(null);
  const [tariffRows, setTariffRows] = useState<TariffRequest[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    Promise.all([api.getDeviations({ state: 'rejected' }), api.getTariffRequests()]).then(([list, requests]) => {
      setTariffRows(requests.filter(q => q.state === 'rejected'));
      setRows(list.filter(isReturned));
    }).catch(e => setError(errorText(e)));
  }, []);
  useEffect(load, [load]);
  const open = (x: { year: number; month: number; employeePn: string }) => {
    useStore.setState({ openReport: { year: x.year, month: x.month, employeePn: x.employeePn } });
    onOpenReport();
  };

  return (
    <div>
      <PageHeader title={t('corrections')} subtitle="ჩანაწერები, რომლებიც გასასწორებლად დაგიბრუნდათ." />
      <Card>
        {error ? <LoadError text={error} onRetry={load} />
          : rows === null ? <Empty text="იტვირთება..." />
          : rows.length + tariffRows.length === 0 ? <Empty text="გასასწორებელი არაფერია" /> : (
          <Table>
            <thead><tr><Th>{t('period')}</Th><Th>{t('child')}</Th><Th>{t('program')}</Th><Th>აცდენა</Th><Th>მიზეზი</Th><Th>{' '}</Th></tr></thead>
            <tbody>
              {tariffRows.map(q => (
                <tr key={q.id}>
                  <Td className="whitespace-nowrap">{monthLabel(q.year, q.month)}</Td>
                  <Td>—</Td>
                  <Td>{names.program(q.programCode)}</Td>
                  <Td>ახალი ტარიფი არ დამტკიცდა · {q.price.toFixed(2)} ₾</Td>
                  <Td>{q.note}</Td>
                  <Td><Button className="!px-3 !py-1.5" onClick={() => open(q)}><Pencil size={14} /> გასწორება</Button></Td>
                </tr>
              ))}
              {rows.map(d => (
                <tr key={d.id}>
                  <Td className="whitespace-nowrap">{monthLabel(d.year, d.month)}</Td>
                  <Td className="font-medium">{names.child(d.childPn)}</Td>
                  <Td>{names.program(d.programCode)}</Td>
                  <Td>{KIND_LABEL[d.kind]} · {d.ownVisits} ვიზიტი</Td>
                  <Td><div>{names.reason(d.reasonCode)}</div><div className="text-xs text-slate-500">{d.resolutionNote}</div></Td>
                  <Td>
                    <Button className="!px-3 !py-1.5" onClick={() => open(d)}><Pencil size={14} /> გასწორება</Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
