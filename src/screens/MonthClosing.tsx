import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, Unlock, XCircle } from 'lucide-react';
import { useStore } from '../store';
import { useT } from '../i18n';
import * as api from '../lib/api';
import { Badge, Button, Card, Empty, Input, PageHeader, Table, Td, Th } from '../ui/primitives';
import { Field, Modal, ToastBar, useToast } from '../ui/shared';
import { MonthPicker } from '../ui/MonthPicker';
import { MONTHS_FULL } from '../ui/DatePicker';
import type { NavKey } from '../ui/Layout';
import { errorText, formatDateTime } from '../lib/common';

function Line({ kind, text, action, onAction }: { kind: 'ok' | 'stop' | 'warn'; text: string; action?: string; onAction?: () => void }) {
  const Icon = { ok: CheckCircle2, stop: XCircle, warn: AlertTriangle }[kind];
  const color = { ok: 'text-emerald-600', stop: 'text-red-600', warn: 'text-amber-600' }[kind];
  return (
    <li className="flex items-start gap-3 py-2.5 text-sm">
      <Icon size={18} className={`mt-0.5 shrink-0 ${color}`} />
      <span className="min-w-0 flex-1">{text}</span>
      {action && <button className="shrink-0 font-medium text-teal-700 hover:underline" onClick={onAction}>{action}</button>}
    </li>
  );
}

export function MonthClosing({ onNavigate }: { onNavigate: (key: NavKey) => void }) {
  const t = useT();
  const employees = useStore(s => s.employees);
  const isAdmin = useStore(s => s.previewRole) === 'admin';
  const { toast, notify } = useToast();
  const now = new Date();
  // ჩვეულებრივ წინა თვე იხურება
  const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const [year, setYear] = useState(previous.getFullYear());
  const [month, setMonth] = useState(previous.getMonth() + 1);
  const [status, setStatus] = useState<api.MonthStatus | null>(null);
  const [error, setError] = useState('');
  const [ask, setAsk] = useState<'close' | 'open' | 'request' | 'reject' | null>(null);
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(v => v + 1), []);
  const openDiscrepancies = (show: 'pending' | 'returned') => {
    useStore.setState({ openDiscrepancies: { year, month, show } });
    onNavigate('discrepancies');
  };

  useEffect(() => {
    let alive = true;
    setStatus(null);
    setError('');
    api.getMonthStatus(year, month).then(x => { if (alive) setStatus(x); }).catch(e => { if (alive) setError(errorText(e)); });
    return () => { alive = false; };
  }, [year, month, version]);

  const label = `${MONTHS_FULL[month - 1]} ${year}`;
  const future = new Date(year, month - 1, 1) > now;
  const blockers = status ? status.pending + status.inCorrection + status.tariffsPending + status.tariffsRejected : 0;
  const autoDay = new Date(year, month, 21);

  const nameOf = (pn: string | null) => employees.find(e => e.personalNumber === pn)?.fullName ?? pn ?? '';
  const start = (what: NonNullable<typeof ask>) => { setProblem(''); setComment(''); setAsk(what); };

  const confirm = async () => {
    setBusy(true);
    setProblem('');
    try {
      if (ask === 'request' && !comment.trim()) throw new Error('დაწერეთ, რატომ უნდა გაიხსნას');
      if (ask === 'close') await api.closeMonth(year, month, comment.trim());
      else if (ask === 'request') await api.requestReopen(year, month, comment.trim());
      else if (ask === 'reject') await api.rejectReopen(year, month, comment.trim());
      else await api.reopenMonth(year, month);
      notify('ok', { close: `${label} დაიხურა`, open: `${label} გაიხსნა`, request: 'მოთხოვნა ადმინს გაეგზავნა', reject: 'უარი ჩაიწერა' }[ask ?? 'open']);
      setAsk(null);
      setComment('');
      reload();
      useStore.getState().refreshReports().catch(() => undefined);
    } catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader title={t('month_closing')} subtitle="დახურულ თვეში წარდგენილი, რეპორტები და აცდენები აღარ იცვლება. გახსნას დირექტორი ითხოვს, ხსნის ადმინი." />
      <Card className="max-w-3xl p-5">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 pb-4">
          <MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} />
          {status && (status.closed ? <Badge tone="violet"><Lock size={12} className="mr-1" /> დახურულია</Badge> : <Badge tone="blue">ღიაა</Badge>)}
        </div>
        {error ? <div className="py-8 text-center text-sm text-red-700">{error}. <button className="underline" onClick={reload}>სცადეთ თავიდან</button></div>
          : !status ? <Empty text="იტვირთება..." />
          : status.closed ? (
            <div className="space-y-4 pt-4 text-sm">
              <p>{label} დახურულია: {formatDateTime(status.closedAt)}, {status.kind === 'auto' ? 'ავტომატურად' : nameOf(status.closedBy)}.</p>
              {status.comment && <p className="text-slate-600">კომენტარი: {status.comment}</p>}
              {status.reopenBy && (
                <p className="rounded-md bg-amber-50 p-3 text-amber-900">
                  {nameOf(status.reopenBy)} ითხოვს გახსნას ({formatDateTime(status.reopenAt ?? null)}): {status.reopenReason}{!isAdmin && '. ელოდება ადმინის თანხმობას.'}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {isAdmin ? <>
                  <Button variant="secondary" onClick={() => start('open')}><Unlock size={16} /> {status.reopenBy ? 'თანხმობა და გახსნა' : 'თვის გახსნა'}</Button>
                  {status.reopenBy && <Button variant="secondary" className="!text-red-700" onClick={() => start('reject')}>უარი</Button>}
                </> : !status.reopenBy && <Button variant="secondary" onClick={() => start('request')}><Unlock size={16} /> გახსნის მოთხოვნა</Button>}
              </div>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-slate-100 pt-2">
                {status.pending > 0 ? <Line kind="stop" text={`გადასაწყვეტია ${status.pending} აცდენა`} action="აცდენები" onAction={() => openDiscrepancies('pending')} />
                  : <Line kind="ok" text="გადასაწყვეტი აცდენა არ არის" />}
                {status.inCorrection > 0 && <Line kind="stop" text={`სპეციალისტმა ჯერ არ გაასწორა ${status.inCorrection} ჩანაწერი`} action="აცდენები" onAction={() => openDiscrepancies('returned')} />}
                {status.tariffsPending > 0 && <Line kind="stop" text={`დასამტკიცებელია ${status.tariffsPending} ახალი ტარიფი`} action="ტარიფები" onAction={() => onNavigate('tariffs')} />}
                {status.tariffsRejected > 0 && <Line kind="stop" text={`სპეციალისტმა ჯერ არ შეცვალა ${status.tariffsRejected} დაუმტკიცებელი ტარიფი`} action="ტარიფები" onAction={() => onNavigate('tariffs')} />}
                <Line kind={status.reports ? 'ok' : 'warn'} text={`გაგზავნილი რეპორტი: ${status.reports}`} />
                {status.missing.length > 0 && <Line kind="warn" text={`რეპორტი არ გამოუგზავნია (${status.missing.length}): ${status.missing.join(', ')}`} action="თვის რეპორტი" onAction={() => onNavigate('reports')} />}
                <Line kind={status.presentations ? 'ok' : 'warn'} text={`გადაგზავნილი წარდგენილი: ${status.presentations}`} />
                {status.openPresentations > 0 && <Line kind="warn" text={`დაუსრულებელი წარდგენილი: ${status.openPresentations}`} action="წარდგენილი" onAction={() => onNavigate('plans')} />}
              </ul>
              <div className="space-y-3 border-t border-slate-200 pt-4">
                <Button disabled={blockers > 0 || future} onClick={() => start('close')}><Lock size={16} /> თვის დახურვა</Button>
                <p className="text-sm text-slate-500">
                  {future ? 'მომავალი თვე ვერ დაიხურება.'
                    : blockers > 0 ? 'წითელი პუნქტები ჯერ უნდა მოგვარდეს.'
                    : status.closedAt ? 'ეს თვე ხელით გაიხსნა, ამიტომ ავტომატურად აღარ დაიხურება.'
                    : autoDay > now ? `თუ ხელით არ დახურავთ, ავტომატურად დაიხურება ${autoDay.toLocaleDateString('en-GB').replace(/\//g, '.')}-ს.`
                    : ''}
                </p>
              </div>
            </>
          )}
      </Card>

      {ask && status && (
        <Modal title={`${{ close: 'თვის დახურვა', open: 'თვის გახსნა', request: 'გახსნის მოთხოვნა', reject: 'გახსნაზე უარი' }[ask]} — ${label}`} onClose={() => setAsk(null)}>
          <div className="space-y-4 text-sm">
            {ask === 'close' ? (
              <>
                <p>ნამდვილად დავხუროთ {label}? თვის ხელფასი შეინახება და მერე ცვლილებისთვის თვე ჯერ უნდა გაიხსნას.</p>
                {(status.missing.length > 0 || status.openPresentations > 0 || !status.reports) && (
                  <p className="rounded-md bg-amber-50 p-3 text-amber-900">
                    ყურადღება: {[
                      status.missing.length > 0 && `${status.missing.length} სპეციალისტს რეპორტი არ გამოუგზავნია`,
                      !status.reports && 'ამ თვეში გაგზავნილი რეპორტი საერთოდ არ არის',
                      status.openPresentations > 0 && `${status.openPresentations} წარდგენილი დაუსრულებელია`,
                    ].filter(Boolean).join('; ')}.
                  </p>
                )}
                <Field label="კომენტარი (არ არის სავალდებულო)"><Input value={comment} aria-label="კომენტარი" maxLength={500} className="w-full" onChange={e => setComment(e.target.value)} /></Field>
              </>
            ) : ask === 'request' ? (
              <Field label="რატომ უნდა გაიხსნას"><Input value={comment} aria-label="მიზეზი" maxLength={500} className="w-full" onChange={e => setComment(e.target.value)} /></Field>
            ) : ask === 'reject' ? (
              <Field label="კომენტარი (არ არის სავალდებულო)"><Input value={comment} aria-label="კომენტარი" maxLength={500} className="w-full" onChange={e => setComment(e.target.value)} /></Field>
            ) : <p>ნამდვილად გავხსნათ {label}? წარდგენილი, რეპორტები და აცდენები ისევ შეიცვლება. შენახული ხელფასი გაუქმდება და ხელახლა დახურვისას თავიდან დაითვლება.</p>}
            {problem && <div role="alert" className="text-red-600">{problem}</div>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => setAsk(null)}>არა</Button>
              <Button disabled={busy} onClick={() => void confirm()}>{{ close: 'დიახ, დავხუროთ', open: 'დიახ, გავხსნათ', request: 'გაგზავნა', reject: 'უარი' }[ask]}</Button>
            </div>
          </div>
        </Modal>
      )}
      <ToastBar toast={toast} />
    </div>
  );
}

const payrollTotal = (payroll: unknown) => {
  const net = (payroll as { net?: number } | undefined)?.net;
  return net === undefined ? '—' : `${Number(net).toFixed(2)} ₾`;
};

export function MonthCloseHistory() {
  const employees = useStore(s => s.employees);
  const [rows, setRows] = useState<api.AuditRow[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    api.getAuditLogs(200, 'month_closings').then(setRows).catch(e => setError(errorText(e)));
  }, []);
  useEffect(load, [load]);

  return (
    <div>
      <PageHeader title="თვის დახურვის ისტორია" />
      <Card>
        {error ? <div className="p-10 text-center text-sm text-red-700">{error}. <button className="underline" onClick={load}>სცადეთ თავიდან</button></div>
          : rows === null ? <Empty text="იტვირთება..." />
          : rows.length === 0 ? <Empty text="ჩანაწერი ჯერ არ არის" /> : (
          <Table>
            <thead><tr><Th>თვე</Th><Th>მოქმედება</Th><Th>დრო</Th><Th>ვინ</Th><Th>ხელზე ასაღები სულ</Th><Th>კომენტარი</Th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <Td className="whitespace-nowrap font-medium">{MONTHS_FULL[Number(r.details.month) - 1]} {String(r.details.year)}</Td>
                  <Td><Badge tone={r.action === 'month_close' ? 'violet' : 'blue'}>{{ month_close: 'დაიხურა', month_reopen_request: 'გახსნის მოთხოვნა', month_reopen_reject: 'გახსნაზე უარი' }[r.action] ?? 'გაიხსნა'}</Badge></Td>
                  <Td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</Td>
                  <Td>{r.details.kind === 'auto' ? 'ავტომატურად' : employees.find(e => e.personalNumber === r.actorPn)?.fullName ?? r.actorPn}</Td>
                  <Td className="whitespace-nowrap">{payrollTotal(r.details.payroll)}</Td>
                  <Td className="text-slate-600">{r.details.comment ? String(r.details.comment) : '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
