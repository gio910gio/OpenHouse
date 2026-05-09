import { useStore } from '../store';
import { useT } from '../i18n';
import { Card, PageHeader, Badge } from '../ui/primitives';
import { Users, Baby, AlertTriangle, Wallet, CheckCircle2, Clock } from 'lucide-react';

export function Dashboard() {
  const t = useT();
  const { employees, children, deviations, plans, reports, currentUserPn, notifications } = useStore();
  const user = employees.find(e => e.personalNumber === currentUserPn)!;
  const myNotif = notifications.filter(n => n.recipientPn === user.personalNumber).slice(0, 5);
  const pending = deviations.filter(d => d.state === 'pending').length;

  const stats = [
    { icon: Users, label: t('employees'), value: employees.length, tone: 'teal' as const },
    { icon: Baby, label: t('children'), value: children.length, tone: 'blue' as const },
    { icon: AlertTriangle, label: t('comparison'), value: pending, tone: 'amber' as const },
    { icon: Wallet, label: t('plans'), value: plans.length, tone: 'green' as const },
  ];

  return (
    <div>
      <PageHeader title={`${t('welcome')}, ${user.fullName}`} subtitle={t('dashboard')} />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {stats.map((s, i) => (
          <Card key={i} className="p-5">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-sm text-slate-500">{s.label}</div>
                <div className="text-3xl font-semibold text-slate-900 mt-2">{s.value}</div>
              </div>
              <div className={`w-10 h-10 rounded-lg flex items-center justify-center bg-${s.tone}-50 text-${s.tone}-700`}>
                <s.icon size={20} />
              </div>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-5">
          <div className="font-medium text-slate-900 mb-4">{t('notifications')}</div>
          {myNotif.length === 0 && <div className="text-sm text-slate-400">{t('no_data')}</div>}
          <div className="space-y-3">
            {myNotif.map(n => (
              <div key={n.id} className="flex items-start gap-3 pb-3 border-b border-slate-100 last:border-0">
                <div className="w-8 h-8 rounded-full bg-teal-100 text-teal-700 flex items-center justify-center flex-shrink-0">
                  {n.read ? <CheckCircle2 size={16} /> : <Clock size={16} />}
                </div>
                <div className="flex-1">
                  <div className="text-sm font-medium text-slate-900">{n.title}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{n.body}</div>
                </div>
                {!n.read && <Badge tone="teal">{t('new_badge')}</Badge>}
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5">
          <div className="font-medium text-slate-900 mb-4">{t('reports')}</div>
          {reports.length === 0 && <div className="text-sm text-slate-400">{t('no_data')}</div>}
          <div className="space-y-2">
            {reports.slice(0, 5).map(r => {
              const emp = employees.find(e => e.personalNumber === r.employeePn);
              return (
                <div key={r.id} className="flex items-center justify-between text-sm py-2 border-b border-slate-100 last:border-0">
                  <div>
                    <div className="font-medium">{emp?.fullName}</div>
                    <div className="text-xs text-slate-500">{r.year}-{String(r.month).padStart(2, '0')} · {r.items.length} {t('items')}</div>
                  </div>
                  <Badge tone={r.state === 'finalized' ? 'green' : r.state === 'in_correction' ? 'amber' : 'blue'}>{t(r.state)}</Badge>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
