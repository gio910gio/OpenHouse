import { useCallback, useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import { useStore } from '../store';
import { useT } from '../i18n';
import { Card, PageHeader, Button, Input, Select, Badge, Table, Th, Td, Empty } from '../ui/primitives';
import { Field, Modal, ToastBar, useToast } from '../ui/shared';
import { MonthPicker } from '../ui/MonthPicker';
import type { Deviation, DeviationKind, RefItem } from '../types';
import * as api from '../lib/api';
import { errorText, formatDateTime } from '../lib/common';
import { compareMonth, type ComparisonRow } from '../lib/comparison';
import { usePlan } from '../lib/usePlan';

const KIND_LABEL: Record<DeviationKind, string> = {
  visits_gt_plan: 'გეგმაზე მეტი ვიზიტი',
  price_differs: 'ფასი ტარიფს არ ემთხვევა',
  child_outside_plan: 'ბავშვი გეგმაში არ არის',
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

export function Comparison() {
  const t = useT();
  const names = useNames();
  const reports = useStore(s => s.reports);
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [show, setShow] = useState<'diff' | 'all'>('diff');
  const plan = usePlan(year, month);
  const deviations = useDeviations(year, month);
  const loading = plan.status === 'loading' || deviations.status === 'loading';
  const failed = plan.status === 'error' || deviations.status === 'error';

  const all = compareMonth(year, month, reports, plan.lines)
    .sort((a, b) => names.child(a.childPn).localeCompare(names.child(b.childPn), 'ka') || a.key.localeCompare(b.key));
  const rows = all.filter(r => show === 'all' || r.planned !== r.reported);

  const badge = (r: ComparisonRow) => {
    if (r.planned === r.reported) return <Badge tone="green">ემთხვევა</Badge>;
    if (r.planned !== null && r.reported < r.planned) return <Badge tone="blue">ნაკლებია {r.planned - r.reported}-ით</Badge>;
    const states = deviations.list.filter(d => d.kind !== 'price_differs' && d.childPn === r.childPn && d.programCode === r.programCode
      && d.funderCode === r.funderCode && (d.visitTime === null || r.visitTime === null || d.visitTime === r.visitTime)).map(d => d.state);
    const state = states.includes('pending') ? 'pending' : states.includes('rejected') ? 'rejected' : states.length ? 'approved' : 'pending';
    const label = r.planned === null ? 'გეგმაში არ არის' : `მეტია ${r.reported - r.planned}-ით`;
    return <Badge tone={STATE_TONE[state]}>{label} · {STATE_LABEL[state]}</Badge>;
  };

  return (
    <div>
      <PageHeader title="გეგმისა და რეპორტის შედარება" subtitle="ერთ ბავშვზე ყველა სპეციალისტის ვიზიტი ჯამდება. ითვლება მხოლოდ გაგზავნილი რეპორტები." />
      <Card className="mb-4 flex flex-wrap items-center gap-3 p-4">
        <MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} />
        <Select value={show} aria-label="რა გამოჩნდეს" onChange={e => setShow(e.target.value as typeof show)}>
          <option value="diff">მხოლოდ განსხვავება</option>
          <option value="all">ყველა</option>
        </Select>
      </Card>
      <Card>
        {failed ? <LoadError text={deviations.error || 'გეგმა ვერ ჩაიტვირთა'} onRetry={() => { plan.reload(); deviations.reload(); }} />
          : loading ? <Empty text="იტვირთება..." />
          : rows.length === 0 ? <Empty text={all.length === 0 ? 'ამ თვეზე არც გეგმაა და არც გაგზავნილი რეპორტი' : 'განსხვავება არ არის'} /> : (
          <Table>
            <thead><tr>
              <Th>{t('child')}</Th><Th>{t('program')}</Th><Th>{t('funder')}</Th><Th>ხანგრძლივობა</Th><Th>გეგმა</Th><Th>რეპორტი</Th><Th>სპეციალისტები</Th><Th>შედეგი</Th>
            </tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.key}>
                  <Td className="font-medium">{names.child(r.childPn)}</Td>
                  <Td>{names.program(r.programCode)}</Td>
                  <Td>{names.funder(r.funderCode)}</Td>
                  <Td className="whitespace-nowrap">{names.time(r.visitTime)}</Td>
                  <Td>{r.planned ?? '—'}</Td>
                  <Td className="font-medium">{r.reported}</Td>
                  <Td className="text-slate-600">{r.bySpecialist.map(x => `${names.employee(x.employeePn)} — ${x.visits}`).join(', ') || '—'}</Td>
                  <Td>{badge(r)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

export function DiscrepancyApproval() {
  const t = useT();
  const names = useNames();
  const { rejectionReasons, previewRole } = useStore();
  const { toast, notify } = useToast();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [stateFilter, setStateFilter] = useState<Deviation['state'] | 'all'>('pending');
  const { closed } = usePlan(year, month);
  const { list, status, error, reload } = useDeviations(year, month);
  const [decision, setDecision] = useState<{ item: Deviation; approve: boolean } | null>(null);
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const canDecide = !closed || previewRole === 'admin';
  const rows = list.filter(d => stateFilter === 'all' || d.state === stateFilter)
    .sort((a, b) => names.child(a.childPn).localeCompare(names.child(b.childPn), 'ka') || a.programCode.localeCompare(b.programCode));
  const pending = list.filter(d => d.state === 'pending').length;

  const ask = (item: Deviation, approve: boolean) => { setDecision({ item, approve }); setReason(''); setComment(''); setProblem(''); };
  const confirm = async () => {
    if (!decision) return;
    if (!decision.approve && !reason) { setProblem('აირჩიეთ უარის მიზეზი'); return; }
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

  /** რა არ ემთხვევა, ერთი წინადადებით. */
  const detail = (d: Deviation) => {
    if (d.kind === 'price_differs') return `ფასი ${d.reportPrice.toFixed(2)} ₾, ტარიფი ${d.tariffPrice.toFixed(2)} ₾ · ${d.ownVisits} ვიზიტი`;
    if (d.kind === 'child_outside_plan') return `${d.ownVisits} ვიზიტი, გეგმაში არ წერია`;
    return `გეგმა ${d.planVisits}, სულ ჩატარდა ${d.reportVisits}${d.ownVisits !== d.reportVisits ? ` (აქედან ეს სპეციალისტი — ${d.ownVisits})` : ''}`;
  };

  return (
    <div>
      <PageHeader title="აცდენების დადასტურება" subtitle="თითო აცდენა ცალკე წყდება. უარისას ჩანაწერი სპეციალისტს გასასწორებლად უბრუნდება." />
      <Card className="mb-4 flex flex-wrap items-center gap-3 p-4">
        <MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} />
        <Select value={stateFilter} aria-label="სტატუსის ფილტრი" onChange={e => setStateFilter(e.target.value as typeof stateFilter)}>
          <option value="pending">მოლოდინში</option>
          <option value="rejected">უარყოფილი</option>
          <option value="approved">დადასტურებული</option>
          <option value="all">ყველა</option>
        </Select>
        <div className="ml-auto text-sm text-slate-600">გადასაწყვეტია: <span className="font-semibold text-slate-900">{pending}</span></div>
      </Card>
      {!canDecide && <Card className="mb-4 border-violet-200 bg-violet-50 p-4 text-sm text-violet-900">თვე დახურულია. გადაწყვეტილებას ცვლის მხოლოდ ადმინი.</Card>}
      <Card>
        {status === 'error' ? <LoadError text={error} onRetry={reload} />
          : status === 'loading' ? <Empty text="იტვირთება..." />
          : rows.length === 0 ? <Empty text={stateFilter === 'pending' ? 'გადასაწყვეტი აცდენა არ არის' : t('no_data')} /> : (
          <Table>
            <thead><tr>
              <Th>{t('child')}</Th><Th>{t('specialist')}</Th><Th>{t('program')}</Th><Th>აცდენა</Th><Th>{t('state')}</Th><Th>{' '}</Th>
            </tr></thead>
            <tbody>
              {rows.map(d => (
                <tr key={d.id}>
                  <Td className="font-medium">{names.child(d.childPn)}</Td>
                  <Td>{names.employee(d.employeePn)}</Td>
                  <Td><div>{names.program(d.programCode)}</div><div className="text-xs text-slate-500">{names.funder(d.funderCode)} · {names.status(d.statusCode)}</div></Td>
                  <Td><div className="font-medium">{KIND_LABEL[d.kind]}</div><div className="text-xs text-slate-600">{detail(d)}</div></Td>
                  <Td>
                    <Badge tone={STATE_TONE[d.state]}>{STATE_LABEL[d.state]}</Badge>
                    {d.state !== 'pending' && (
                      <div className="mt-1 text-xs text-slate-500">
                        {[names.reason(d.reasonCode), d.resolutionNote].filter(Boolean).join('. ')}
                        <div>{names.employee(d.decidedBy)} · {formatDateTime(d.decidedAt)}</div>
                      </div>
                    )}
                  </Td>
                  <Td>
                    {canDecide && (
                      <div className="flex flex-wrap justify-end gap-2">
                        {d.state !== 'approved' && <Button className="!px-3 !py-1.5" onClick={() => ask(d, true)}>დადასტურება</Button>}
                        {d.state !== 'rejected' && <Button variant="secondary" className="!px-3 !py-1.5 !text-red-700" onClick={() => ask(d, false)}>უარი</Button>}
                      </div>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {decision && (
        <Modal title={decision.approve ? 'აცდენის დადასტურება' : 'უარი აცდენაზე'} onClose={() => setDecision(null)}>
          <div className="space-y-4 text-sm">
            <div>
              <div className="font-medium">{names.child(decision.item.childPn)} · {names.employee(decision.item.employeePn)}</div>
              <div className="text-slate-600">{KIND_LABEL[decision.item.kind]}: {detail(decision.item)}</div>
            </div>
            <p className="rounded-md bg-slate-50 p-3 text-slate-700">
              {decision.item.kind === 'price_differs'
                ? decision.approve ? 'ხელფასში სპეციალისტის ფასი ჩაითვლება.' : 'ხელფასში ტარიფის ფასი ჩაითვლება. სპეციალისტს გასწორება არ სჭირდება.'
                : decision.approve ? 'ეს ვიზიტები ანაზღაურდება.' : 'სპეციალისტს მხოლოდ ეს ჩანაწერი გაეხსნება გასასწორებლად.'}
            </p>
            {!decision.approve && (
              <Field label="მიზეზი">
                <Select value={reason} aria-label="უარის მიზეზი" className="w-full" onChange={e => setReason(e.target.value)}>
                  <option value="">აირჩიეთ</option>
                  {rejectionReasons.filter(r => r.state === 'active').map(r => <option key={r.code} value={r.code}>{r.name}</option>)}
                </Select>
              </Field>
            )}
            <Field label="კომენტარი (არ არის სავალდებულო)">
              <Input value={comment} aria-label="კომენტარი" maxLength={500} className="w-full" onChange={e => setComment(e.target.value)} />
            </Field>
            {problem && <div role="alert" className="text-red-600">{problem}</div>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDecision(null)}>{t('close')}</Button>
              <Button variant={decision.approve ? 'primary' : 'danger'} disabled={busy} onClick={confirm}>
                {busy ? 'ინახება...' : decision.approve ? 'ვადასტურებ' : 'უარის ჩაწერა'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      <ToastBar toast={toast} />
    </div>
  );
}

/** დაბრუნებული ჩანაწერები ყველა ღია თვიდან. სპეციალისტს ბაზა მხოლოდ თავისას აძლევს. */
export function Corrections({ onOpenReport }: { onOpenReport: () => void }) {
  const t = useT();
  const names = useNames();
  const isSpecialist = useStore(s => s.previewRole) === 'specialist';
  const [rows, setRows] = useState<Deviation[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    api.getDeviations({ state: 'rejected' }).then(list => setRows(list.filter(d => d.kind !== 'price_differs'))).catch(e => setError(errorText(e)));
  }, []);
  useEffect(load, [load]);

  return (
    <div>
      <PageHeader title={t('corrections')} subtitle={isSpecialist ? 'ჩანაწერები, რომლებიც გასასწორებლად დაგიბრუნდათ.' : 'ჩანაწერები, რომლებსაც სპეციალისტი ასწორებს.'} />
      <Card>
        {error ? <LoadError text={error} onRetry={load} />
          : rows === null ? <Empty text="იტვირთება..." />
          : rows.length === 0 ? <Empty text="გასასწორებელი არაფერია" /> : (
          <Table>
            <thead><tr><Th>{t('period')}</Th>{!isSpecialist && <Th>{t('specialist')}</Th>}<Th>{t('child')}</Th><Th>{t('program')}</Th><Th>აცდენა</Th><Th>მიზეზი</Th><Th>{' '}</Th></tr></thead>
            <tbody>
              {rows.map(d => (
                <tr key={d.id}>
                  <Td className="whitespace-nowrap">{String(d.month).padStart(2, '0')}.{d.year}</Td>
                  {!isSpecialist && <Td>{names.employee(d.employeePn)}</Td>}
                  <Td className="font-medium">{names.child(d.childPn)}</Td>
                  <Td>{names.program(d.programCode)}</Td>
                  <Td>{KIND_LABEL[d.kind]} · {d.ownVisits} ვიზიტი</Td>
                  <Td><div>{names.reason(d.reasonCode)}</div><div className="text-xs text-slate-500">{d.resolutionNote}</div></Td>
                  <Td>
                    <Button variant={isSpecialist ? 'primary' : 'secondary'} className="!px-3 !py-1.5" onClick={() => {
                      useStore.setState({ openReport: { year: d.year, month: d.month, employeePn: d.employeePn } });
                      onOpenReport();
                    }}>{isSpecialist ? <><Pencil size={14} /> გასწორება</> : 'რეპორტის ნახვა'}</Button>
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
