import {
  AlertTriangle,
  Baby,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  FilePlus2,
  Mail,
  Plus,
  Settings,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';
import { useStore } from '../store';
import type { NavKey } from '../ui/Layout';
import type { Role } from '../types';

type StatCardProps = {
  title: string;
  value: string;
  trend?: string;
  icon: typeof Users;
  onClick?: () => void;
};

type Activity = {
  id: string;
  icon: typeof UserRound;
  title: string;
  body: string;
};

function StatCard({ title, value, trend, icon: Icon, onClick }: StatCardProps) {
  const Component = onClick ? 'button' : 'div';
  return (
    <Component
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`min-h-[140px] rounded-[16px] border border-slate-200 bg-white p-6 text-left shadow-sm transition-all hover:shadow-md ${
        onClick ? 'cursor-pointer hover:-translate-y-0.5 focus:outline-none focus:ring-4 focus:ring-blue-100' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-900">{title}</p>
          <p className="mt-2 text-[32px] font-semibold leading-none tracking-tight text-slate-950">{value}</p>
          {trend && (
            <p className="mt-3 inline-flex items-center rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-500">
              ↗ {trend}
            </p>
          )}
        </div>
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-500">
          <Icon size={30} strokeWidth={1.9} />
        </div>
      </div>
    </Component>
  );
}

function ActionButton({
  icon: Icon,
  label,
  primary,
  onClick,
}: {
  icon: typeof Plus;
  label: string;
  primary?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-12 w-full items-center justify-start gap-3 rounded-lg px-4 py-3 text-left text-[13px] font-semibold leading-tight text-white shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md ${
        primary ? 'bg-blue-500 hover:bg-blue-600' : 'bg-slate-600 hover:bg-slate-700'
      }`}
    >
      <Icon size={20} className="shrink-0" />
      <span className="min-w-0">{label}</span>
    </button>
  );
}

function ActivityPanel({ activities }: { activities: Activity[] }) {
  return (
    <div className="rounded-[16px] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-xl font-bold tracking-tight text-slate-950">ბოლო აქტივობები</h2>
        <button type="button" className="text-sm font-semibold text-blue-500 hover:text-blue-600">
          ნახვა ყველა
        </button>
      </div>
      <div className="divide-y divide-slate-200">
        {activities.map(activity => {
          const Icon = activity.icon;
          return (
            <div key={activity.id} className="flex items-start gap-4 py-3 first:pt-0 last:pb-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-700">
                <Icon size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-6 text-slate-900">{activity.title}</p>
                <p className="text-xs font-medium text-slate-500">{activity.body}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function QuickActions({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-[16px] border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="mb-5 text-xl font-bold tracking-tight text-slate-950">სწრაფი მოქმედებები</h2>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">{children}</div>
    </div>
  );
}

const chartData = [800, 860, 940, 1030, 1130, 1284];
const chartLabels = ['იან', 'თებ', 'მარ', 'აპრ', 'მაი', 'ივნ'];
const chartWidth = 760;
const chartHeight = 210;
const chartPadding = 44;
const maxValue = 1500;
const chartPoints = chartData.map((value, index) => {
  const x = chartPadding + (index * (chartWidth - chartPadding * 2)) / (chartData.length - 1);
  const y = chartPadding + (1 - value / maxValue) * (chartHeight - chartPadding * 2);
  return { x, y, value };
});
const chartLine = chartPoints.map(point => `${point.x},${point.y}`).join(' ');
const chartArea = `${chartPadding},${chartHeight - chartPadding} ${chartLine} ${chartWidth - chartPadding},${chartHeight - chartPadding}`;

function StudentsChart({ title = 'სტატისტიკის რეპორტი', subtitle = 'მოსწავლეთა რაოდენობა' }: { title?: string; subtitle?: string }) {
  return (
    <section className="rounded-[16px] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-950">{title}</h2>
          <p className="text-sm font-medium text-slate-500">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <span className="h-2 w-2 rounded-full bg-blue-500" />
          მოსწავლეები
        </div>
      </div>
      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} className="min-w-[640px]">
          <defs>
            <linearGradient id="studentsGradient" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#3B82F6" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 500, 1000, 1500].map(value => {
            const y = chartPadding + (1 - value / maxValue) * (chartHeight - chartPadding * 2);
            return (
              <g key={value}>
                <line x1={chartPadding} x2={chartWidth - chartPadding} y1={y} y2={y} stroke="#E2E8F0" />
                <text x={8} y={y + 5} className="fill-slate-700 text-xs font-medium">{value}</text>
              </g>
            );
          })}
          <polygon points={chartArea} fill="url(#studentsGradient)" />
          <polyline points={chartLine} fill="none" stroke="#3B82F6" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          {chartPoints.map((point, index) => (
            <g key={chartLabels[index]}>
              <circle cx={point.x} cy={point.y} r="4" fill="#3B82F6" />
              <text x={point.x} y={point.y - 12} textAnchor="middle" className="fill-slate-900 text-xs font-semibold">{point.value}</text>
              <text x={point.x} y={chartHeight - 12} textAnchor="middle" className="fill-slate-900 text-xs font-semibold">{chartLabels[index]}</text>
            </g>
          ))}
        </svg>
      </div>
    </section>
  );
}

export function Dashboard({ onNavigate }: { onNavigate?: (key: NavKey) => void }) {
  const {
    employees,
    children,
    deviations,
    reports,
    plans,
    payroll,
    notifications,
    currentUserPn,
    previewRole,
  } = useStore();
  const user = employees.find(employee => employee.personalNumber === currentUserPn) ?? employees[0];
  const role = (previewRole ?? user?.role ?? 'specialist') as Role;
  const recentNotifications = notifications
    .filter(notification => !user || notification.recipientPn === user.personalNumber)
    .slice(0, 4);
  const activities = recentNotifications.length > 0
    ? recentNotifications.map(notification => ({
      id: notification.id,
      icon: notification.read ? CheckCircle2 : Mail,
      title: notification.title,
      body: notification.body,
    }))
    : [
      { id: 'a1', icon: UserRound, title: 'ახალი მოსწავლე ნინო გელაშვილი დაემატა 3A კლასში.', body: '2 წუთის წინ' },
      { id: 'a2', icon: Mail, title: 'გიორგი მაისურაძემ გაგზავნა შეტყობინება მშობლებთან.', body: '15 წუთის წინ' },
      { id: 'a3', icon: ClipboardList, title: 'შემოსავლის ანგარიში განახლდა მაისის თვისთვის.', body: '45 წუთის წინ' },
      { id: 'a4', icon: CalendarDays, title: 'სისტემური განახლება დასრულდა წარმატებით.', body: '1 საათის წინ' },
    ];

  const pendingDeviations = deviations.filter(deviation => deviation.state === 'pending').length;
  const newReports = reports.filter(report => report.state !== 'finalized').length;

  if (role === 'specialist' && user) {
    const myReports = reports.filter(report => report.employeePn === user.personalNumber);
    const myPlans = plans.filter(plan => plan.employeePn === user.personalNumber);
    const myRejected = deviations.filter(deviation => deviation.employeePn === user.personalNumber && deviation.state === 'rejected');
    const myPayroll = payroll.filter(entry => entry.employeePn === user.personalNumber);
    const plannedVisits = myPlans.reduce((sum, plan) => sum + plan.items.reduce((inner, item) => inner + item.visits, 0), 0);
    const reportedVisits = myReports.reduce((sum, report) => sum + report.items.reduce((inner, item) => inner + item.visits, 0), 0);

    return (
      <div className="space-y-6">
        <section className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
          <StatCard title="ჩემი რეპორტები" value={String(myReports.length)} icon={ClipboardList} onClick={() => onNavigate?.('reports')} />
          <StatCard title="გეგმური ვიზიტები" value={String(plannedVisits)} icon={CalendarDays} onClick={() => onNavigate?.('plans')} />
          <StatCard title="შესრულებული ვიზიტები" value={String(reportedVisits)} trend="მიმდინარე პერიოდი" icon={CheckCircle2} onClick={() => onNavigate?.('reports')} />
          <StatCard title="ჩასწორებები" value={String(myRejected.length)} icon={AlertTriangle} onClick={() => onNavigate?.('corrections')} />
        </section>

        <section className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_1fr]">
          <ActivityPanel activities={activities} />
          <QuickActions>
            <ActionButton primary icon={Plus} label="ჩემი რეპორტის შევსება" onClick={() => onNavigate?.('reports')} />
            <ActionButton icon={AlertTriangle} label="ჩასწორებების ნახვა" onClick={() => onNavigate?.('corrections')} />
            <ActionButton icon={Wallet} label="ჩემი ხელფასი" onClick={() => onNavigate?.('my_payroll')} />
            <ActionButton icon={Settings} label="პროფილის პარამეტრები" onClick={() => onNavigate?.('settings')} />
          </QuickActions>
        </section>

        <section className="rounded-[16px] border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-xl font-bold tracking-tight text-slate-950">ჩემი სამუშაო შეჯამება</h2>
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="text-xs font-semibold text-slate-500">ბოლო რეპორტი</p>
              <p className="mt-2 text-sm font-bold text-slate-900">{myReports[0]?.state ?? 'არ არის'}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="text-xs font-semibold text-slate-500">ხელფასის ჩანაწერები</p>
              <p className="mt-2 text-sm font-bold text-slate-900">{myPayroll.length}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="text-xs font-semibold text-slate-500">შეტყობინებები</p>
              <p className="mt-2 text-sm font-bold text-slate-900">{recentNotifications.length}</p>
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (role === 'manager' && user) {
    const team = employees.filter(employee => employee.managerPn === user.personalNumber || employee.role === 'specialist');
    const teamPns = new Set(team.map(employee => employee.personalNumber));
    const teamPlans = plans.filter(plan => teamPns.has(plan.employeePn));
    const teamReports = reports.filter(report => teamPns.has(report.employeePn));
    const teamDeviations = deviations.filter(deviation => teamPns.has(deviation.employeePn));
    const submittedReports = teamReports.filter(report => report.state === 'submitted').length;

    return (
      <div className="space-y-6">
        <section className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
          <StatCard title="ჩემი სპეციალისტები" value={String(team.length)} icon={Users} onClick={() => onNavigate?.('employees')} />
          <StatCard title="გეგმები" value={String(teamPlans.length)} icon={CalendarDays} onClick={() => onNavigate?.('plans')} />
          <StatCard title="ჩაბარებული რეპორტები" value={String(submittedReports)} icon={ClipboardList} onClick={() => onNavigate?.('reports')} />
          <StatCard title="გადასამოწმებელი აცდენები" value={String(teamDeviations.filter(d => d.state === 'pending').length)} icon={AlertTriangle} onClick={() => onNavigate?.('comparison')} />
        </section>

        <section className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_1fr]">
          <ActivityPanel activities={activities} />
          <QuickActions>
            <ActionButton primary icon={Plus} label="გეგმის შექმნა" onClick={() => onNavigate?.('plans')} />
            <ActionButton icon={ClipboardList} label="რეპორტების ნახვა" onClick={() => onNavigate?.('reports')} />
            <ActionButton icon={AlertTriangle} label="შედარება / აცდენები" onClick={() => onNavigate?.('comparison')} />
            <ActionButton icon={FilePlus2} label="თვის რეპორტი" onClick={() => onNavigate?.('monthly_general')} />
          </QuickActions>
        </section>

        <StudentsChart title="გუნდის სტატისტიკა" subtitle="მოსწავლეთა დინამიკა სამუშაო პერიოდში" />
      </div>
    );
  }

  if (role === 'administrator') {
    const activeChildren = children.filter(child => child.active).length;
    const passiveChildren = children.length - activeChildren;
    const activeReferences = children.filter(child => child.computedStatus === 'active').length;

    return (
      <div className="space-y-6">
        <section className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
          <StatCard title="ბავშვები" value={String(children.length)} trend="სრული ბაზა" icon={Baby} onClick={() => onNavigate?.('children')} />
          <StatCard title="აქტიური ბავშვები" value={String(activeChildren)} icon={CheckCircle2} onClick={() => onNavigate?.('children')} />
          <StatCard title="პასიური ჩანაწერები" value={String(passiveChildren)} icon={AlertTriangle} onClick={() => onNavigate?.('balances')} />
          <StatCard title="აქტიური სტატუსები" value={String(activeReferences)} icon={ClipboardList} onClick={() => onNavigate?.('reference')} />
        </section>

        <section className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_1fr]">
          <ActivityPanel activities={activities} />
          <QuickActions>
            <ActionButton primary icon={Plus} label="ბავშვის დამატება" onClick={() => onNavigate?.('children')} />
            <ActionButton icon={ClipboardList} label="ცნობარების მართვა" onClick={() => onNavigate?.('reference')} />
            <ActionButton icon={Baby} label="ბავშვების ბალანსი" onClick={() => onNavigate?.('balances')} />
            <ActionButton icon={FilePlus2} label="თვის საერთო რეპორტი" onClick={() => onNavigate?.('monthly_general')} />
          </QuickActions>
        </section>

        <StudentsChart title="ადმინისტრაციული სტატისტიკა" subtitle="ბავშვების რაოდენობის ცვლილება" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
        <StatCard title="თანამშრომლები" value={String(employees.length || 152)} trend="5% ზრდა" icon={Users} onClick={() => onNavigate?.('employees')} />
        <StatCard title="ბავშვები" value={String(children.length || 1284)} trend="12% ზრდა" icon={Baby} onClick={() => onNavigate?.('children')} />
        <StatCard title="შეტყობინებები" value={`${pendingDeviations || 45} ახალი`} icon={Mail} />
        <StatCard title="ახალი რეგისტრაციები" value={String(newReports || plans.length || 68)} trend="15% ზრდა" icon={FilePlus2} />
      </section>

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_1fr]">
        <ActivityPanel activities={activities} />
        <QuickActions>
          <ActionButton primary icon={Plus} label="ბავშვის დამატება" onClick={() => onNavigate?.('children')} />
          <ActionButton icon={ClipboardList} label="ანგარიშის გენერირება" onClick={() => onNavigate?.('monthly_general')} />
          <ActionButton icon={Plus} label="ახალი კლასის შექმნა" onClick={() => onNavigate?.('reference')} />
          <ActionButton icon={CalendarDays} label="შეხვედრის დაგეგმვა" onClick={() => onNavigate?.('plans')} />
          <ActionButton icon={Settings} label="სისტემური პარამეტრები" onClick={() => onNavigate?.('settings')} />
        </QuickActions>
      </section>

      <StudentsChart />

      {pendingDeviations > 0 && (
        <div className="flex items-center gap-3 rounded-[16px] border border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-800">
          <AlertTriangle size={18} />
          {pendingDeviations} ჩანაწერი ელოდება გადამოწმებას.
        </div>
      )}
    </div>
  );
}
