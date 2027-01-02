import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { Button, Card, Empty, Input, Select, Table, Td, Th } from '../ui/primitives';
import { ToastBar, useToast } from '../ui/shared';
import { MONTHS_FULL } from '../ui/DatePicker';
import type { Payer, RefItem, Report, ReportItem } from '../types';
import * as api from '../lib/api';
import { errorText } from '../lib/common';
import { money, PAYER_NAME, PAYERS } from '../lib/pay';

const PAGE = 100;
const nameIn = (list: RefItem[], code: string) => list.find(x => x.code === code)?.name || code;

interface Row { report: Report; item: ReportItem; employee: string; child: string; program: string; funder: string; status: string; time: string }

type Key = 'year' | 'month' | 'payer' | 'employee' | 'program' | 'funder' | 'status' | 'pn' | 'child' | 'time' | 'visits' | 'price' | 'sum';
/** სვეტები და მათი ფილტრები: list — სიიდან არჩევა, text — ტექსტის ნაწილი, number — ზუსტი რიცხვი */
const COLUMNS: { key: Key; label: string; filter: 'list' | 'text' | 'number'; width: string; value: (r: Row) => string }[] = [
  { key: 'year', label: 'წელი', filter: 'list', width: 'min-w-14', value: r => String(r.report.year) },
  { key: 'month', label: 'თვე', filter: 'list', width: 'min-w-16', value: r => MONTHS_FULL[r.report.month - 1] },
  { key: 'payer', label: 'ორგანიზაცია', filter: 'list', width: 'min-w-20', value: r => PAYER_NAME[r.item.payer] },
  { key: 'employee', label: 'სპეციალისტი', filter: 'list', width: 'min-w-20', value: r => r.employee },
  { key: 'program', label: 'პროგრამა', filter: 'list', width: 'min-w-20', value: r => r.program },
  { key: 'funder', label: 'დამფინანსებელი', filter: 'list', width: 'min-w-20', value: r => r.funder },
  { key: 'status', label: 'სტატუსი', filter: 'list', width: 'min-w-16', value: r => r.status },
  { key: 'pn', label: 'პ/ნ', filter: 'text', width: 'min-w-20', value: r => r.item.childPn },
  { key: 'child', label: 'სახელი, გვარი', filter: 'text', width: 'min-w-20', value: r => r.child },
  { key: 'time', label: 'ვიზიტის დრო', filter: 'list', width: 'min-w-14', value: r => r.time || '—' },
  { key: 'visits', label: 'რაოდენობა', filter: 'number', width: 'min-w-10', value: r => String(r.item.visits) },
  { key: 'price', label: 'ფასი', filter: 'number', width: 'min-w-12', value: r => r.item.price.toFixed(2) },
  { key: 'sum', label: 'თანხა', filter: 'number', width: 'min-w-12', value: r => money(r.item.visits * r.item.price).toFixed(2) },
];
type Filters = Partial<Record<Key, string>>;

const passes = (row: Row, filters: Filters, except?: Key) => COLUMNS.every(c => {
  const wanted = (filters[c.key] ?? '').trim();
  if (!wanted || c.key === except) return true;
  const value = c.value(row);
  if (c.filter === 'list') return value === wanted;
  if (c.filter === 'number') return Number(value) === Number(wanted.replace(',', '.'));
  return value.toLowerCase().includes(wanted.toLowerCase());
});

/** ჟურნალი Excel-ის სტილში: გაგზავნილი რეპორტების ყველა ჩანაწერი. იცვლება მხოლოდ ორგანიზაცია, „კლიენტის“ ვიზიტებზე. */
export function Journal() {
  const { reports, employees, children, programs, funders, statuses, visitTimes, previewRole, refreshReports } = useStore();
  const { toast, notify } = useToast();
  const canChange = previewRole === 'manager' || previewRole === 'director' || previewRole === 'admin';
  const all = useMemo<Row[]>(() => {
    const people = new Map(employees.map(e => [e.personalNumber, e.fullName]));
    const kids = new Map(children.map(c => [c.personalNumber, c.fullName]));
    return reports.filter(r => r.state !== 'draft').flatMap(report => report.items.map(item => ({
      report, item,
      employee: people.get(report.employeePn) ?? report.employeePn, child: kids.get(item.childPn) ?? item.childPn,
      program: nameIn(programs, item.programCode), funder: nameIn(funders, item.funderCode),
      status: nameIn(statuses, item.statusCode), time: item.visitTime ? nameIn(visitTimes, item.visitTime) : '',
    }))).sort((a, b) => b.report.year - a.report.year || b.report.month - a.report.month
      || a.employee.localeCompare(b.employee, 'ka') || a.program.localeCompare(b.program, 'ka') || a.child.localeCompare(b.child, 'ka'));
  }, [reports, employees, children, programs, funders, statuses, visitTimes]);
  // თავიდან ბოლო თვე ჩანს, სადაც ჩანაწერია
  const [chosen, setFilters] = useState<Filters | null>(null);
  const latest = all[0]?.report;
  const filters = useMemo<Filters>(() => chosen ?? (latest ? { year: String(latest.year), month: MONTHS_FULL[latest.month - 1] } : {}), [chosen, latest]);
  const rows = useMemo(() => all.filter(r => passes(r, filters)), [all, filters]);
  // როგორც Excel-ში: სვეტის სიაში ის ჩანს, რაც სხვა ფილტრების შემდეგ რჩება
  const options = useMemo(() => new Map(COLUMNS.filter(c => c.filter === 'list').map(c => {
    const values = [...new Set(all.filter(r => passes(r, filters, c.key)).map(c.value))];
    const wanted = filters[c.key];
    if (wanted && !values.includes(wanted)) values.push(wanted);
    return [c.key, values.sort((a, b) => c.key === 'month' ? MONTHS_FULL.indexOf(a) - MONTHS_FULL.indexOf(b) : a.localeCompare(b, 'ka', { numeric: true }))];
  })), [all, filters]);
  const filtered = Object.values(filters).some(Boolean);
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [closed, setClosed] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!canChange) return;
    api.getClosedMonths().then(setClosed).catch(() => undefined);
  }, [canChange]);
  // ფილტრის შეცვლისას მონიშვნა იხსნება, რომ უხილავი ჩანაწერი არ შეიცვალოს
  useEffect(() => { setPage(0); setPicked(new Set()); }, [filters]);

  const clients = new Set(funders.filter(f => f.name.trim() === 'კლიენტი').map(f => f.code));
  const changeable = ({ report, item }: Row) => canChange && !!closed && !closed.has(`${report.year}-${report.month}`) && clients.has(item.funderCode);
  const free = rows.filter(changeable);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(page * PAGE, (page + 1) * PAGE);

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
      {free.length > 0 && (
        <Card className="mb-4 flex flex-wrap items-center gap-3 p-3 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={picked.size === free.length} onChange={() => setPicked(picked.size === free.length ? new Set() : new Set(free.map(r => r.item.id)))} /> ყველა „კლიენტის“ მონიშვნა ({free.length})</label>
          {picked.size > 0 && <>
            <span className="font-medium">მონიშნულია {picked.size}:</span>
            {PAYERS.map(p => <Button key={p} variant="secondary" className="!px-2.5 !py-1 !text-xs" disabled={busy} onClick={() => void change([...picked], p)}>{PAYER_NAME[p]}</Button>)}
          </>}
        </Card>
      )}
      <Card className="[&_table]:text-xs [&_td]:!px-1 [&_th]:!px-1 [&_th]:!min-w-0 [&_thead_input]:!px-1 [&_thead_input]:text-xs [&_thead_select]:!px-0.5 [&_thead_select]:text-xs">
        {all.length === 0 ? <Empty text="ჩანაწერი არ არის" /> : (
          <Table>
            <thead><tr>
              {free.length > 0 && <Th>{' '}</Th>}
              <Th>№</Th>
              {COLUMNS.map(c => (
                <Th key={c.key}>
                  {c.label}
                  <div className={`mt-1 ${c.width}`}>
                    {c.filter === 'list'
                      ? <Select value={filters[c.key] ?? ''} aria-label={`ფილტრი: ${c.label}`} onChange={e => setFilters({ ...filters, [c.key]: e.target.value })}>
                        <option value="">ყველა</option>{options.get(c.key)?.map(v => <option key={v} value={v}>{v}</option>)}
                      </Select>
                      : <Input value={filters[c.key] ?? ''} aria-label={`ფილტრი: ${c.label}`} inputMode={c.filter === 'number' ? 'decimal' : undefined} onChange={e => setFilters({ ...filters, [c.key]: e.target.value })} />}
                  </div>
                </Th>
              ))}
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
                <td colSpan={11} className="py-1.5">{rows.length ? `სულ: ${rows.length} ჩანაწერი` : 'ამ ფილტრით ჩანაწერი არ არის'}</td>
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
      {filtered && <button type="button" className="mt-2 text-sm font-medium text-teal-700 hover:underline" onClick={() => setFilters({})}>ყველა ფილტრის მოხსნა</button>}
      <p className="mt-2 text-xs text-slate-500">მონახაზი აქ არ ჩანს.{canChange && ' ორგანიზაცია იცვლება მხოლოდ ღია თვეში და მხოლოდ იქ, სადაც დამფინანსებელი „კლიენტია“.'}</p>
      <ToastBar toast={toast} />
    </div>
  );
}
