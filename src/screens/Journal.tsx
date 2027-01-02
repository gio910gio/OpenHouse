import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { Button, Card, Empty, Input, Select, Table, Td, Th } from '../ui/primitives';
import { ToastBar, useToast } from '../ui/shared';
import { MONTHS_FULL } from '../ui/DatePicker';
import { YEARS } from '../ui/MonthPicker';
import type { Payer, RefItem, Report } from '../types';
import * as api from '../lib/api';
import { errorText } from '../lib/common';
import { money, PAYER_NAME, PAYERS } from '../lib/pay';

const PAGE = 100;
const nameIn = (list: RefItem[], code: string) => list.find(x => x.code === code)?.name || code;

/** ჟურნალი Excel-ის სტილში: გაგზავნილი რეპორტების ყველა ჩანაწერი. იცვლება მხოლოდ ორგანიზაცია, „კლიენტის“ ვიზიტებზე. */
export function Journal() {
  const { reports, employees, children, programs, funders, statuses, visitTimes, previewRole, refreshReports } = useStore();
  const { toast, notify } = useToast();
  const isSpecialist = previewRole === 'specialist';
  const canChange = previewRole === 'manager' || previewRole === 'director' || previewRole === 'admin';
  const sent = reports.filter(r => r.state !== 'draft');
  const latest = sent.reduce<Report | null>((best, r) => !best || r.year * 12 + r.month > best.year * 12 + best.month ? r : best, null);
  const now = new Date();
  // თავიდან ბოლო თვე ჩანს, სადაც ჩანაწერია; 0 — ყველა
  const [period, setPeriod] = useState<{ year: number; month: number } | null>(null);
  const year = period?.year ?? latest?.year ?? now.getFullYear();
  const month = period?.month ?? latest?.month ?? now.getMonth() + 1;
  const [employeePn, setEmployeePn] = useState('');
  const [payer, setPayer] = useState<Payer | ''>('');
  const [funder, setFunder] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [closed, setClosed] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!canChange) return;
    api.getClosedMonths().then(setClosed).catch(() => undefined);
  }, [canChange]);
  // ფილტრის შეცვლისას მონიშვნა იხსნება, რომ უხილავი ჩანაწერი არ შეიცვალოს
  useEffect(() => { setPage(0); setPicked(new Set()); }, [year, month, employeePn, payer, funder, search]);

  const people = new Map(employees.map(e => [e.personalNumber, e.fullName]));
  const kids = new Map(children.map(c => [c.personalNumber, c.fullName]));
  const person = (pn: string) => people.get(pn) ?? pn;
  const kid = (pn: string) => kids.get(pn) ?? pn;
  const isAdmin = previewRole === 'admin';
  const clients = new Set(funders.filter(f => f.name.trim() === 'კლიენტი').map(f => f.code));
  const needle = search.trim().toLowerCase();
  const rows = sent
    .filter(r => (!year || r.year === year) && (!month || r.month === month) && (!employeePn || r.employeePn === employeePn))
    .sort((a, b) => b.year - a.year || b.month - a.month || person(a.employeePn).localeCompare(person(b.employeePn), 'ka'))
    .flatMap(report => report.items
      .filter(i => (!payer || i.payer === payer) && (!funder || i.funderCode === funder) && (!needle || i.childPn.includes(needle) || (i.names.child ?? kid(i.childPn)).toLowerCase().includes(needle)))
      .map(item => ({
        report, item,
        // სახელები ისეა, როგორც გაგზავნისას იყო; ცნობარის შეცვლა ძველ ჩანაწერს არ ცვლის
        employee: item.names.employee ?? person(report.employeePn), child: item.names.child ?? kid(item.childPn),
        program: item.names.program ?? nameIn(programs, item.programCode), funder: item.names.funder ?? nameIn(funders, item.funderCode),
        status: item.names.status ?? nameIn(statuses, item.statusCode), time: item.names.time ?? (item.visitTime ? nameIn(visitTimes, item.visitTime) : ''),
      }))
      .sort((a, b) => a.program.localeCompare(b.program, 'ka') || a.child.localeCompare(b.child, 'ka')));
  const changeable = ({ report, item }: (typeof rows)[number]) => canChange && !!closed && (isAdmin || !closed.has(`${report.year}-${report.month}`)) && clients.has(item.funderCode);
  const free = rows.filter(changeable);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(page * PAGE, (page + 1) * PAGE);
  const authors = [...new Set(sent.map(r => r.employeePn))].sort((a, b) => person(a).localeCompare(person(b), 'ka'));

  const change = async (ids: string[], to: Payer) => {
    setBusy(true);
    try {
      const count = await api.setReportPayer(ids, to);
      notify('ok', `შეიცვალა: ${count} ჩანაწერი — ${PAYER_NAME[to]}`);
      setPicked(new Set());
    } catch (e) { notify('err', errorText(e)); }
    try { await refreshReports(); } catch (e) { notify('err', errorText(e)); }
    setBusy(false);
  };
  const toggle = (id: string) => setPicked(old => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });

  return (
    <div>
      <Card className="mb-4 flex flex-wrap items-center gap-3 p-4">
        <Select value={year} aria-label="წელი" onChange={e => setPeriod({ year: +e.target.value, month })}>
          <option value={0}>ყველა წელი</option>{YEARS.map(y => <option key={y} value={y}>{y}</option>)}
        </Select>
        <Select value={month} aria-label="თვე" onChange={e => setPeriod({ year, month: +e.target.value })}>
          <option value={0}>ყველა თვე</option>{MONTHS_FULL.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </Select>
        {!isSpecialist && (
          <Select value={employeePn} aria-label="სპეციალისტი" onChange={e => setEmployeePn(e.target.value)}>
            <option value="">ყველა სპეციალისტი</option>{authors.map(pn => <option key={pn} value={pn}>{person(pn)}</option>)}
          </Select>
        )}
        <Select value={payer} aria-label="ორგანიზაცია" onChange={e => setPayer(e.target.value as Payer | '')}>
          <option value="">ყველა ორგანიზაცია</option>{PAYERS.map(p => <option key={p} value={p}>{PAYER_NAME[p]}</option>)}
        </Select>
        <Select value={funder} aria-label="დამფინანსებელი" className="max-w-56" onChange={e => setFunder(e.target.value)}>
          <option value="">ყველა დამფინანსებელი</option>{funders.map(f => <option key={f.code} value={f.code}>{f.name || f.code}</option>)}
        </Select>
        <Input value={search} aria-label="ბავშვის ძებნა" placeholder="ბავშვი ან პ/ნ" className="w-44" onChange={e => setSearch(e.target.value)} />
      </Card>
      {free.length > 0 && (
        <Card className="mb-4 flex flex-wrap items-center gap-3 p-3 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={picked.size === free.length} onChange={() => setPicked(picked.size === free.length ? new Set() : new Set(free.map(r => r.item.id)))} /> ყველა „კლიენტის“ მონიშვნა ({free.length})</label>
          {picked.size > 0 && <>
            <span className="font-medium">მონიშნულია {picked.size}:</span>
            {PAYERS.map(p => <Button key={p} variant="secondary" className="!px-2.5 !py-1 !text-xs" disabled={busy} onClick={() => void change([...picked], p)}>{PAYER_NAME[p]}</Button>)}
          </>}
        </Card>
      )}
      <Card className="[&_table]:text-xs [&_td]:!px-1 [&_th]:!px-1 [&_th]:!whitespace-normal">
        {rows.length === 0 ? <Empty text="ჩანაწერი არ არის" /> : (
          <Table>
            <thead><tr>
              {free.length > 0 && <Th>{' '}</Th>}
              <Th>№</Th><Th>წელი</Th><Th>თვე</Th><Th>ორგანიზაცია</Th><Th>სპეციალისტი</Th><Th>პროგრამა</Th><Th>დამფინანსებელი</Th><Th>სტატუსი</Th><Th>პ/ნ</Th><Th>სახელი, გვარი</Th><Th>ვიზიტის დრო</Th><Th>რაოდენობა</Th><Th>ფასი</Th><Th>თანხა</Th>
            </tr></thead>
            <tbody>
              {shown.map((row, index) => {
                const { report: r, item: i } = row;
                const open = changeable(row);
                return (
                  <tr key={i.id} data-entry className={i.payer === 'kiladze' ? 'bg-amber-50' : ''}>
                    {free.length > 0 && <Td>{open && <input type="checkbox" aria-label="მონიშვნა" checked={picked.has(i.id)} onChange={() => toggle(i.id)} />}</Td>}
                    <Td className="text-slate-500">{page * PAGE + index + 1}</Td><Td>{r.year}</Td><Td>{MONTHS_FULL[r.month - 1]}</Td>
                    <Td className="whitespace-nowrap">{open
                      ? <Select value={i.payer} aria-label="ჩანაწერის ორგანიზაცია" className="!px-1.5 !py-1 text-xs" disabled={busy} onChange={e => void change([i.id], e.target.value as Payer)}>{PAYERS.map(p => <option key={p} value={p}>{PAYER_NAME[p]}</option>)}</Select>
                      : PAYER_NAME[i.payer]}</Td>
                    <Td className="font-medium">{row.employee}</Td><Td>{row.program}</Td><Td>{row.funder}</Td><Td>{row.status}</Td>
                    <Td className="tabular-nums">{i.childPn}</Td><Td>{row.child}</Td><Td className="whitespace-nowrap">{row.time || '—'}</Td>
                    <Td>{i.visits}</Td><Td>{i.price.toFixed(2)}</Td><Td className="font-medium">{money(i.visits * i.price).toFixed(2)}</Td>
                  </tr>
                );
              })}
              <tr className="bg-slate-50 font-semibold" data-total>
                {free.length > 0 && <Td>{''}</Td>}
                <td colSpan={11} className="py-1.5">სულ: {rows.length} ჩანაწერი</td>
                <Td>{rows.reduce((sum, x) => sum + x.item.visits, 0)}</Td><Td>{''}</Td><Td>{money(rows.reduce((sum, x) => sum + money(x.item.visits * x.item.price), 0)).toFixed(2)}</Td>
              </tr>
            </tbody>
          </Table>
        )}
      </Card>
      {pages > 1 && (
        <div className="mt-3 flex items-center justify-end gap-3 text-sm">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>წინა</Button>
          <span>გვერდი {page + 1} / {pages}</span>
          <Button variant="secondary" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>შემდეგი</Button>
        </div>
      )}
      <p className="mt-2 text-xs text-slate-500">მონახაზი აქ არ ჩანს.{canChange && ` ორგანიზაცია იცვლება ${isAdmin ? '' : 'მხოლოდ ღია თვეში და '}მხოლოდ იქ, სადაც დამფინანსებელი „კლიენტია“.`}</p>
      <ToastBar toast={toast} />
    </div>
  );
}
