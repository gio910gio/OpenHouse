import { useEffect, useState } from 'react';
import { AlertTriangle, Baby, CalendarDays, CheckCircle2, ClipboardList, KeyRound, Plus, Users, Wallet } from 'lucide-react';
import { useStore } from '../store';
import type { NavKey } from '../ui/Layout';
import { usePlan } from '../lib/usePlan';
import { ACTION_LABEL, ENTITY_LABEL, errorText, formatDateTime } from '../lib/common';
import * as api from '../lib/api';

type Icon = typeof Users;

function StatCard({ title, value, icon: Icon, onClick }: { title: string; value: string | number; icon: Icon; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="min-h-[120px] rounded-[16px] border border-slate-200 bg-white p-6 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus:ring-4 focus:ring-blue-100">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-900">{title}</p>
          <p className="mt-2 text-[32px] font-semibold leading-none tracking-tight text-slate-950">{value}</p>
        </div>
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-500">
          <Icon size={30} strokeWidth={1.9} />
        </div>
      </div>
    </button>
  );
}

function ActionButton({ icon: Icon, label, primary, onClick }: { icon: Icon; label: string; primary?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className={`flex min-h-12 w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-[13px] font-semibold leading-tight text-white shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md ${
        primary ? 'bg-blue-500 hover:bg-blue-600' : 'bg-slate-600 hover:bg-slate-700'}`}>
      <Icon size={20} className="shrink-0" />
      <span className="min-w-0">{label}</span>
    </button>
  );
}

/** ბოლო ჩანაწერები აუდიტიდან. აუდიტს კითხულობს მხოლოდ დირექტორი და ადმინი. */
function RecentActivity({ onOpen }: { onOpen: () => void }) {
  const employees = useStore(s => s.employees);
  const [rows, setRows] = useState<api.AuditRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    api.getAuditLogs(5).then(list => { if (alive) setRows(list); }).catch(e => { if (alive) setError(errorText(e)); });
    return () => { alive = false; };
  }, []);
  const who = (pn: string) => employees.find(e => e.personalNumber === pn)?.fullName || pn || 'სისტემა';

  return (
    <div className="rounded-[16px] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold tracking-tight text-slate-950">ბოლო აქტივობები</h2>
        <button type="button" onClick={onOpen} className="text-sm font-semibold text-blue-500 hover:text-blue-600">ყველას ნახვა</button>
      </div>
      {error ? <p className="text-sm text-red-700">{error}</p>
        : rows === null ? <p className="text-sm text-slate-500">იტვირთება...</p>
        : rows.length === 0 ? <p className="text-sm text-slate-500">ჩანაწერი ჯერ არ არის</p>
        : (
          <ul className="divide-y divide-slate-200">
            {rows.map(r => (
              <li key={r.id} className="py-3 first:pt-0 last:pb-0">
                <p className="text-sm font-semibold text-slate-900">{ENTITY_LABEL[r.entity] ?? r.entity}: {ACTION_LABEL[r.action] ?? r.action}</p>
                <p className="text-xs text-slate-500">{who(r.actorPn)} · {formatDateTime(r.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}

export function Dashboard({ onNavigate }: { onNavigate: (key: NavKey) => void }) {
  const { employees, children, reports, currentUserPn, previewRole: role } = useStore();
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const plan = usePlan(year, month);
  const planCount = plan.status === 'ready' ? new Set(plan.lines.map(l => l.childPn)).size : '—';
  const monthReports = reports.filter(r => r.year === year && r.month === month);
  const submitted = monthReports.filter(r => r.state !== 'draft').length;
  const go = (key: NavKey) => () => onNavigate(key);

  const stats: [string, string | number, Icon, NavKey][] = [];
  const actions: [Icon, string, NavKey][] = [];

  if (role === 'specialist') {
    const mine = monthReports.find(r => r.employeePn === currentUserPn);
    const stateLabel = { draft: 'მონახაზი', submitted: 'გაგზავნილი', in_correction: 'ჩასწორებაში', finalized: 'დასრულებული' };
    stats.push(
      ['ამ თვის რეპორტი', mine ? stateLabel[mine.state] : 'არ არის', ClipboardList, 'reports'],
      ['ამ თვის ვიზიტები', mine?.items.reduce((sum, i) => sum + i.visits, 0) ?? 0, CheckCircle2, 'reports'],
    );
    actions.push([Plus, 'ჩემი რეპორტის შევსება', 'reports'], [Wallet, 'ჩემი ხელფასი', 'my_payroll']);
  } else if (role === 'administrator') {
    stats.push(
      ['ბავშვები', children.length, Baby, 'children'],
      ['აქტიური ბავშვები', children.filter(c => c.computedStatus === 'active').length, CheckCircle2, 'children'],
    );
    actions.push([Baby, 'ბავშვების სია', 'children'], [ClipboardList, 'ცნობარები', 'reference']);
  } else {
    stats.push(
      ['თანამშრომლები', employees.length, Users, 'employees'],
      ['ბავშვები', children.length, Baby, 'children'],
      ['ამ თვეს წარდგენილი ბავშვები', planCount, CalendarDays, 'plans'],
      ['ამ თვის ჩაბარებული რეპორტები', submitted, ClipboardList, 'reports'],
    );
    actions.push(
      [Plus, 'ბავშვის დამატება', 'children'], [CalendarDays, 'წარდგენილი', 'plans'],
      [ClipboardList, 'რეპორტები', 'reports'], [AlertTriangle, 'აცდენები', 'discrepancies'],
    );
  }
  actions.push([KeyRound, 'პაროლის შეცვლა', 'settings']);

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
        {stats.map(([title, value, icon, key]) => <StatCard key={title} title={title} value={value} icon={icon} onClick={go(key)} />)}
      </section>
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {(role === 'director' || role === 'admin') && <RecentActivity onOpen={go('audit')} />}
        <div className="rounded-[16px] border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="mb-5 text-xl font-bold tracking-tight text-slate-950">სწრაფი მოქმედებები</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {actions.map(([icon, label, key], i) => <ActionButton key={label} primary={i === 0} icon={icon} label={label} onClick={go(key)} />)}
          </div>
        </div>
      </section>
    </div>
  );
}
