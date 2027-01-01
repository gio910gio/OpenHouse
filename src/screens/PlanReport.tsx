import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { useT } from '../i18n';
import { Card, PageHeader, Button, Input, Select, Badge, Table, Th, Td, Empty } from '../ui/primitives';
import type { Report, ReportItem, Tariff } from '../types';
import { Plus, Copy, Trash2 } from 'lucide-react';
import * as api from '../lib/api';
import { MonthPicker } from '../ui/MonthPicker';
import { ToastBar, useToast } from '../ui/shared';
import { errorText } from '../lib/common';
import { usePlan } from '../lib/usePlan';
import { findPlanLine, tariffsForMonth } from '../lib/comparison';

function uid() { return Math.random().toString(36).slice(2, 10); }

export function SpecialistReport() {
  const t = useT();
  const { reports, children, programs, funders, statuses, visitTimes, tariffs, currentUserPn, previewRole, upsertReport, employees } = useStore();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const pn = currentUserPn ?? '';
  const isSpecialist = previewRole === 'specialist';
  const { toast, notify } = useToast();
  const [selectedPn, setSelectedPn] = useState(isSpecialist ? pn : '');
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

  useEffect(() => {
    setReport(reports.find(r => r.year === year && r.month === month && r.employeePn === targetPn) ?? null);
  }, [year, month, targetPn, reports]);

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
        ...(tariff ? {} : { programCode: '', funderCode: '', statusCode: '' }),
      };
    });
    setReport({ id, year, month, employeePn: targetPn, state: report?.state ?? 'draft', items });
    const missing = items.filter(i => !i.tariffId).length;
    notify(missing ? 'err' : 'ok', missing ? `${missing} სტრიქონს ამ თვეში ტარიფი აღარ აქვს, აირჩიეთ თავიდან` : 'გადმოკოპირდა. შეამოწმეთ და შეინახეთ');
  };

  const programName = (code: string) => programs.find(p => p.code === code)?.name ?? code;
  const funderName = (code: string) => funders.find(p => p.code === code)?.name ?? code;
  const statusName = (code: string) => statuses.find(p => p.code === code)?.name ?? code;
  const visitTimeName = (code: string) => visitTimes.find(p => p.code === code)?.name || code;
  const findTariffForItem = (item: ReportItem) => {
    if (item.tariffId) {
      const byId = monthTariffs.find(x => x.id === item.tariffId);
      if (byId) return byId;
    }
    return monthTariffs.find(x =>
      x.programCode === item.programCode &&
      x.funderCode === item.funderCode &&
      x.statusCode === item.statusCode &&
      Number(x.price) === Number(item.price)
    );
  };
  const tariffLabel = (tariff: Tariff) => [
    programName(tariff.programCode),
    funderName(tariff.funderCode),
    statusName(tariff.statusCode),
    tariff.visitTime ? visitTimeName(tariff.visitTime) : null,
    `${Number(tariff.price).toFixed(2)} ₾`,
  ].filter(Boolean).join(' · ');
  const addRow = () => report && setReport({
    ...report,
    items: [...report.items, {
      id: uid(),
      reportId: report.id,
      childPn: '',
      tariffId: null,
      programCode: '',
      funderCode: '',
      statusCode: '',
      visitTime: null,
      visits: 0,
      price: 0,
      overridePrice: false,
      correctionMode: false,
    }],
  });
  const updateRow = (id: string, patch: Partial<ReportItem>) => report && setReport({ ...report, items: report.items.map(i => i.id === id ? { ...i, ...patch } : i) });
  const removeRow = (id: string) => report && setReport({ ...report, items: report.items.filter(i => i.id !== id) });
  const applyTariff = (id: string, tariffId: string) => {
    const tariff = monthTariffs.find(x => x.id === tariffId);
    if (!tariff) {
      updateRow(id, { tariffId: null, programCode: '', funderCode: '', statusCode: '', visitTime: null, price: 0, overridePrice: false });
      return;
    }
    updateRow(id, {
      tariffId: tariff.id,
      programCode: tariff.programCode,
      funderCode: tariff.funderCode,
      statusCode: tariff.statusCode,
      visitTime: tariff.visitTime ?? null,
      price: tariff.price,
      overridePrice: false,
    });
  };

  const save = async (state: Report['state']) => {
    if (!report) return;
    const r = { ...report, state };
    setSaving(true);
    try {
      const saved = await api.saveReport(r);
      upsertReport(saved);
      setReport(saved);
      notify('ok', state === 'submitted' ? 'რეპორტი გაიგზავნა' : 'შენახულია');
    } catch (error) {
      notify('err', errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const { lines: planLines } = usePlan(year, month);
  // რეპორტის ბავშვების გეგმა და რამდენია ამ რეპორტში ჩაწერილი
  const reportChildren = new Set((report?.items ?? []).map(i => i.childPn).filter(Boolean));
  const planRows = planLines.filter(l => reportChildren.has(l.childPn)).map(l => ({
    line: l,
    mine: (report?.items ?? []).filter(i => findPlanLine(planLines, i)?.id === l.id).reduce((sum, i) => sum + Number(i.visits || 0), 0),
  }));
  const otherReports = reports.filter(r => r.year === year && r.month === month && r.employeePn !== targetPn);
  const otherReportRows: api.ColleagueVisit[] = isSpecialist ? colleagueVisits : otherReports.flatMap(r =>
    r.items
      .filter(i => reportChildren.has(i.childPn))
      .map(i => ({
        employeeName: employees.find(e => e.personalNumber === r.employeePn)?.fullName ?? r.employeePn,
        childPn: i.childPn, programCode: i.programCode, visits: i.visits,
      }))
  );
  // იგივე წესს ბაზაც ამოწმებს (save_report)
  const isAdmin = previewRole === 'admin';
  const canEditReport = isAdmin || (targetPn === pn && (!report || report.state === 'draft' || report.state === 'in_correction'));

  return (
    <div>
      <PageHeader title={t('reports')} actions={
        <>
          <Button variant="secondary" onClick={copyFromPrev} disabled={!canEditReport || !targetPn}><Copy size={16} /> {t('previous_month')}</Button>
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

      {planRows.length > 0 && (
        <Card className="p-4 mb-4">
          <div className="text-sm font-medium mb-3">ამ ბავშვების გეგმა თვეში</div>
          <Table>
            <thead><tr><Th>{t('child')}</Th><Th>{t('program')}</Th><Th>{t('funder')}</Th><Th>ხანგრძლივობა</Th><Th>გეგმა</Th><Th>ამ რეპორტში</Th></tr></thead>
            <tbody>
              {planRows.map(({ line, mine }) => (
                <tr key={line.id}>
                  <Td>{children.find(c => c.personalNumber === line.childPn)?.fullName ?? line.childPn}</Td>
                  <Td>{programName(line.programCode)}</Td>
                  <Td>{funderName(line.funderCode)}</Td>
                  <Td>{visitTimeName(line.visitTime)}</Td>
                  <Td className="font-medium">{line.visits}</Td>
                  <Td className={mine > line.visits ? 'font-medium text-red-600' : ''}>{mine}{mine > line.visits ? ' — გეგმაზე მეტია' : ''}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      {report ? (
        <Card>
          {canEditReport && <div className="p-4 flex justify-end"><Button onClick={addRow}><Plus size={16} /> {t('add')}</Button></div>}
          <fieldset disabled={!canEditReport} className="min-w-0">
          <Table>
            <thead><tr>
              <Th>{t('child')}</Th><Th>{t('tariff')}</Th><Th>{t('program')}</Th><Th>{t('funder')}</Th><Th>{t('status')}</Th>
              <Th>ვიზიტის დრო</Th><Th>{t('visits')}</Th><Th>{t('price')}</Th><Th>ჯამი</Th><Th>{' '}</Th>
            </tr></thead>
            <tbody>
              {report.items.map(item => {
                const selectedTariff = findTariffForItem(item);
                const total = Number(item.visits || 0) * Number(item.price || 0);
                const child = children.find(c => c.personalNumber === item.childPn);
                return (
                  <tr key={item.id} className={item.correctionMode ? 'bg-amber-50' : ''}>
                    <Td>
                      <div className="min-w-56 space-y-2">
                        <Input
                          value={item.childPn}
                          onChange={e => updateRow(item.id, { childPn: e.target.value })}
                          placeholder="პირადი ნომერი"
                        />
                        <Select value={item.childPn} onChange={e => updateRow(item.id, { childPn: e.target.value })}>
                          <option value="">{t('dash_placeholder')}</option>
                          {children.map(c => <option key={c.id} value={c.personalNumber}>{c.fullName}</option>)}
                        </Select>
                        {child && <div className="text-xs text-slate-500">{child.fullName}</div>}
                      </div>
                    </Td>
                    <Td>
                      <Select value={selectedTariff?.id ?? ''} onChange={e => applyTariff(item.id, e.target.value)} className="min-w-72">
                        <option value="">{t('dash_placeholder')}</option>
                        {monthTariffs.map(x => <option key={x.id} value={x.id}>{tariffLabel(x)}</option>)}
                      </Select>
                    </Td>
                    <Td className="text-sm font-medium">{item.programCode ? programName(item.programCode) : '—'}</Td>
                    <Td className="text-sm">{item.funderCode ? funderName(item.funderCode) : '—'}</Td>
                    <Td className="text-sm">{item.statusCode ? statusName(item.statusCode) : '—'}</Td>
                    <Td className="text-sm">{visitTimeName(item.visitTime || selectedTariff?.visitTime || '') || '—'}</Td>
                    <Td><Input type="number" min={0} value={item.visits} onChange={e => updateRow(item.id, { visits: +e.target.value })} className="w-20" /></Td>
                    <Td className="text-sm font-medium">{Number(item.price || 0).toFixed(2)} ₾</Td>
                    <Td className="text-sm font-medium">{total.toFixed(2)} ₾</Td>
                    <Td><button onClick={() => removeRow(item.id)} className="text-red-600 p-1"><Trash2 size={16} /></button></Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          </fieldset>
          <div className={canEditReport ? 'p-4 border-t flex gap-2' : 'hidden'}>
            <Button onClick={() => save('draft')} disabled={saving}>{saving ? 'იტვირთება...' : t('save')}</Button>
            <Button onClick={() => save('submitted')} disabled={saving}>{t('submit')}</Button>
          </div>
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
      <ToastBar toast={toast} />
    </div>
  );
}
