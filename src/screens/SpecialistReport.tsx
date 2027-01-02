import { Fragment, useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { useT } from '../i18n';
import { Card, PageHeader, Button, Input, Select, Badge, Table, Th, Td, Empty } from '../ui/primitives';
import type { Deviation, RefItem, Report, ReportItem, Tariff, TariffRequest } from '../types';
import { ArrowLeft, Plus, Copy, Pencil, Trash2, Upload } from 'lucide-react';
import * as api from '../lib/api';
import { MonthPicker } from '../ui/MonthPicker';
import { MONTHS_FULL } from '../ui/DatePicker';
import { AddChild } from '../ui/AddChild';
import { Field, Modal, ToastBar, useToast } from '../ui/shared';
import { errorText } from '../lib/common';
import { usePlan } from '../lib/usePlan';
import { comparisonKey, findPlanLine, findTariff, hasPlanList, tariffsForMonth } from '../lib/comparison';
import { money } from '../lib/pay';
import { useReportMoney } from '../lib/useReportMoney';
import { parseReportExcel, type ReportExcelResult } from '../lib/reportExcel';

/** price მხოლოდ ახალ, დაუმტკიცებელ ტარიფზე იკითხება; დანარჩენი ფასები ტარიფიდან მოდის */
type GroupHead = Pick<ReportItem, 'programCode' | 'funderCode' | 'statusCode' | 'visitTime' | 'price'> & { names?: ReportItem['names'] };
const groupKey = (i: Omit<GroupHead, 'price' | 'names'>) => [i.programCode, i.funderCode, i.statusCode, i.visitTime ?? ''].join('|');

export const REPORT_TONE = { draft: 'slate', submitted: 'blue', in_correction: 'amber', finalized: 'green' } as const;

function uid() { return Math.random().toString(36).slice(2, 10); }

export interface OpenReport { year: number; month: number; employeePn: string }

/** ერთი რეპორტი: შევსება, გასწორება და ნახვა. სია — Reports.tsx-ში. */
export function SpecialistReport({ start, onBack }: { start: OpenReport; onBack: () => void }) {
  const t = useT();
  const { reports, children, programs, funders, statuses, visitTimes, tariffs, rejectionReasons, currentUserPn, previewRole, upsertReport, refreshReports, employees } = useStore();
  const [year, setYear] = useState(start.year);
  const [month, setMonth] = useState(start.month);
  const pn = currentUserPn ?? '';
  const isSpecialist = previewRole === 'specialist';
  const { toast, notify } = useToast();
  const [selectedPn, setSelectedPn] = useState(isSpecialist ? pn : start.employeePn);
  const targetPn = isSpecialist ? pn : selectedPn;
  const [saving, setSaving] = useState(false);
  const [colleagueVisits, setColleagueVisits] = useState<api.ColleagueVisit[]>([]);

  // სპეციალისტი სხვის რეპორტს ვერ კითხულობს; ბაზა აძლევს მხოლოდ სახელს და რაოდენობას.
  useEffect(() => {
    if (!isSpecialist) return;
    let alive = true;
    api.getColleagueVisits(year, month)
      .then(rows => { if (alive) setColleagueVisits(rows); })
      .catch(() => { if (alive) setColleagueVisits([]); });
    return () => { alive = false; };
  }, [isSpecialist, year, month, reports]);

  /** სხვების გაგზავნილი; null — ჯერ არ ვიცით, ნულად არ უნდა ჩანდეს */
  const [sent, setSent] = useState<api.SentVisits[] | null>(null);
  useEffect(() => {
    setSent(null);
    if (!targetPn) return;
    let alive = true;
    api.getSentVisits(year, month, targetPn).then(rows => { if (alive) setSent(rows); }).catch(() => undefined);
    return () => { alive = false; };
  }, [year, month, targetPn, reports]);

  const existing = reports.find(r => r.year === year && r.month === month && r.employeePn === targetPn);
  const [report, setReport] = useState<Report | null>(existing ?? null);
  const fileInput = useRef<HTMLInputElement>(null);
  /** პროგრამა დამატებულია, ბავშვი ჯერ არა */
  const [emptyHeads, setEmptyHeads] = useState<GroupHead[]>([]);
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [changing, setChanging] = useState<string | null>(null);
  const [upload, setUpload] = useState<(ReportExcelResult & { fileName: string }) | null>(null);
  // მენეჯერის უარი ან თანხმობა რეპორტს სხვა ეკრანიდან ცვლის
  useEffect(() => {
    refreshReports().catch(() => undefined);
  }, [refreshReports]);

  // ეკრანზე ჩაწერილი შეუნახავი სტრიქონები რჩება, სანამ ბაზაში ეს რეპორტი არ შეიცვლება
  const savedKey = JSON.stringify(existing ?? null);
  const isAdmin = previewRole === 'admin';
  /** რეპორტი თუ ჯერ არ არის, ვისაც შევსება შეუძლია, ცარიელი ფორმა მაშინვე ეხსნება */
  const blank = (): Report => ({ id: uid(), year, month, employeePn: targetPn, state: 'draft', items: [] });
  useEffect(() => {
    const saved = JSON.parse(savedKey) as Report | null;
    setReport(saved ? linked(sorted(saved)) : targetPn && (isAdmin || targetPn === pn) ? blank() : null);
    setEmptyHeads([]); setAddingTo(null); setChanging(null);
  }, [year, month, targetPn, savedKey]);

  const { moneyOf } = useReportMoney(savedKey);
  const [returned, setReturned] = useState<Deviation[]>([]);
  useEffect(() => {
    setReturned([]);
    if (existing?.state !== 'in_correction') return;
    let alive = true;
    api.getDeviations({ year, month }).then(list => {
      if (alive) setReturned(list.filter(d => d.employeePn === targetPn && d.state === 'rejected' && d.kind !== 'price_differs'));
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [year, month, targetPn, existing?.state, savedKey]);

  const [requests, setRequests] = useState<TariffRequest[]>([]);
  useEffect(() => {
    let alive = true;
    api.getTariffRequests().then(list => { if (alive) setRequests(list.filter(q => q.year === year && q.month === month && q.employeePn === targetPn)); }).catch(() => undefined);
    return () => { alive = false; };
  }, [year, month, targetPn, savedKey]);

  /** ბაზა სტრიქონების რიგს არ ინახავს: პროგრამით და ბავშვის სახელით ლაგდება. */
  function sorted(r: Report): Report {
    const label = (i: ReportItem) => `${groupKey(i)} ${children.find(c => c.personalNumber === i.childPn)?.fullName ?? ''}`;
    return { ...r, items: [...r.items].sort((a, b) => label(a).localeCompare(label(b), 'ka')) };
  }

  /** მონახაზში უტარიფოდ ჩაწერილი სტრიქონი ფასს იღებს, როგორც კი ტარიფი დაემატება. */
  function linked(r: Report): Report {
    if (r.state !== 'draft') return r;
    return { ...r, items: r.items.map(i => i.tariffId ? i : { ...i, ...withTariff(i) }) };
  }

  const back = () => {
    const content = (items: ReportItem[]) => items.map(i => [groupKey(i), i.childPn, i.visits, i.tariffId ? '' : i.price, i.excessReason].join()).sort().join(';');
    const saved = existing ? linked(existing) : null;
    if (canEditReport && report && content(report.items) !== content(saved?.items ?? []) && !confirm('შეუნახავი ცვლილება დაიკარგება. დავბრუნდეთ სიაში?')) return;
    onBack();
  };

  const monthTariffs = tariffsForMonth(tariffs, year, month).filter(x => x.personalNumber === targetPn);

  // ფასი და ტარიფი ამ თვის მოქმედი ტარიფიდან მოდის, ძველი თვიდან არ გადმოდის
  const copyFromPrev = () => {
    const pm = month === 1 ? 12 : month - 1;
    const py = month === 1 ? year - 1 : year;
    const prev = reports.find(r => r.year === py && r.month === pm && r.employeePn === targetPn);
    if (!prev?.items.length) { notify('err', `${String(pm).padStart(2, '0')}.${py}-ის რეპორტი არ არის`); return; }
    if (report?.items.length && !confirm('ამ თვის ჩაწერილი სტრიქონები წინა თვის სტრიქონებით ჩანაცვლდება. გავაგრძელოთ?')) return;
    const id = report?.id ?? uid();
    const items = prev.items.map(i => {
      return { ...i, id: uid(), reportId: id, correctionMode: false, payer: 'open_house' as const, excessReason: '', names: {}, ...withTariff(i) };
    });
    setReport({ id, year, month, employeePn: targetPn, state: report?.state ?? 'draft', items });
    const missing = items.filter(i => !i.tariffId).length;
    notify(missing ? 'err' : 'ok', missing ? `${missing} სტრიქონს ამ თვეში ტარიფი აღარ აქვს; გაგზავნისას დირექტორი განიხილავს` : 'გადმოკოპირდა. შეამოწმეთ და შეინახეთ');
  };

  const programName = (code: string) => programs.find(p => p.code === code)?.name ?? code;
  const funderName = (code: string) => funders.find(p => p.code === code)?.name ?? code;
  const statusName = (code: string) => statuses.find(p => p.code === code)?.name ?? code;
  const visitTimeName = (code: string) => visitTimes.find(p => p.code === code)?.name || code;
  const tariffLabel = (tariff: Tariff) => [
    programName(tariff.programCode),
    funderName(tariff.funderCode),
    statusName(tariff.statusCode),
    tariff.visitTime ? visitTimeName(tariff.visitTime) : null,
    `${Number(tariff.price).toFixed(2)} ₾`,
  ].filter(Boolean).join(' · ');
  const newItem = (base: Partial<ReportItem>): ReportItem => ({
    id: uid(), reportId: report?.id ?? '', childPn: '', tariffId: null, programCode: '', funderCode: '', statusCode: '',
    visitTime: null, visits: 0, price: 0, overridePrice: false, correctionMode: false, payer: 'open_house', excessReason: '', names: {}, ...base,
  });
  function fromTariff(x: Tariff) {
    return {
      tariffId: x.id, programCode: x.programCode, funderCode: x.funderCode, statusCode: x.statusCode,
      visitTime: x.visitTime ?? null, price: x.price, overridePrice: false,
    };
  }
  /** არჩეული პროგრამა თავისი ტარიფით. ტარიფი თუ არ არის, სპეციალისტის ფასი რჩება და დირექტორი განიხილავს. */
  function withTariff(h: GroupHead) {
    const tariff = findTariff(tariffsForMonth(tariffs, year, month), targetPn, h);
    if (tariff) return { ...fromTariff(tariff), visitTime: h.visitTime ?? tariff.visitTime ?? null };
    return {
      programCode: h.programCode, funderCode: h.funderCode, statusCode: h.statusCode, visitTime: h.visitTime ?? null,
      tariffId: null, price: h.price, overridePrice: true,
    };
  }
  const tariffPrice = (h: GroupHead) => { const x = withTariff(h); return x.tariffId ? x.price : null; };
  // გაგზავნილში სახელები ისეა, როგორც გაგზავნისას იყო
  const headLabel = (h: GroupHead) => [h.names?.program ?? programName(h.programCode), h.names?.funder ?? funderName(h.funderCode), h.names?.status ?? statusName(h.statusCode), h.names?.time ?? visitTimeName(h.visitTime ?? '')].filter(Boolean).join(' · ');
  const setItems = (change: (items: ReportItem[]) => ReportItem[]) => setReport(r => r && { ...r, items: change(r.items) });
  const updateRow = (id: string, patch: Partial<ReportItem>) => setItems(items => items.map(i => i.id === id ? { ...i, ...patch } : i));

  // როგორც Excel-ის ფორმაში: პროგრამა + დამფინანსებელი + სტატუსი ერთხელ, ქვემოთ — ბავშვები
  const groups: { key: string; head: GroupHead; items: ReportItem[] }[] = [];
  for (const item of report?.items ?? []) {
    const key = groupKey(item);
    const group = groups.find(g => g.key === key);
    if (group) group.items.push(item); else groups.push({ key, head: item, items: [item] });
  }
  for (const head of emptyHeads) {
    const key = groupKey(head);
    if (!groups.some(g => g.key === key)) groups.push({ key, head, items: [] });
  }
  const groupKeys = groups.map(g => g.key);
  const addGroup = (head: GroupHead) => { setEmptyHeads(list => [...list, head]); setAddingTo(groupKey(head)); };
  const changeGroup = (key: string, head: GroupHead) => {
    setItems(items => items.map(i => groupKey(i) === key ? { ...i, names: {}, ...withTariff(head) } : i));
    setEmptyHeads(list => list.map(h => groupKey(h) === key ? head : h));
    setAddingTo(current => current === key ? groupKey(head) : current);
    setChanging(null);
  };
  const removeGroup = (key: string, count: number) => {
    if (count && !confirm(`პროგრამა წაიშლება ${count} ბავშვთან ერთად. გავაგრძელოთ?`)) return;
    setItems(items => items.filter(i => groupKey(i) !== key));
    setEmptyHeads(list => list.filter(h => groupKey(h) !== key));
  };
  const removeRow = (item: ReportItem) => {
    // ბოლო ბავშვის წაშლისას პროგრამა რჩება, რომ სხვა ბავშვი ჩაიწეროს
    if (!correcting) setEmptyHeads(list => list.some(h => groupKey(h) === groupKey(item)) ? list : [...list, item]);
    setItems(items => items.filter(i => i.id !== item.id));
  };
  const addChild = (head: GroupHead, child: { childPn: string; visits: number }) =>
    setItems(items => [...items, newItem({ ...withTariff(head), childPn: child.childPn, visits: child.visits })]);

  /** რა უშლის ხელს გაგზავნას. */
  const problem = (): string | null => {
    const items = report?.items ?? [];
    if (!items.length && !correcting) return 'რეპორტი ცარიელია';
    const noTariff = items.find(i => !i.tariffId && !(i.price > 0) && rowEditable(i));
    const noTime = canBuild && items.find(i => !i.visitTime);
    if (noTime) return `მიუთითეთ ვიზიტის დრო: ${headLabel(noTime)}`;
    if (noTariff) return `მიუთითეთ ახალი ტარიფის ფასი: ${headLabel(noTariff)}`;
    if (items.some(i => !children.some(c => c.personalNumber === i.childPn))) return 'ყველა სტრიქონში მიუთითეთ ბავშვი';
    const noVisits = items.find(i => !Number.isInteger(i.visits) || i.visits < 1);
    if (noVisits) return `ვიზიტების რაოდენობა არ წერია: ${childName(noVisits.childPn)}`;
    for (const g of groups) {
      const twice = g.items.find((i, n) => g.items.findIndex(x => x.childPn === i.childPn) !== n);
      if (twice) return `ერთ პროგრამაში ორჯერ წერია: ${childName(twice.childPn)}`;
    }
    return null;
  };
  /** უარის მიზეზი; ეძებს ბაზაში შენახული სტრიქონით, რადგან ეკრანზე ბავშვი ან პროგრამა შეიძლება უკვე შეცვლილია. */
  const reasonFor = (item: ReportItem) => {
    const saved = existing?.items.find(x => x.id === item.id);
    const found = saved && returned.find(d => d.childPn === saved.childPn && groupKey(d) === groupKey(saved));
    if (!found) return '';
    return [rejectionReasons.find(r => r.code === found.reasonCode)?.name, found.resolutionNote].filter(Boolean).join('. ');
  };
  const childName = (childPn: string) => children.find(c => c.personalNumber === childPn)?.fullName ?? childPn;

  /** სპეციალისტს დაბრუნებულ რეპორტში მხოლოდ უარყოფილი სტრიქონი ეხსნება. ადმინი ყველაფერს ცვლის. */
  const correcting = report?.state === 'in_correction' && !isAdmin;
  // იგივე წესს ბაზაც ამოწმებს (save_report)
  const canEditReport = isAdmin || (targetPn === pn && (!report || report.state === 'draft' || report.state === 'in_correction'));
  const rowEditable = (item: ReportItem) => canEditReport && (!correcting || item.correctionMode);
  const canBuild = canEditReport && !correcting;

  const save = async (state: Report['state']) => {
    if (!report) return;
    const stop = state === 'submitted' ? problem() : null;
    if (stop) { notify('err', stop); return; }
    // მეტობა თუ აღარ არის, მისი მიზეზიც აღარ ინახება
    const r = { ...report, state, items: report.items.map(i => i.excessReason && sent && planStatus === 'ready' && !excessOf(i) ? { ...i, excessReason: '' } : i) };
    setSaving(true);
    try {
      const saved = await api.saveReport(r, correcting);
      upsertReport(saved);
      setReport(sorted(saved));
      notify('ok', state === 'submitted' ? 'რეპორტი გაიგზავნა' : 'შენახულია');
    } catch (error) {
      notify('err', errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const { lines: planLines, status: planStatus } = usePlan(year, month);
  const reportChildren = new Set((report?.items ?? []).map(i => i.childPn).filter(Boolean));
  /** ბავშვის წარდგენილი, სხვების გაგზავნილი და რამდენი რჩება ამ სტრიქონს. ერთ წარდგენილს ამ რეპორტის სხვა პროგრამებიც ხარჯავს. */
  const limitFor = (item: Pick<ReportItem, 'childPn' | 'funderCode' | 'visitTime'> & { id?: string }) => {
    const key = comparisonKey(planLines, item);
    const same = (x: Pick<ReportItem, 'childPn' | 'funderCode' | 'visitTime'>) => x.childPn === item.childPn && comparisonKey(planLines, x) === key;
    const planned = planStatus === 'ready' ? findPlanLine(planLines, item)?.visits ?? (hasPlanList(planLines, item) ? 0 : null) : null;
    const others = sent && planStatus === 'ready' ? sent.filter(same).reduce((sum, x) => sum + x.visits, 0) : null;
    const mine = (report?.items ?? []).filter(x => x.id !== item.id && same(x)).reduce((sum, x) => sum + Number(x.visits || 0), 0);
    return { planned, others, mine, left: planned === null || others === null ? null : Math.max(0, planned - others - mine) };
  };
  const excessOf = (item: ReportItem) => {
    const { left } = limitFor(item);
    return left === null ? 0 : Math.max(0, Number(item.visits || 0) - left);
  };
  const limitText = (head: GroupHead, childPn: string) => {
    const x = limitFor({ childPn, funderCode: head.funderCode, visitTime: head.visitTime });
    return [
      planStatus !== 'ready' ? '' : x.planned === null ? 'წარდგენილი ჯერ არ არის' : x.planned === 0 ? 'წარდგენილში არ არის' : `წარდგენილი: ${x.planned}`,
      x.others === null ? '' : `სხვებმა გაგზავნეს: ${x.others}`,
      x.mine ? `თქვენს სხვა პროგრამაში: ${x.mine}` : '',
      x.left === null ? '' : `დარჩენილია: ${x.left}`,
    ].filter(Boolean).join(' · ');
  };
  const otherReports = reports.filter(r => r.year === year && r.month === month && r.employeePn !== targetPn && r.state !== 'draft');
  const otherReportRows: api.ColleagueVisit[] = isSpecialist ? colleagueVisits : otherReports.flatMap(r =>
    r.items
      .filter(i => reportChildren.has(i.childPn))
      .map(i => ({
        employeeName: employees.find(e => e.personalNumber === r.employeePn)?.fullName ?? r.employeePn,
        childPn: i.childPn, programCode: i.programCode, visits: i.visits,
      }))
  );
  const employee = employees.find(e => e.personalNumber === targetPn);
  const sumVisits = (items: ReportItem[]) => items.reduce((sum, i) => sum + Number(i.visits || 0), 0);
  const sumMoney = (items: ReportItem[]) => money(items.reduce((sum, i) => sum + Number(i.visits || 0) * Number(i.price || 0), 0));
  const total = report ? moneyOf(report) : null;
  const lari = (n: number) => `${n.toFixed(2)} ₾`;
  const summary: [string, string][] = [
    ['ჩართულია საპენსიოში', employee?.pensionEnrolled ? 'დიახ' : 'არა'],
    ...(total ? [
      ['ვიზიტები სულ', String(total.visits)],
      ...(total.fixed === null ? [] : [['ფიქსირებული', lari(total.fixed)]]),
      ['გამომუშავებული', lari(total.earned)],
      ...(total.bonus === null ? [] : [['ბონუსი', lari(total.bonus)]]),
      ...(total.addition ? [['დამატება', lari(total.addition)]] : []),
      ...(total.gross === null || total.net === null ? [] : [['დარიცხული სულ', lari(total.gross)], ['ხელზე ასაღები', lari(total.net)]]),
    ] as [string, string][] : []),
  ];

  const chooseFile = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file || !employee) return;
    const result = await parseReportExcel(file, {
      monthName: MONTHS_FULL[month - 1], specialist: employee.fullName, tariffs: monthTariffs, children, programs, funders, statuses, visitTimes,
    });
    setUpload({ ...result, fileName: file.name });
  };
  const applyUpload = () => {
    if (!upload) return;
    const id = report?.id ?? uid();
    setReport({
      id, year, month, employeePn: targetPn, state: report?.state ?? 'draft',
      items: upload.rows.map(r => newItem({ ...fromTariff(r.tariff), visitTime: r.visitTime, reportId: id, childPn: r.childPn, visits: r.visits })),
    });
    setUpload(null);
    notify('ok', 'გადმოვიდა. შეამოწმეთ და გაგზავნეთ');
  };
  let rowNumber = 0;

  return (
    <div>
      <button type="button" className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-teal-700 hover:underline" onClick={back}><ArrowLeft size={16} /> რეპორტების სია</button>
      <PageHeader title={t('reports')} actions={
        <>
          <Button variant="secondary" onClick={() => fileInput.current?.click()} disabled={!canBuild || !employee}><Upload size={16} /> {t('upload_excel')}</Button>
          <input ref={fileInput} type="file" accept=".xlsx" className="hidden" aria-label="რეპორტის Excel ფაილი" onChange={e => chooseFile(e.target.files?.[0])} />
          <Button variant="secondary" onClick={copyFromPrev} disabled={!canBuild || !targetPn}><Copy size={16} /> {t('previous_month')}</Button>
        </>
      } />
      <Card className="p-4 mb-4 flex items-center gap-3 flex-wrap">
        <MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} />
        {!isSpecialist && (
          <Select value={selectedPn} onChange={e => setSelectedPn(e.target.value)}>
            <option value="">{t('select_specialist')}</option>
            {employees.filter(e => e.role === 'specialist' || e.personalNumber === selectedPn).map(e => <option key={e.id} value={e.personalNumber}>{e.fullName}</option>)}
          </Select>
        )}
        {report && <Badge tone={REPORT_TONE[report.state]}>{t(report.state)}</Badge>}
      </Card>

      {report ? (
        <Card>
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-b border-slate-200 p-4">
            <div>
              <div className="font-semibold text-slate-900">{employee?.fullName ?? targetPn}</div>
              <div className="text-sm text-slate-500">ა(ა)იპ ღია სახლი · {MONTHS_FULL[month - 1]} {year}</div>
            </div>
            <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {summary.map(([label, value]) => (
                <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="font-semibold text-slate-900">{value}</dd></div>
              ))}
            </dl>
          </div>
          <fieldset disabled={!canEditReport} className="min-w-0">
          <datalist id="report-children">{children.map(c => <option key={c.id} value={c.personalNumber}>{c.fullName}</option>)}</datalist>
          <Table>
            <thead><tr>
              <Th>№</Th><Th>პ/ნ</Th><Th>სახელი, გვარი</Th><Th>ვიზიტის დრო</Th><Th>ვიზიტები</Th><Th>წარდგენილი</Th><Th>სხვების გაგზავნილი</Th><Th>დარჩენილი</Th><Th>ფასი</Th><Th>ხელფასი</Th>{canEditReport && <Th>{' '}</Th>}
            </tr></thead>
            <tbody>
              {groups.map((group, groupIndex) => {
                const isNew = group.items.length ? group.items.some(i => !i.tariffId) : tariffPrice(group.head) === null;
                const request = isNew ? requests.find(q => groupKey(q) === group.key) : undefined;
                // მთლიანად დაბრუნებული პროგრამა (მაგ. ტარიფი არ დამტკიცდა) ერთიანად იცვლება
                const canChange = canBuild || (correcting && canEditReport && group.items.every(i => i.correctionMode));
                return (
                  <Fragment key={groupIndex}>
                    {changing === group.key ? (
                      <tr className="bg-teal-50" data-group><td colSpan={11} className="border-b border-teal-100 px-4 py-3">
                        <GroupPicker initial={group.head} taken={correcting ? [] : groupKeys.filter(k => k !== group.key)} tariffs={monthTariffs} tariffLabel={tariffLabel} tariffPrice={tariffPrice}
                          button="შეცვლა" onPick={h => changeGroup(group.key, h)} onCancel={() => setChanging(null)} {...{ programs, funders, statuses, visitTimes }} />
                      </td></tr>
                    ) : (
                      <tr className="bg-teal-50 font-medium text-teal-950" data-group>
                        <td colSpan={4} className="border-b border-teal-100 px-4 py-2">
                          {headLabel(group.head)}
                          {!group.head.visitTime && canBuild && <span className="ml-2"><Badge tone="amber">დრო არ არის მითითებული</Badge></span>}
                          {isNew && (request || canBuild) && <span className="ml-2">{request?.state === 'rejected' && report.state !== 'submitted'
                            ? <Badge tone="red">ტარიფი არ დამტკიცდა: {request.note}</Badge>
                            : <Badge tone="amber">{request?.state === 'pending' && report.state !== 'draft' ? 'ახალი ტარიფი, ელოდება დირექტორს' : 'ახალი ტარიფი, დირექტორი დაადასტურებს'}</Badge>}</span>}
                        </td>
                        <Td>{sumVisits(group.items)}</Td><Td>{''}</Td><Td>{''}</Td><Td>{''}</Td><Td>{''}</Td><Td className="whitespace-nowrap">{lari(sumMoney(group.items))}</Td>
                        {canEditReport && <Td className="whitespace-nowrap">{canChange && <button type="button" aria-label="პროგრამის შეცვლა" title="პროგრამის შეცვლა" onClick={() => setChanging(group.key)} className="p-1 text-teal-700"><Pencil size={16} /></button>}
                          {canBuild && <button type="button" aria-label="პროგრამის წაშლა" title="პროგრამის წაშლა" onClick={() => removeGroup(group.key, group.items.length)} className="p-1 text-red-600"><Trash2 size={16} /></button>}</Td>}
                      </tr>
                    )}
                    {group.items.map(item => {
                      const limit = limitFor(item);
                      const excess = excessOf(item);
                      rowNumber += 1;
                      return (
                        <Fragment key={item.id}>
                        <tr className={item.correctionMode ? 'bg-amber-50' : ''}>
                          <Td className="text-slate-500">{rowNumber}</Td>
                          <Td>{correcting && rowEditable(item)
                            ? <Input value={item.childPn} list="report-children" inputMode="numeric" aria-label="ბავშვის პირადი ნომერი" placeholder="პირადი ნომერი" className="w-36" onChange={e => updateRow(item.id, { childPn: e.target.value.trim() })} />
                            : <span className="font-mono text-xs">{item.childPn}</span>}</Td>
                          <Td>{correcting && rowEditable(item) ? (
                            <Select value={children.some(c => c.personalNumber === item.childPn) ? item.childPn : ''} aria-label="ბავშვის სახელი" className="w-full min-w-44" onChange={e => updateRow(item.id, { childPn: e.target.value })}>
                              <option value="">{t('dash_placeholder')}</option>
                              {children.map(c => <option key={c.id} value={c.personalNumber}>{c.fullName}</option>)}
                            </Select>
                          ) : item.names.child ?? childName(item.childPn)}</Td>
                          <Td className="whitespace-nowrap">{(item.names.time ?? visitTimeName(item.visitTime ?? '')) || '—'}</Td>
                          <Td>{rowEditable(item)
                            ? <Input type="number" min={1} max={999} aria-label="ვიზიტების რაოდენობა" value={item.visits || ''} onChange={e => updateRow(item.id, { visits: +e.target.value })} className="w-20" />
                            : item.visits}</Td>
                          <Td>{limit.planned ?? '—'}</Td>
                          <Td>{limit.others ?? '—'}</Td>
                          <Td className={excess ? 'font-semibold text-red-600' : 'font-semibold text-teal-700'}>{limit.left ?? '—'}</Td>
                          <Td className="whitespace-nowrap">{lari(Number(item.price || 0))}</Td>
                          <Td className="whitespace-nowrap font-medium">{lari(Number(item.visits || 0) * Number(item.price || 0))}</Td>
                          {canEditReport && <Td>{rowEditable(item) && <button type="button" aria-label="სტრიქონის წაშლა" title="წაშლა" onClick={() => removeRow(item)} className="p-1 text-red-600"><Trash2 size={16} /></button>}</Td>}
                        </tr>
                        {excess > 0 && (
                          <tr className="bg-amber-50" data-excess><td colSpan={11} className="border-b border-amber-200 px-4 py-2">
                            <div className="flex flex-wrap items-center gap-3 text-sm text-amber-900">
                              <span>დარჩენილზე {excess}-ით მეტია.</span>
                              {rowEditable(item)
                                ? <Input value={item.excessReason} maxLength={500} aria-label="მეტობის მიზეზი" placeholder="მიზეზი (არ არის სავალდებულო)" className="w-full sm:w-96" onChange={e => updateRow(item.id, { excessReason: e.target.value })} />
                                : item.excessReason && <span>მიზეზი: {item.excessReason}</span>}
                            </div>
                          </td></tr>
                        )}
                        {item.correctionMode && (
                          <tr className="bg-amber-50"><td colSpan={11} className="border-b border-amber-200 px-4 pb-3">
                            <div className="flex flex-wrap items-center gap-3 text-sm text-amber-900">
                              <span>დაბრუნდა გასასწორებლად{reasonFor(item) && `: ${reasonFor(item)}`}</span>
                              {correcting && canEditReport && !canChange && (
                                <Select value={item.tariffId ?? ''} aria-label="ჩანაწერის პროგრამა" className="max-w-full" onChange={e => {
                                  const tariff = monthTariffs.find(x => x.id === e.target.value);
                                  if (tariff) updateRow(item.id, { names: {}, ...fromTariff(tariff), visitTime: tariff.visitTime ?? item.visitTime });
                                }}>
                                  {!monthTariffs.some(x => x.id === item.tariffId) && <option value={item.tariffId ?? ''}>აირჩიეთ პროგრამა</option>}
                                  {monthTariffs.map(x => <option key={x.id} value={x.id}>{tariffLabel(x)}</option>)}
                                </Select>
                              )}
                            </div>
                          </td></tr>
                        )}
                        </Fragment>
                      );
                    })}
                    {canBuild && changing !== group.key && (
                      <tr><td colSpan={11} className="border-b border-slate-200 px-4 py-1.5">
                        {addingTo === group.key
                          ? <AddChild inline label="დამატება" taken={new Set(group.items.map(i => i.childPn))} hint={pn => limitText(group.head, pn)} onAdd={c => addChild(group.head, c)} />
                          : <button type="button" className="inline-flex items-center gap-1 text-sm font-medium text-teal-700 hover:underline" onClick={() => setAddingTo(group.key)}><Plus size={14} /> ბავშვის დამატება</button>}
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </Table>
          {canBuild && (
            <div className="p-4">
              <GroupPicker taken={groupKeys} tariffs={monthTariffs} tariffLabel={tariffLabel} tariffPrice={tariffPrice} button="პროგრამის დამატება" onPick={addGroup} {...{ programs, funders, statuses, visitTimes }} />
            </div>
          )}
          </fieldset>
          {canEditReport && (
            <div className="flex gap-2 border-t p-4">
              {canBuild && <Button variant="secondary" onClick={() => save('draft')} disabled={saving}>{saving ? 'იტვირთება...' : t('save')}</Button>}
              <Button onClick={() => save('submitted')} disabled={saving}>{t('submit')}</Button>
            </div>
          )}
        </Card>
      ) : <Empty text={t('no_data')} />}

      {otherReportRows.length > 0 && (
        <Card className="p-4 mt-4">
          <div className="text-sm font-medium mb-3">{t('same_children_other')}</div>
          <Table>
            <thead><tr><Th>{t('specialist')}</Th><Th>{t('child')}</Th><Th>{t('program')}</Th><Th>{t('visits')}</Th></tr></thead>
            <tbody>
              {otherReportRows.map((row, index) => (
                <tr key={index}>
                  <Td>{row.employeeName}</Td>
                  <Td>{children.find(c => c.personalNumber === row.childPn)?.fullName ?? row.childPn}</Td>
                  <Td>{programName(row.programCode)}</Td>
                  <Td>{row.visits}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="text-xs text-slate-500 mt-2">{t('prices_not_displayed')}</div>
        </Card>
      )}
      {upload && (
        <Modal title={`რეპორტის ატვირთვა — ${MONTHS_FULL[month - 1]} ${year}`} onClose={() => setUpload(null)}>
          <div className="space-y-4 text-sm">
            <div className="break-all font-medium">{upload.fileName}</div>
            {upload.errors.length > 0 ? (
              <>
                <p className="text-red-700">ნაპოვნია {upload.errors.length} შეცდომა. ფაილი არ გადმოვიდა; გაასწორეთ და სცადეთ თავიდან.</p>
                <div className="max-h-80 overflow-auto rounded-md border border-slate-200">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-left"><tr><th className="p-2">სტრიქონი</th><th className="p-2">სვეტი</th><th className="p-2">შეცდომა</th></tr></thead>
                    <tbody>{upload.errors.slice(0, 200).map((e, i) => (
                      <tr key={i} className="border-t border-slate-100 align-top"><td className="p-2">{e.row || '—'}</td><td className="p-2">{e.column}</td><td className="p-2">{e.message}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              </>
            ) : <p>შეცდომა არ არის: {new Set(upload.rows.map(r => r.childPn)).size} ბავშვი, {upload.rows.reduce((s, r) => s + r.visits, 0)} ვიზიტი.</p>}
            {upload.notes.length > 0 && <ul className="max-h-48 list-disc space-y-1 overflow-auto rounded-md bg-amber-50 p-3 pl-7 text-amber-900">{upload.notes.map(n => <li key={n}>{n}</li>)}</ul>}
            {upload.errors.length === 0 && !!report?.items.length && <p className="rounded-md bg-amber-50 p-3 text-amber-900">ამ თვის ჩაწერილი სტრიქონები ფაილის სტრიქონებით ჩანაცვლდება.</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setUpload(null)}>{t('close')}</Button>
              {upload.errors.length === 0 && <Button onClick={applyUpload}>გადმოტანა</Button>}
            </div>
          </div>
        </Modal>
      )}
      <ToastBar toast={toast} />
    </div>
  );
}

const OTHER = 'other';

/**
 * პროგრამის არჩევა თანამშრომლის ტარიფებიდან ერთი ხაზით. „სხვა“ ხსნის ოთხ ველს და ფასს:
 * ახალ ტარიფს რეპორტის გაგზავნის შემდეგ დირექტორი განიხილავს. ერთი კომბინაცია რეპორტში ერთხელ იწერება.
 */
function GroupPicker({ programs, funders, statuses, visitTimes, tariffs, tariffLabel, tariffPrice, taken, button, initial, onPick, onCancel }: {
  programs: RefItem[]; funders: RefItem[]; statuses: RefItem[]; visitTimes: RefItem[]; tariffs: Tariff[];
  tariffLabel: (t: Tariff) => string; tariffPrice: (head: GroupHead) => number | null; taken: string[];
  button: string; initial?: GroupHead; onPick: (head: GroupHead) => void; onCancel?: () => void;
}) {
  const blank: GroupHead = { programCode: '', funderCode: '', statusCode: '', visitTime: null, price: 0 };
  const [other, setOther] = useState(!!initial && !tariffs.some(x => x.visitTime && groupKey(x as GroupHead) === groupKey(initial)));
  const [head, setHead] = useState<GroupHead>(initial ?? blank);
  const [problem, setProblem] = useState('');
  const ready = !!(head.programCode && head.funderCode && head.statusCode && head.visitTime);
  const twice = ready && taken.includes(groupKey(head));
  const known = ready ? tariffPrice(head) : null;
  const done = (h: GroupHead) => {
    onPick({ programCode: h.programCode, funderCode: h.funderCode, statusCode: h.statusCode, visitTime: h.visitTime, price: h.price });
    setHead(blank); setProblem(''); setOther(false);
  };
  const change = (patch: Partial<GroupHead>) => { setHead({ ...head, ...patch }); setProblem(''); };
  const choose = (id: string) => {
    const tariff = tariffs.find(x => x.id === id);
    if (!tariff) { setOther(id === OTHER); setHead(blank); setProblem(''); return; }
    const next: GroupHead = { programCode: tariff.programCode, funderCode: tariff.funderCode, statusCode: tariff.statusCode, visitTime: tariff.visitTime || null, price: tariff.price };
    if (next.visitTime) { done(next); return; }
    // ტარიფში დრო არ წერია: დარჩენილია მხოლოდ დროის მითითება
    setHead(next); setOther(true); setProblem('ამ ტარიფში დრო არ წერია, მიუთითეთ ვიზიტის დრო');
  };
  const pick = () => {
    if (!ready) { setProblem('აირჩიეთ პროგრამა, დამფინანსებელი, სტატუსი და ვიზიტის დრო'); return; }
    if (twice) return;
    if (known === null && !(head.price > 0)) { setProblem('ჩაწერეთ ახალი ტარიფის ფასი'); return; }
    done(head);
  };
  const free = tariffs.filter(x => !x.visitTime || !taken.includes(groupKey(x as GroupHead)));
  const fields: ['programCode' | 'funderCode' | 'statusCode' | 'visitTime', string, RefItem[]][] = [
    ['programCode', 'პროგრამა', programs], ['funderCode', 'დამფინანსებელი', funders], ['statusCode', 'სპეციალისტის სტატუსი', statuses],
    ['visitTime', 'ვიზიტის დრო', visitTimes],
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Select value={other ? OTHER : ''} aria-label="ტარიფის არჩევა" className="w-full max-w-2xl" onChange={e => choose(e.target.value)}>
          <option value="">{initial ? 'აირჩიეთ სხვა ტარიფი' : '+ პროგრამის დამატება: აირჩიეთ ტარიფებიდან'}</option>
          {free.map(x => <option key={x.id} value={x.id}>{tariffLabel(x)}</option>)}
          <option value={OTHER}>სხვა, სიაში არ არის</option>
        </Select>
        {onCancel && !other && <Button variant="secondary" onClick={onCancel}>არა</Button>}
      </div>
      {!other && !free.length && !initial && <p className="text-sm text-slate-500">{tariffs.length ? 'ყველა ტარიფი უკვე დამატებულია.' : 'ტარიფები ჯერ არ არის.'} ახლის ჩასაწერად აირჩიეთ „სხვა, სიაში არ არის“.</p>}
      {other && (
        <div>
          <div className="flex flex-wrap items-end gap-3">
            {fields.map(([key, label, list]) => (
              <div key={key} className={`w-full ${key === 'visitTime' ? 'sm:w-32' : 'sm:w-48'}`}><Field label={label}>
                <Select value={head[key] ?? ''} aria-label={label} className="w-full" onChange={e => change({ [key]: key === 'visitTime' ? e.target.value || null : e.target.value })}>
                  <option value="">აირჩიეთ</option>
                  {list.filter(x => x.state === 'active' || x.code === head[key]).map(x => <option key={x.code} value={x.code}>{x.name}</option>)}
                </Select>
              </Field></div>
            ))}
            <div className="w-28"><Field label="ფასი, ₾">
              <Input type="number" min={0} step="0.01" aria-label="ახალი ტარიფის ფასი" className="w-full" disabled={known !== null} value={known ?? (head.price || '')} onChange={e => change({ price: Number(e.target.value) })} />
            </Field></div>
            <Button onClick={pick} disabled={twice}>{!initial && <Plus size={16} />} {button}</Button>
            {onCancel && <Button variant="secondary" onClick={onCancel}>არა</Button>}
          </div>
          {problem || twice ? <p role="alert" className="mt-2 text-sm text-red-600">{problem || 'ეს კომბინაცია უკვე დამატებულია. ბავშვი იქ ჩაამატეთ.'}</p>
            : <p className="mt-2 text-sm text-slate-600">{known !== null ? 'ეს ტარიფი უკვე გაქვთ, ფასი იქიდან მოდის.' : 'ახალ ტარიფს რეპორტის გაგზავნის შემდეგ დირექტორი დაადასტურებს.'}</p>}
        </div>
      )}
    </div>
  );
}
