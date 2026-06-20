import { ReactNode, useState } from 'react';
import {
  Baby,
  Banknote,
  Bell,
  BookOpen,
  Calculator,
  CalendarDays,
  ChevronDown,
  Coins,
  FileBarChart,
  FileSpreadsheet,
  FileStack,
  GitCompare,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  PiggyBank,
  Receipt,
  ScrollText,
  Search,
  Settings,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useStore } from '../store';
import { Lang, useLang, useT } from '../i18n';
import type { Role } from '../types';

export type NavKey =
  | 'dashboard' | 'employees' | 'children' | 'users' | 'reference' | 'tariffs'
  | 'plans' | 'reports' | 'previous' | 'comparison' | 'discrepancies' | 'corrections'
  | 'closing' | 'monthly_general' | 'payroll' | 'my_payroll' | 'pension' | 'income_tax' | 'net_payout'
  | 'packages' | 'balances'
  | 'close_history' | 'audit' | 'files_history'
  | 'settings';

type Item = { key: NavKey; label: string; icon: typeof LayoutDashboard; roles: Role[] };
type Group = { key: string; title: string; items: Item[] };

const allRoles: Role[] = ['specialist', 'manager', 'director', 'administrator', 'admin'];
const navGroupsStorageKey = 'open-house-nav-groups';

const GROUPS: Group[] = [
  {
    key: 'main',
    title: 'მთავარი',
    items: [
      { key: 'dashboard', label: 'მთავარი', icon: LayoutDashboard, roles: allRoles },
    ],
  },
  {
    key: 'people',
    title: 'ადამიანები',
    items: [
      { key: 'employees', label: 'თანამშრომლები', icon: Users, roles: ['manager', 'director', 'admin'] },
      { key: 'children', label: 'ბავშვები', icon: Baby, roles: ['manager', 'director', 'administrator', 'admin'] },
      { key: 'users', label: 'მომხმარებლები', icon: UserCog, roles: ['manager', 'director', 'admin'] },
    ],
  },
  {
    key: 'reference',
    title: 'ცნობარები',
    items: [
      { key: 'reference', label: 'ცნობარები', icon: BookOpen, roles: ['manager', 'director', 'administrator', 'admin'] },
      { key: 'tariffs', label: 'ტარიფები', icon: Calculator, roles: ['manager', 'director', 'admin'] },
    ],
  },
  {
    key: 'workflow',
    title: 'სამუშაო პროცესი',
    items: [
      { key: 'plans', label: 'გეგმები', icon: CalendarDays, roles: ['manager', 'director', 'admin'] },
      { key: 'reports', label: 'ანგარიშები', icon: FileSpreadsheet, roles: ['specialist', 'manager', 'director', 'admin'] },
      { key: 'comparison', label: 'შედარება', icon: GitCompare, roles: ['manager', 'director', 'administrator', 'admin'] },
      { key: 'discrepancies', label: 'აცდენები', icon: FileBarChart, roles: ['manager', 'director', 'admin'] },
      { key: 'corrections', label: 'ჩასწორებები', icon: Receipt, roles: ['specialist', 'manager', 'director', 'admin'] },
      { key: 'closing', label: 'თვის დახურვა', icon: Lock, roles: ['director', 'admin'] },
    ],
  },
  {
    key: 'finance',
    title: 'ფინანსები',
    items: [
      { key: 'packages', label: 'პაკეტები', icon: Package, roles: ['manager', 'director', 'administrator', 'admin'] },
      { key: 'balances', label: 'ბალანსები', icon: Coins, roles: ['manager', 'director', 'administrator', 'admin'] },
      { key: 'monthly_general', label: 'თვის რეპორტი', icon: FileBarChart, roles: ['manager', 'director', 'administrator', 'admin'] },
      { key: 'payroll', label: 'ხელფასები', icon: Wallet, roles: ['director', 'admin'] },
      { key: 'my_payroll', label: 'ჩემი ხელფასი', icon: PiggyBank, roles: ['specialist'] },
      { key: 'pension', label: 'საპენსიო', icon: Wallet, roles: ['director', 'admin'] },
      { key: 'income_tax', label: 'საშემოსავლო', icon: Receipt, roles: ['director', 'admin'] },
      { key: 'net_payout', label: 'ჩასარიცხი თანხა', icon: Banknote, roles: ['director', 'admin'] },
    ],
  },
  {
    key: 'history',
    title: 'ისტორია',
    items: [
      { key: 'close_history', label: 'დახურვის ისტორია', icon: History, roles: ['director', 'admin'] },
      { key: 'audit', label: 'აუდიტი', icon: ScrollText, roles: ['director', 'admin'] },
      { key: 'files_history', label: 'ფაილების ისტორია', icon: FileStack, roles: ['manager', 'director', 'admin'] },
    ],
  },
  {
    key: 'settings',
    title: 'პარამეტრები',
    items: [
      { key: 'settings', label: 'პარამეტრები', icon: Settings, roles: allRoles },
    ],
  },
];

export function visibleKeysForRole(role: Role): NavKey[] {
  return GROUPS.flatMap(group => group.items.filter(item => item.roles.includes(role)).map(item => item.key));
}

const roleLabels: Record<Role, string> = {
  specialist: 'სპეციალისტი',
  manager: 'მენეჯერი',
  director: 'დირექტორი',
  administrator: 'ადმინისტრატორი',
  admin: 'ადმინი',
};

const georgianWeekdays = ['კვირა', 'ორშაბათი', 'სამშაბათი', 'ოთხშაბათი', 'ხუთშაბათი', 'პარასკევი', 'შაბათი'];
const georgianMonths = [
  'იანვარი',
  'თებერვალი',
  'მარტი',
  'აპრილი',
  'მაისი',
  'ივნისი',
  'ივლისი',
  'აგვისტო',
  'სექტემბერი',
  'ოქტომბერი',
  'ნოემბერი',
  'დეკემბერი',
];

function formatGeorgianDate(date: Date) {
  return `${georgianWeekdays[date.getDay()]}, ${date.getFullYear()} წლის ${date.getDate()} ${georgianMonths[date.getMonth()]}`;
}

const defaultOpenGroups = GROUPS.reduce<Record<string, boolean>>((acc, group) => {
  acc[group.key] = true;
  return acc;
}, {});

function getInitialOpenGroups() {
  if (typeof window === 'undefined') return defaultOpenGroups;
  try {
    return { ...defaultOpenGroups, ...JSON.parse(window.localStorage.getItem(navGroupsStorageKey) ?? '{}') };
  } catch {
    return defaultOpenGroups;
  }
}

export function Layout({
  current,
  onNavigate,
  children,
}: {
  current: NavKey;
  onNavigate: (key: NavKey) => void;
  children: ReactNode;
}) {
  const t = useT();
  const { lang, setLang } = useLang();
  const { currentUserPn, employees, logout, notifications, markNotificationRead, setAs, previewRole } = useStore();
  const user = employees.find(employee => employee.personalNumber === currentUserPn) ?? employees[0];
  const effectiveRole: Role = previewRole;
  const visibleGroups = GROUPS
    .map(group => ({ ...group, items: group.items.filter(item => item.roles.includes(effectiveRole)) }))
    .filter(group => group.items.length > 0);
  const unread = user
    ? notifications.filter(notification => notification.recipientPn === user.personalNumber && !notification.read).length
    : 0;

  const [open, setOpen] = useState(false);
  const [showNotif, setShowNotif] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(getInitialOpenGroups);

  const navigate = (key: NavKey) => {
    onNavigate(key);
    setOpen(false);
  };

  const toggleGroup = (key: string) => {
    setOpenGroups(prev => {
      const next = { ...prev, [key]: !prev[key] };
      window.localStorage.setItem(navGroupsStorageKey, JSON.stringify(next));
      return next;
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 lg:flex">
      {open && (
        <button
          type="button"
          aria-label="მენიუს დახურვა"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden"
        />
      )}

      <aside className={`fixed inset-y-0 left-0 z-40 flex w-[280px] flex-col overflow-hidden bg-[#104C4B] text-white shadow-2xl transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
        open ? 'translate-x-0' : '-translate-x-full'
      }`}>
        <div className="flex h-20 items-center justify-between px-6">
          <button type="button" onClick={() => navigate('dashboard')} className="flex min-w-0 items-center gap-3 text-left">
            <img src="/logo.png" alt="Open House" className="h-11 w-11 rounded-lg object-contain" />
            <span className="min-w-0">
              <span className="block truncate text-xl font-extrabold leading-none tracking-tight">OPEN HOUSE</span>
              <span className="mt-1 block truncate text-xs font-semibold text-slate-300">დღის სახლი</span>
            </span>
          </button>
          <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-slate-300 hover:bg-white/10 lg:hidden">
            <X size={20} />
          </button>
        </div>

        <nav className="sidebar-hide-scroll flex-1 space-y-5 overflow-y-auto px-5 pb-6 pt-4">
          {visibleGroups.map(group => (
            <div key={group.key}>
              {group.key === 'main' ? (
                <div className="space-y-1.5">
                  {group.items.map(item => {
                    const Icon = item.icon;
                    const active = current === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => navigate(item.key)}
                        className={`flex h-12 w-full items-center gap-3 rounded-xl px-4 text-[15px] font-semibold transition-all duration-200 ${
                          active
                            ? 'bg-blue-500 text-white shadow-lg shadow-blue-500/25'
                            : 'text-slate-300 hover:bg-white/10 hover:text-slate-50'
                        }`}
                      >
                        <Icon size={20} strokeWidth={1.9} />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.key)}
                    className="mb-2 flex w-full items-center justify-between gap-2 rounded-lg px-4 py-1.5 text-left text-xs font-bold uppercase tracking-[0.08em] text-white transition-colors hover:bg-white/5"
                  >
                    <span className="truncate">{group.title}</span>
                    <ChevronDown size={14} className={`shrink-0 transition-transform ${openGroups[group.key] ? 'rotate-180' : ''}`} />
                  </button>
                  {openGroups[group.key] && (
                    <div className="space-y-1.5">
                      {group.items.map(item => {
                  const Icon = item.icon;
                  const active = current === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => navigate(item.key)}
                        className={`flex h-12 w-full items-center gap-3 rounded-xl px-4 text-[15px] font-semibold transition-all duration-200 ${
                        active
                          ? 'bg-blue-500 text-white shadow-lg shadow-blue-500/25'
                            : 'text-slate-400 hover:bg-white/10 hover:text-slate-200'
                      }`}
                    >
                      <Icon size={20} strokeWidth={1.9} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          ))}
        </nav>

        <div className="px-6 py-6">
          <button
            type="button"
            onClick={logout}
            className="flex h-12 w-full items-center gap-3 rounded-xl px-4 text-sm font-semibold text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <LogOut size={20} />
            გასვლა
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-20 items-center gap-4 border-b border-slate-200/80 bg-slate-50/95 px-4 backdrop-blur lg:px-8">
          <button type="button" onClick={() => setOpen(true)} className="rounded-xl border border-slate-200 bg-white p-2 text-slate-700 shadow-sm lg:hidden">
            <Menu size={22} />
          </button>

          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-bold tracking-[-0.02em] text-slate-950">
              გამარჯობა, {user?.firstName || user?.fullName || 'ადმინისტრატორო'}
            </h1>
            <p className="mt-1 truncate text-sm font-medium text-slate-700">{formatGeorgianDate(new Date())}</p>
          </div>

          <label className="relative hidden w-[320px] max-w-[32vw] lg:block">
            <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
            <input
              type="search"
              placeholder="ძებნა..."
              className="h-10 w-full rounded-full border border-slate-200 bg-white pl-12 pr-4 text-sm font-medium text-slate-700 shadow-sm outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
            />
          </label>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowNotif(value => !value)}
              className="relative flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-900 shadow-sm transition hover:border-blue-200 hover:text-blue-500"
            >
              <Bell size={20} />
              {unread > 0 && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-white bg-red-500" />}
            </button>
            {showNotif && (
              <div className="absolute right-0 mt-3 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                <div className="border-b border-slate-100 p-4 text-sm font-bold text-slate-950">შეტყობინებები</div>
                <div className="max-h-96 overflow-auto">
                  {notifications.filter(notification => notification.recipientPn === user?.personalNumber).length === 0 && (
                    <div className="p-4 text-sm text-slate-500">მონაცემები არ მოიძებნა</div>
                  )}
                  {notifications.filter(notification => notification.recipientPn === user?.personalNumber).map(notification => (
                    <button
                      key={notification.id}
                      type="button"
                      onClick={() => markNotificationRead(notification.id)}
                      className={`block w-full border-b border-slate-100 p-4 text-left transition hover:bg-slate-50 ${!notification.read ? 'bg-blue-50/70' : ''}`}
                    >
                      <span className="block text-sm font-semibold text-slate-950">{notification.title}</span>
                      <span className="mt-1 block text-xs leading-5 text-slate-500">{notification.body}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowProfile(value => !value)}
              className="flex items-center gap-3 rounded-full p-1 transition hover:bg-slate-100"
            >
              <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-slate-700 text-sm font-bold text-white">
                {(user?.fullName ?? 'O').charAt(0)}
                <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" />
              </span>
              <ChevronDown size={18} className="hidden text-slate-700 sm:block" />
            </button>
            {showProfile && (
              <div className="absolute right-0 mt-3 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                <div className="border-b border-slate-100 p-4">
                  <p className="text-sm font-bold text-slate-950">{user?.fullName}</p>
                  <p className="mt-1 text-xs font-medium text-slate-500">{user ? roleLabels[user.role] : ''}</p>
                </div>
                <div className="space-y-3 p-4">
                  <select
                    value={currentUserPn ?? ''}
                    onChange={(event) => setAs(event.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                  >
                    {employees.map(employee => (
                      <option key={employee.id} value={employee.personalNumber}>{employee.fullName} - {roleLabels[employee.role]}</option>
                    ))}
                  </select>
                  <select
                    value={lang}
                    onChange={(event) => setLang(event.target.value as Lang)}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                  >
                    <option value="ka">ქართული</option>
                    <option value="en">English</option>
                  </select>
                  <button type="button" onClick={logout} className="flex h-10 w-full items-center gap-2 rounded-lg px-3 text-sm font-semibold text-red-600 transition hover:bg-red-50">
                    <LogOut size={16} /> {t('logout') === 'logout' ? 'გასვლა' : t('logout')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
