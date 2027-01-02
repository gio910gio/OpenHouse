import { useEffect, useState, type ReactNode } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { useStore } from '../store';
import { useT } from '../i18n';
import { Badge, Button, Card, Empty, PageHeader, Select, Table, Td } from '../ui/primitives';
import { MONTHS_FULL } from '../ui/DatePicker';
import { YEARS } from '../ui/MonthPicker';
import type { Report } from '../types';
import { errorText } from '../lib/common';
import { money } from '../lib/pay';
import { useReportMoney } from '../lib/useReportMoney';
import { Journal } from './Journal';
import { REPORT_TONE, SpecialistReport, type OpenReport } from './SpecialistReport';

const STATES: Report['state'][] = ['draft', 'submitted', 'in_correction', 'finalized'];

/** თვის რეპორტი: ჯერ სია, ხაზზე დაჭერით — თვითონ რეპორტი. */
export function Reports() {
  const [open, setOpen] = useState<OpenReport | null>(useStore(s => s.openReport));
  useEffect(() => { useStore.setState({ openReport: null }); }, []);
  const [journal, setJournal] = useState(false);
  if (open) return <SpecialistReport start={open} onBack={() => setOpen(null)} />;
  const tabs = (
    <div role="tablist" className="mb-4 inline-flex rounded-lg border border-slate-200 bg-white p-1 text-sm">
      {[false, true].map(x => (
        <button key={String(x)} type="button" role="tab" aria-selected={journal === x} onClick={() => setJournal(x)}
          className={`rounded-md px-4 py-1.5 font-medium ${journal === x ? 'bg-teal-700 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{x ? 'ჟურნალი' : 'რეპორტები'}</button>
      ))}
    </div>
  );
  return <ReportList onOpen={setOpen} tabs={tabs} journal={journal} />;
}

function ReportList({ onOpen, tabs, journal }: { onOpen: (r: OpenReport) => void; tabs: ReactNode; journal: boolean }) {
  const t = useT();
  const { reports, employees, previewRole, currentUserPn, refreshReports } = useStore();
  const isSpecialist = previewRole === 'specialist';
  const [year, setYear] = useState(0);
  const [month, setMonth] = useState(0);
  const [employeePn, setEmployeePn] = useState('');
  const [state, setState] = useState('');
  const [error, setError] = useState('');
  const { moneyOf, ready, error: moneyError } = useReportMoney(reports);
  useEffect(() => { refreshReports().catch(e => setError(errorText(e))); }, [refreshReports]);

  const nameOf = (pn: string) => employees.find(e => e.personalNumber === pn)?.fullName ?? pn;
  const authors = [...new Set(reports.map(r => r.employeePn))].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'ka'));
  const rows = reports
    .filter(r => (!year || r.year === year) && (!month || r.month === month) && (!employeePn || r.employeePn === employeePn) && (!state || r.state === state))
    .sort((a, b) => b.year - a.year || b.month - a.month || nameOf(a.employeePn).localeCompare(nameOf(b.employeePn), 'ka'))
    .map(report => ({ report, total: moneyOf(report) }));
  const withAdditions = rows.some(r => r.total.addition !== 0);
  const sum = (key: 'visits' | 'fixed' | 'earned' | 'bonus' | 'addition' | 'net') =>
    rows.every(r => r.total[key] === null) ? null : money(rows.reduce((all, r) => all + (r.total[key] ?? 0), 0));
  const amount = (n: number | null) => n === null ? '—' : n.toFixed(2);
  // იცვლება მხოლოდ მონახაზი და დაბრუნებული რეპორტი, ისიც თავისი ავტორის ან ადმინის მიერ
  const editable = (r: Report) => (r.state === 'draft' || r.state === 'in_correction') && (previewRole === 'admin' || r.employeePn === currentUserPn);
  const now = new Date();
  const problem = error || moneyError;
  const head = 'whitespace-nowrap border-b border-slate-200 bg-slate-50 px-2 py-1.5 text-left font-medium';
  const part = `${head} bg-teal-50 text-teal-950`;

  return (
    <div>
      <PageHeader title={t('reports')} actions={isSpecialist || previewRole === 'admin' ? (
        <Button onClick={() => onOpen({ year: now.getFullYear(), month: now.getMonth() + 1, employeePn: isSpecialist ? currentUserPn ?? '' : '' })}><Plus size={16} /> {t('new_report')}</Button>
      ) : undefined} />
      {tabs}
      {journal ? <Journal /> : <>
      <Card className="mb-4 flex flex-wrap items-center gap-3 p-4">
        <Select value={year} aria-label="წელი" onChange={e => setYear(+e.target.value)}>
          <option value={0}>ყველა წელი</option>
          {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
        </Select>
        <Select value={month} aria-label="თვე" onChange={e => setMonth(+e.target.value)}>
          <option value={0}>ყველა თვე</option>
          {MONTHS_FULL.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </Select>
        {!isSpecialist && (
          <Select value={employeePn} aria-label="წარმდგენი" onChange={e => setEmployeePn(e.target.value)}>
            <option value="">ყველა თანამშრომელი</option>
            {authors.map(pn => <option key={pn} value={pn}>{nameOf(pn)}</option>)}
          </Select>
        )}
        <Select value={state} aria-label="სტატუსი" onChange={e => setState(e.target.value)}>
          <option value="">ყველა სტატუსი</option>
          {STATES.map(x => <option key={x} value={x}>{t(x)}</option>)}
        </Select>
      </Card>
      {problem && <Card className="mb-4 border-red-200 bg-red-50 p-4 text-sm text-red-800">{problem}</Card>}
      <Card>
        {rows.length === 0 ? <Empty text="რეპორტი არ არის" /> : !ready && !problem ? <Empty text="იტვირთება..." /> : (
          <Table>
            <thead className="text-xs text-slate-600">
              <tr>
                <th rowSpan={2} className={head}>თვე, წელი</th><th rowSpan={2} className={head}>წარმდგენი</th><th rowSpan={2} className={head}>ვიზიტები</th>
                <th colSpan={withAdditions ? 4 : 3} className={`${part} text-center`}>დარიცხული</th>
                <th rowSpan={2} className={head}>ხელზე ასაღები</th><th rowSpan={2} className={head}>სტატუსი</th><th rowSpan={2} className={head}>{' '}</th>
              </tr>
              <tr><th className={part}>ფიქსირებული</th><th className={part}>გამომუშავებული</th><th className={part}>ბონუსი</th>{withAdditions && <th className={part}>დამატება</th>}</tr>
            </thead>
            <tbody>
              {rows.map(({ report: r, total }) => (
                <tr key={r.id} data-report tabIndex={0} className="cursor-pointer hover:bg-teal-50 focus:bg-teal-50 focus:outline-none"
                  onClick={() => onOpen(r)} onKeyDown={e => { if (e.key === 'Enter') onOpen(r); }}>
                  <Td className="whitespace-nowrap">{MONTHS_FULL[r.month - 1]} {r.year}</Td>
                  <Td className="font-medium">{nameOf(r.employeePn)}</Td>
                  <Td>{total.visits}</Td>
                  <Td>{amount(total.fixed)}</Td><Td>{amount(total.earned)}</Td><Td>{amount(total.bonus)}</Td>
                  {withAdditions && <Td>{amount(total.addition)}</Td>}
                  <Td className="font-semibold">{amount(total.net)}</Td>
                  <Td><Badge tone={REPORT_TONE[r.state]}>{t(r.state)}</Badge></Td>
                  <Td>{editable(r) && <button type="button" aria-label="რედაქტირება" title="რედაქტირება" className="p-1 text-teal-700" onClick={e => { e.stopPropagation(); onOpen(r); }}><Pencil size={16} /></button>}</Td>
                </tr>
              ))}
              <tr className="bg-slate-50 font-semibold" data-total>
                <Td>სულ</Td><Td>{rows.length} რეპორტი</Td><Td>{sum('visits')}</Td>
                <Td>{amount(sum('fixed'))}</Td><Td>{amount(sum('earned'))}</Td><Td>{amount(sum('bonus'))}</Td>
                {withAdditions && <Td>{amount(sum('addition'))}</Td>}
                <Td>{amount(sum('net'))}</Td><Td>{''}</Td><Td>{''}</Td>
              </tr>
            </tbody>
          </Table>
        )}
      </Card>
      {rows.length > 0 && <p className="mt-2 text-xs text-slate-500">ღია თვეში თანხა წინასწარია და რეპორტში ჩაწერილს აჩვენებს. თვის დახურვის შემდეგ — შენახული ხელფასია.</p>}
      </>}
    </div>
  );
}
