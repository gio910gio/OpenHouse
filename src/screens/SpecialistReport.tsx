import { Fragment, useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { useT } from '../i18n';
import { Card, PageHeader, Button, Input, Select, Badge, Table, Th, Td, Empty } from '../ui/primitives';
import type { Deviation, Report, ReportItem, Tariff } from '../types';
import { Plus, Copy, Trash2, Upload } from 'lucide-react';
import * as api from '../lib/api';
import { MonthPicker } from '../ui/MonthPicker';
import { MONTHS_FULL } from '../ui/DatePicker';
import { Modal, ToastBar, useToast } from '../ui/shared';
import { errorText } from '../lib/common';
import { usePlan } from '../lib/usePlan';
import { findPlanLine, tariffsForMonth } from '../lib/comparison';
import { money, payrollTaxes } from '../lib/pay';
import { parseReportExcel, type ReportExcelResult } from '../lib/reportExcel';

const groupKey = (i: Pick<ReportItem, 'programCode' | 'funderCode' | 'statusCode'>) => [i.programCode, i.funderCode, i.statusCode].join('|');
const NO_TARIFF = '||';

function uid() { return Math.random().toString(36).slice(2, 10); }

export function SpecialistReport() {
  const t = useT();
  const { reports, children, programs, funders, statuses, visitTimes, tariffs, rejectionReasons, currentUserPn, previewRole, upsertReport, refreshReports, employees, openReport } = useStore();
  const now = new Date();
  const [year, setYear] = useState(openReport?.year ?? now.getFullYear());
  const [month, setMonth] = useState(openReport?.month ?? now.getMonth() + 1);
  const pn = currentUserPn ?? '';
  const isSpecialist = previewRole === 'specialist';
  const { toast, notify } = useToast();
  const [selectedPn, setSelectedPn] = useState(isSpecialist ? pn : openReport?.employeePn ?? '');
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

  const existing = reports.find(r => r.year === year && r.month === month && r.employeePn === targetPn);
  const [report, setReport] = useState<Report | null>(existing ?? null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [upload, setUpload] = useState<(ReportExcelResult & { fileName: string }) | null>(null);
  const [fixedById, setFixedById] = useState<Map<string, number> | null>(null);
  const seesFixed = isSpecialist || previewRole === 'director' || previewRole === 'admin';

  // ფიქსირებულს ბაზა აძლევს მხოლოდ თვითონ თანამშრომელს, დირექტორს და ადმინს
  useEffect(() => {
    setFixedById(null);
    if (!seesFixed) return;
    let alive = true;
    api.getFixedSalaries(year, month).then(x => { if (alive) setFixedById(x); }).catch(() => undefined);
    return () => { alive = false; };
  }, [seesFixed, year, month]);

  // მენეჯერის უარი ან თანხმობა რეპორტს სხვა ეკრანიდან ცვლის
  useEffect(() => {
    useStore.setState({ openReport: null });
    refreshReports().catch(() => undefined);
  }, [refreshReports]);

  // ეკრანზე ჩაწერილი შეუნახავი სტრიქონები რჩება, სანამ ბაზაში ეს რეპორტი არ შეიცვლება
  const savedKey = JSON.stringify(existing ?? null);
  useEffect(() => {
    const saved = JSON.parse(savedKey) as Report | null;
    setReport(saved ? sorted(saved) : null);
  }, [year, month, targetPn, savedKey]);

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

  /** ბაზა სტრიქონების რიგს არ ინახავს: პროგრამით და ბავშვის სახელით ლაგდება. */
  function sorted(r: Report): Report {
    const label = (i: ReportItem) => `${groupKey(i)} ${children.find(c => c.personalNumber === i.childPn)?.fullName ?? ''}`;
    return { ...r, items: [...r.items].sort((a, b) => label(a).localeCompare(label(b), 'ka')) };
  }

  const createNew = () => setReport({ id: uid(), year, month, employeePn: targetPn, state: 'draft', items: [] });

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
      const tariff = monthTariffs.find(x => x.programCode === i.programCode && x.funderCode === i.funderCode && x.statusCode === i.statusCode);
      return {
        ...i, id: uid(), reportId: id, correctionMode: false, overridePrice: false,
        tariffId: tariff?.id ?? null, price: tariff?.price ?? 0, visitTime: tariff?.visitTime ?? null,
      };
    });
    setReport({ id, year, month, employeePn: targetPn, state: report?.state ?? 'draft', items });
    const missing = items.filter(i => !i.tariffId).length;
    notify(missing ? 'err' : 'ok', missing ? `${missing} სტრიქონს ამ თვეში ტარიფი აღარ აქვს, აირჩიეთ პროგრამა თავიდან` : 'გადმოკოპირდა. შეამოწმეთ და შეინახეთ');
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
    visitTime: null, visits: 0, price: 0, overridePrice: false, correctionMode: false, ...base,
  });
  const fromTariff = (x: Tariff) => ({
    tariffId: x.id, programCode: x.programCode, funderCode: x.funderCode, statusCode: x.statusCode,
    visitTime: x.visitTime ?? null, price: x.price, overridePrice: false,
  });
  const setItems = (change: (items: ReportItem[]) => ReportItem[]) => setReport(r => r && { ...r, items: change(r.items) });
  const updateRow = (id: string, patch: Partial<ReportItem>) => setItems(items => items.map(i => i.id === id ? { ...i, ...patch } : i));
  const removeRow = (id: string) => setItems(items => items.filter(i => i.id !== id));

  // როგორც Excel-ის ფორმაში: პროგრამა + დამფინანსებელი + სტატუსი ერთხელ, ქვემოთ — ბავშვები
  const groups: { key: string; items: ReportItem[] }[] = [];
  for (const item of report?.items ?? []) {
    const key = groupKey(item);
    const group = groups.find(g => g.key === key);
    if (group) group.items.push(item); else groups.push({ key, items: [item] });
  }
  const freeTariffs = monthTariffs.filter(x => !groups.some(g => g.key === groupKey(x)));
  const addGroup = (tariffId: string) => {
    const tariff = monthTariffs.find(x => x.id === tariffId);
    if (tariff) setItems(items => [...items, newItem(fromTariff(tariff))]);
  };
  const changeGroup = (key: string, tariffId: string) => {
    const tariff = monthTariffs.find(x => x.id === tariffId);
    if (tariff) setItems(items => items.map(i => groupKey(i) === key ? { ...i, ...fromTariff(tariff) } : i));
  };
  const addChild = (base: ReportItem) => setItems(items => [...items, newItem({
    tariffId: base.tariffId, programCode: base.programCode, funderCode: base.funderCode, statusCode: base.statusCode,
    visitTime: base.visitTime, price: base.price, overridePrice: base.overridePrice,
  })]);

  /** რა უშლის ხელს გაგზავნას. */
  const problem = (): string | null => {
    const items = report?.items ?? [];
    if (!items.length && !correcting) return 'რეპორტი ცარიელია';
    if (items.some(i => !i.tariffId && rowEditable(i))) return 'აირჩიეთ პროგრამა იქ, სადაც ტარიფი აღარ არის';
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
    const found = saved && returned.find(d => d.childPn === saved.childPn && groupKey(d) === groupKey(saved) && d.visitTime === (saved.visitTime ?? null));
    if (!found) return '';
    return [rejectionReasons.find(r => r.code === found.reasonCode)?.name, found.resolutionNote].filter(Boolean).join('. ');
  };
  const childName = (childPn: string) => children.find(c => c.personalNumber === childPn)?.fullName ?? childPn;

  const isAdmin = previewRole === 'admin';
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
    const r = { ...report, state };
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

  const { lines: planLines } = usePlan(year, month);
  const reportChildren = new Set((report?.items ?? []).map(i => i.childPn).filter(Boolean));
  const planFor = (item: ReportItem) => {
    const line = item.childPn ? findPlanLine(planLines, item) : undefined;
    if (!line) return null;
    const mine = (report?.items ?? []).filter(i => findPlanLine(planLines, i)?.id === line.id).reduce((sum, i) => sum + Number(i.visits || 0), 0);
    return { planned: line.visits, over: mine > line.visits };
  };
  const otherReports = reports.filter(r => r.year === year && r.month === month && r.employeePn !== targetPn);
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
  const earned = sumMoney(report?.items ?? []);
  const fixed = employee && fixedById ? fixedById.get(employee.id) ?? 0 : null;
  const gross = fixed === null ? null : money(fixed + earned);
  const lari = (n: number) => `${n.toFixed(2)} ₾`;
  const summary: [string, string][] = [
    ['ჩართულია საპენსიოში', employee?.pensionEnrolled ? 'დიახ' : 'არა'],
    ['ვიზიტები სულ', String(sumVisits(report?.items ?? []))],
    ['გამომუშავებული', lari(earned)],
    ...(gross === null || fixed === null ? [] : [
      ['ფიქსირებული', lari(fixed)],
      ['დარიცხული სულ', lari(gross)],
      ['ხელზე ასაღები', lari(payrollTaxes(gross, !!employee?.pensionEnrolled).net)],
    ] as [string, string][]),
  ];

  const chooseFile = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file || !employee) return;
    const result = await parseReportExcel(file, {
      monthName: MONTHS_FULL[month - 1], specialist: employee.fullName, tariffs: monthTariffs, children, programs, funders, statuses,
    });
    setUpload({ ...result, fileName: file.name });
  };
  const applyUpload = () => {
    if (!upload) return;
    const id = report?.id ?? uid();
    setReport({
      id, year, month, employeePn: targetPn, state: report?.state ?? 'draft',
      items: upload.rows.map(r => newItem({ ...fromTariff(r.tariff), reportId: id, childPn: r.childPn, visits: r.visits })),
    });
    setUpload(null);
    notify('ok', 'გადმოვიდა. შეამოწმეთ და გაგზავნეთ');
  };
  let rowNumber = 0;

  return (
    <div>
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
            {employees.filter(e => e.role === 'specialist').map(e => <option key={e.id} value={e.personalNumber}>{e.fullName}</option>)}
          </Select>
        )}
        {!report && targetPn && canEditReport && <Button onClick={createNew}><Plus size={16} /> {t('new_report')}</Button>}
        {report && <Badge tone={report.state === 'finalized' ? 'green' : report.state === 'in_correction' ? 'amber' : 'blue'}>{t(report.state)}</Badge>}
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
              <Th>№</Th><Th>პ/ნ</Th><Th>სახელი, გვარი</Th><Th>ვიზიტის დრო</Th><Th>ვიზიტები</Th><Th>გეგმა</Th><Th>ფასი</Th><Th>ხელფასი</Th>{canEditReport && <Th>{' '}</Th>}
            </tr></thead>
            <tbody>
              {groups.map((group, groupIndex) => {
                const first = group.items[0];
                const current = monthTariffs.find(x => groupKey(x) === group.key);
                return (
                  <Fragment key={groupIndex}>
                    <tr className="bg-teal-50 font-medium text-teal-950" data-group>
                      <td colSpan={4} className="border-b border-teal-100 px-4 py-2">
                        {canBuild ? (
                          <Select value={current?.id ?? ''} aria-label="პროგრამა, დამფინანსებელი, სტატუსი" className="w-full font-medium" onChange={e => changeGroup(group.key, e.target.value)}>
                            {!current && <option value="">{group.key === NO_TARIFF ? 'აირჩიეთ პროგრამა' : `${programName(first.programCode)} · ${funderName(first.funderCode)} · ${statusName(first.statusCode)} — ტარიფი აღარ არის`}</option>}
                            {monthTariffs.filter(x => x === current || freeTariffs.includes(x)).map(x => <option key={x.id} value={x.id}>{tariffLabel(x)}</option>)}
                          </Select>
                        ) : group.key === NO_TARIFF ? 'პროგრამა არჩეული არ არის' : `${programName(first.programCode)} · ${funderName(first.funderCode)} · ${statusName(first.statusCode)}`}
                      </td>
                      <Td>{sumVisits(group.items)}</Td><Td>{''}</Td><Td>{''}</Td><Td className="whitespace-nowrap">{lari(sumMoney(group.items))}</Td>{canEditReport && <Td>{''}</Td>}
                    </tr>
                    {group.items.map(item => {
                      const plan = planFor(item);
                      rowNumber += 1;
                      return (
                        <Fragment key={item.id}>
                        <tr className={item.correctionMode ? 'bg-amber-50' : ''}>
                          <Td className="text-slate-500">{rowNumber}</Td>
                          <Td>{rowEditable(item)
                            ? <Input value={item.childPn} list="report-children" inputMode="numeric" aria-label="ბავშვის პირადი ნომერი" placeholder="პირადი ნომერი" className="w-36" onChange={e => updateRow(item.id, { childPn: e.target.value.trim() })} />
                            : <span className="font-mono text-xs">{item.childPn}</span>}</Td>
                          <Td>{rowEditable(item) ? (
                            <Select value={children.some(c => c.personalNumber === item.childPn) ? item.childPn : ''} aria-label="ბავშვის სახელი" className="w-full min-w-44" onChange={e => updateRow(item.id, { childPn: e.target.value })}>
                              <option value="">{t('dash_placeholder')}</option>
                              {children.map(c => <option key={c.id} value={c.personalNumber}>{c.fullName}</option>)}
                            </Select>
                          ) : childName(item.childPn)}</Td>
                          <Td className="whitespace-nowrap">{visitTimeName(item.visitTime ?? '') || '—'}</Td>
                          <Td>{rowEditable(item)
                            ? <Input type="number" min={1} max={999} aria-label="ვიზიტების რაოდენობა" value={item.visits || ''} onChange={e => updateRow(item.id, { visits: +e.target.value })} className="w-20" />
                            : item.visits}</Td>
                          <Td className={plan?.over ? 'font-medium text-red-600' : 'text-slate-600'}>{plan ? `${plan.planned}${plan.over ? ' — გეგმაზე მეტია' : ''}` : '—'}</Td>
                          <Td className="whitespace-nowrap">{lari(Number(item.price || 0))}</Td>
                          <Td className="whitespace-nowrap font-medium">{lari(Number(item.visits || 0) * Number(item.price || 0))}</Td>
                          {canEditReport && <Td>{rowEditable(item) && <button aria-label="სტრიქონის წაშლა" onClick={() => removeRow(item.id)} className="p-1 text-red-600"><Trash2 size={16} /></button>}</Td>}
                        </tr>
                        {item.correctionMode && (
                          <tr className="bg-amber-50"><td colSpan={9} className="border-b border-amber-200 px-4 pb-3">
                            <div className="flex flex-wrap items-center gap-3 text-sm text-amber-900">
                              <span>დაბრუნდა გასასწორებლად{reasonFor(item) && `: ${reasonFor(item)}`}</span>
                              {correcting && canEditReport && (
                                <Select value={item.tariffId ?? ''} aria-label="ჩანაწერის პროგრამა" className="max-w-full" onChange={e => {
                                  const tariff = monthTariffs.find(x => x.id === e.target.value);
                                  if (tariff) updateRow(item.id, fromTariff(tariff));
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
                    {canBuild && (
                      <tr><td colSpan={9} className="border-b border-slate-200 px-4 py-1.5">
                        <button className="inline-flex items-center gap-1 text-sm font-medium text-teal-700 hover:underline" onClick={() => addChild(first)}><Plus size={14} /> ბავშვის დამატება</button>
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </Table>
          {canBuild && (
            <div className="p-4">
              {monthTariffs.length === 0
                ? <p className="text-sm text-slate-500">ამ თვეში ტარიფი არ არის. ტარიფს დირექტორი ან ადმინი ამატებს.</p>
                : freeTariffs.length > 0 && (
                  <Select value="" aria-label="პროგრამის დამატება" className="w-full max-w-xl" onChange={e => addGroup(e.target.value)}>
                    <option value="">+ პროგრამის დამატება</option>
                    {freeTariffs.map(x => <option key={x.id} value={x.id}>{tariffLabel(x)}</option>)}
                  </Select>
                )}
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
