import { useMemo, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useStore } from '../store';
import { useT } from '../i18n';
import { YEARS } from '../lib/months';
import { Card, PageHeader, Button, Select, Badge, Table, Th, Td, Empty, Input } from '../ui/primitives';
import { Field, Modal } from './BasicScreens';
import type { Deviation, DeviationKind } from '../types';

function Placeholder({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} />
      <Card className="p-10 text-center text-slate-500 text-sm">ეს ეკრანი მზადდება.</Card>
    </div>
  );
}

const KIND_LABEL: Record<DeviationKind, string> = {
  visits_gt_plan: 'deviation_visits_gt',
  price_differs: 'deviation_price',
  child_outside_plan: 'deviation_outside',
  visits_lt_plan: 'deviation_visits_lt',
};

function stateBadge(state: Deviation['state']) {
  if (state === 'approved') return <Badge tone="green">დამტკიცებული</Badge>;
  if (state === 'rejected') return <Badge tone="red">უარყოფილი</Badge>;
  return <Badge tone="amber">მოლოდინში</Badge>;
}

export function DiscrepancyApproval() {
  const t = useT();
  const { deviations, employees, children, currentUserPn, resolveDeviation } = useStore();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [stateFilter, setStateFilter] = useState<Deviation['state'] | 'all'>('pending');
  const [decision, setDecision] = useState<{ dev: Deviation; action: 'approved' | 'rejected' } | null>(null);
  const [note, setNote] = useState('');

  const actor = employees.find(e => e.personalNumber === currentUserPn);
  const canDecide = actor?.role === 'director' || actor?.role === 'admin';

  const rows = useMemo(() => {
    return deviations
      .filter(d => d.year === year && d.month === month)
      .filter(d => d.required)
      .filter(d => stateFilter === 'all' || d.state === stateFilter)
      .sort((a, b) => {
        const stateOrder = { pending: 0, rejected: 1, approved: 2 };
        return stateOrder[a.state] - stateOrder[b.state] || a.employeePn.localeCompare(b.employeePn);
      });
  }, [deviations, month, stateFilter, year]);

  const pendingCount = deviations.filter(d => d.year === year && d.month === month && d.required && d.state === 'pending').length;

  const confirmDecision = () => {
    if (!decision) return;
    resolveDeviation(decision.dev.id, decision.action, note.trim());
    setDecision(null);
    setNote('');
  };

  return (
    <div>
      <PageHeader
        title="აცდენების დამტკიცება"
        subtitle="სავალდებულო გადახრები უნდა დამტკიცდეს ან დაბრუნდეს ჩასწორებაზე თვის დახურვამდე."
      />

      <Card className="p-4 mb-4 flex flex-wrap items-center gap-3">
        <Select value={year} onChange={e => setYear(+e.target.value)}>
          {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
        </Select>
        <Select value={month} onChange={e => setMonth(+e.target.value)}>
          {Array.from({ length: 12 }, (_, i) => i + 1).map(m => <option key={m} value={m}>{t('month')} {m}</option>)}
        </Select>
        <Select value={stateFilter} onChange={e => setStateFilter(e.target.value as typeof stateFilter)}>
          <option value="pending">მოლოდინში</option>
          <option value="rejected">უარყოფილი</option>
          <option value="approved">დამტკიცებული</option>
          <option value="all">ყველა</option>
        </Select>
        <div className="ml-auto text-sm text-slate-600">
          სავალდებულო pending: <span className="font-semibold text-slate-900">{pendingCount}</span>
        </div>
      </Card>

      {!canDecide && (
        <Card className="p-3 mb-4 border-amber-200 bg-amber-50 text-amber-800 text-sm">
          ამ ეკრანზე გადაწყვეტილებას იღებს დირექტორი ან ადმინისტრატორი. შენ შეგიძლია ნახო აცდენები, მაგრამ დამტკიცება/უარყოფა შეზღუდულია.
        </Card>
      )}

      <Card>
        {rows.length === 0 ? <Empty text={t('no_data')} /> : (
          <Table>
            <thead>
              <tr>
                <Th>{t('period')}</Th>
                <Th>{t('specialist')}</Th>
                <Th>{t('child')}</Th>
                <Th>{t('kind')}</Th>
                <Th>{t('plan_v')}</Th>
                <Th>{t('report_v')}</Th>
                <Th>{t('tariff')}</Th>
                <Th>{t('report_price')}</Th>
                <Th>{t('state')}</Th>
                <Th>{t('comment')}</Th>
                <Th>{t('actions')}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(d => {
                const emp = employees.find(e => e.personalNumber === d.employeePn);
                const child = children.find(c => c.personalNumber === d.childPn);
                return (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <Td className="font-mono text-xs">{d.year}-{String(d.month).padStart(2, '0')}</Td>
                    <Td>{emp?.fullName ?? d.employeePn}</Td>
                    <Td>{child?.fullName ?? d.childPn}</Td>
                    <Td>{t(KIND_LABEL[d.kind])}</Td>
                    <Td>{d.planVisits}</Td>
                    <Td className={d.reportVisits !== d.planVisits ? 'font-medium text-amber-700' : ''}>{d.reportVisits}</Td>
                    <Td>{d.tariffPrice.toFixed(2)}</Td>
                    <Td className={d.reportPrice !== d.tariffPrice ? 'font-medium text-amber-700' : ''}>{d.reportPrice.toFixed(2)}</Td>
                    <Td>{stateBadge(d.state)}</Td>
                    <Td className="max-w-xs truncate text-slate-600">{d.resolutionNote || '—'}</Td>
                    <Td>
                      {d.state === 'pending' && (
                        <div className="flex items-center gap-1">
                          <button
                            title="დამტკიცება"
                            disabled={!canDecide}
                            onClick={() => { setDecision({ dev: d, action: 'approved' }); setNote(''); }}
                            className="p-1.5 rounded text-green-600 hover:bg-green-50 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <CheckCircle2 size={16} />
                          </button>
                          <button
                            title="უარყოფა / ჩასწორებაზე დაბრუნება"
                            disabled={!canDecide}
                            onClick={() => { setDecision({ dev: d, action: 'rejected' }); setNote(''); }}
                            className="p-1.5 rounded text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <XCircle size={16} />
                          </button>
                        </div>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      {decision && (
        <Modal title={decision.action === 'approved' ? 'აცდენის დამტკიცება' : 'ჩასწორებაზე დაბრუნება'} onClose={() => setDecision(null)}>
          <div className="space-y-3">
            <div className="text-sm text-slate-700">
              {decision.action === 'approved'
                ? 'დამტკიცებული აცდენა აღარ დაბლოკავს თვის დახურვას.'
                : 'უარყოფილი აცდენა გადავა ჩასწორებების რიგში სპეციალისტისთვის.'}
            </div>
            <Field label={t('comment')}>
              <Input value={note} onChange={e => setNote(e.target.value)} placeholder={t('reason_placeholder')} />
            </Field>
            <div className="flex gap-2 pt-2 justify-end">
              <Button variant="secondary" onClick={() => setDecision(null)}>{t('close')}</Button>
              <Button variant={decision.action === 'approved' ? 'primary' : 'danger'} onClick={confirmDecision}>
                {decision.action === 'approved' ? t('confirm_approve') : t('confirm_reject')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export const MonthlyGeneralReport = () => <Placeholder title="საერთო თვის რეპორტი" />;
export const PensionReport = () => <Placeholder title="საპენსიო რეპორტი" />;
export const IncomeTaxReport = () => <Placeholder title="საშემოსავლო რეპორტი" />;
export const NetPayoutReport = () => <Placeholder title="ხელზე ასაღები რეპორტი" />;
export const MonthCloseHistory = () => <Placeholder title="თვის დახურვის ისტორია" />;
export const FilesHistory = () => <Placeholder title="ატვირთული ფაილების ისტორია" />;
export const Packages = () => <Placeholder title="კერძო/საგარანტიო პაკეტები" />;
export const ChildrenBalances = () => <Placeholder title="ბავშვების ბალანსი" />;
export const MyPayroll = () => <Placeholder title="ჩემი ხელფასი" />;
