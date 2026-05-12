import { ReactNode, useState } from 'react';
import {
  LayoutDashboard, Users, Baby, BookOpen, Calculator, CalendarDays, FileSpreadsheet,
  GitCompare, AlertTriangle, Lock, FileBarChart, Wallet, ScrollText, Settings, Bell,
  LogOut, Menu, ChevronDown, Copy, UserCog, Receipt, Banknote, History, FileStack,
  Package, Coins, PiggyBank,
} from 'lucide-react';
import { useStore } from '../store';
import { useLang, useT, Lang } from '../i18n';
import type { Role } from '../types';

export type NavKey =
  | 'dashboard' | 'employees' | 'children' | 'users' | 'reference' | 'tariffs'
  | 'plans' | 'reports' | 'previous' | 'comparison' | 'discrepancies' | 'corrections'
  | 'closing' | 'monthly_general' | 'payroll' | 'my_payroll' | 'pension' | 'income_tax' | 'net_payout'
  | 'packages' | 'balances'
  | 'close_history' | 'audit' | 'files_history'
  | 'settings';

type Item = { key: NavKey; label: string; icon: typeof LayoutDashboard; roles: Role[] };
type Group = { title: string; items: Item[] };

const allRoles: Role[] = ['specialist', 'manager', 'director', 'administrator', 'admin'];

const GROUPS: Group[] = [
  { title: 'მთავარი', items: [
    { key: 'dashboard', label: 'დაფა', icon: LayoutDashboard, roles: allRoles },
  ]},
  { title: 'ადამიანები', items: [
    { key: 'employees', label: 'თანამშრომლები', icon: Users, roles: ['manager', 'director', 'admin'] },
    { key: 'children', label: 'ბავშვები', icon: Baby, roles: ['manager', 'director', 'administrator', 'admin'] },
    { key: 'users', label: 'მომხმარებლების მართვა', icon: UserCog, roles: ['manager', 'director', 'admin'] },
  ]},
  { title: 'ცნობარები', items: [
    { key: 'reference', label: 'ცნობარები', icon: BookOpen, roles: ['specialist', 'manager', 'director', 'administrator', 'admin'] },
    { key: 'tariffs', label: 'ტარიფები', icon: Calculator, roles: ['manager', 'director', 'admin'] },
  ]},
  { title: 'სამუშაო პროცესი', items: [
    { key: 'plans', label: 'მენეჯერის გეგმა', icon: CalendarDays, roles: ['manager', 'director', 'admin'] },
    { key: 'reports', label: 'სპეციალისტის რეპორტი', icon: FileSpreadsheet, roles: ['specialist', 'manager', 'director', 'admin'] },
    { key: 'comparison', label: 'შედარება / გადახრები', icon: GitCompare, roles: ['manager', 'director', 'administrator', 'admin'] },
    { key: 'discrepancies', label: 'აცდენების დამტკიცება', icon: AlertTriangle, roles: ['manager', 'director', 'admin'] },
    { key: 'corrections', label: 'ჩასწორებები', icon: AlertTriangle, roles: ['specialist', 'manager', 'director', 'admin'] },
    { key: 'closing', label: 'თვის დახურვა', icon: Lock, roles: ['director', 'admin'] },
  ]},
  { title: 'პაკეტები', items: [
    { key: 'packages', label: 'კერძო/საგარანტიო პაკეტები', icon: Package, roles: ['manager', 'director', 'administrator', 'admin'] },
    { key: 'balances', label: 'ბავშვების ბალანსი', icon: Coins, roles: ['manager', 'director', 'administrator', 'admin'] },
  ]},
  { title: 'რეპორტები', items: [
    { key: 'monthly_general', label: 'საერთო თვის რეპორტი', icon: FileBarChart, roles: ['manager', 'director', 'administrator', 'admin'] },
    { key: 'payroll', label: 'ხელფასის ანგარიში', icon: Wallet, roles: ['director', 'admin'] },
    { key: 'my_payroll', label: 'ჩემი ხელფასი', icon: PiggyBank, roles: ['specialist'] },
    { key: 'pension', label: 'საპენსიო რეპორტი', icon: Wallet, roles: ['director', 'admin'] },
    { key: 'income_tax', label: 'საშემოსავლო რეპორტი', icon: Receipt, roles: ['director', 'admin'] },
    { key: 'net_payout', label: 'ხელზე ასაღები რეპორტი', icon: Banknote, roles: ['director', 'admin'] },
  ]},
  { title: 'ისტორია', items: [
    { key: 'close_history', label: 'თვის დახურვის ისტორია', icon: History, roles: ['director', 'admin'] },
    { key: 'audit', label: 'აუდიტის ლოგი', icon: ScrollText, roles: ['director', 'admin'] },
    { key: 'files_history', label: 'ატვირთული ფაილების ისტორია', icon: FileStack, roles: ['manager', 'director', 'admin'] },
  ]},
  { title: 'პარამეტრები', items: [
    { key: 'settings', label: 'პარამეტრები', icon: Settings, roles: allRoles },
  ]},
];

export function visibleKeysForRole(role: Role): NavKey[] {
  return GROUPS.flatMap(g => g.items.filter(i => i.roles.includes(role)).map(i => i.key));
}

export function Layout({ current, onNavigate, children }: { current: NavKey; onNavigate: (k: NavKey) => void; children: ReactNode }) {
  const t = useT();
  const { lang, setLang } = useLang();
  const { currentUserPn, employees, logout, notifications, markNotificationRead, setAs } = useStore();
  const user = employees.find(e => e.personalNumber === currentUserPn)!;

  const [previewRole, setPreviewRole] = useState<Role>(user.role);
  const effectiveRole: Role = previewRole ?? user.role;

  const [open, setOpen] = useState(false);
  const [showNotif, setShowNotif] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const unread = notifications.filter(n => n.recipientPn === user.personalNumber && !n.read).length;

  const visibleGroups = GROUPS
    .map(g => ({ ...g, items: g.items.filter(i => i.roles.includes(effectiveRole)) }))
    .filter(g => g.items.length > 0);

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <aside className={`${open ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0 fixed lg:static inset-y-0 left-0 z-30 w-64 bg-slate-900 text-slate-100 transition-transform flex flex-col`}>
        <div className="px-5 py-5 border-b border-slate-800">
          <div className="font-semibold text-lg">Open House</div>
          <div className="text-xs text-slate-400 mt-0.5">{t('app_title')}</div>
        </div>
        <nav className="flex-1 overflow-y-auto py-2">
          {visibleGroups.map(g => (
            <div key={g.title} className="mb-2">
              <div className="px-5 pt-3 pb-1 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">{g.title}</div>
              {g.items.map(item => {
                const Icon = item.icon;
                const active = current === item.key;
                return (
                  <button key={item.key} onClick={() => { onNavigate(item.key); setOpen(false); }}
                    className={`w-full flex items-center gap-3 px-5 py-2 text-sm transition-colors ${active ? 'bg-teal-700 text-white' : 'text-slate-300 hover:bg-slate-800'}`}>
                    <Icon size={16} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="px-5 py-3 border-t border-slate-800 text-xs text-slate-400 space-y-2">
          <div>
            <div className="truncate">{user.fullName}</div>
            <div>{t(user.role)}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-500 mb-1">Preview როლი</div>
            <select value={effectiveRole} onChange={e => setPreviewRole(e.target.value as Role)}
              className="w-full text-xs px-2 py-1.5 rounded bg-slate-800 text-slate-200 border border-slate-700">
              <option value="specialist">სპეციალისტი</option>
              <option value="manager">მენეჯერი</option>
              <option value="director">დირექტორი</option>
              <option value="administrator">ადმინისტრატორი</option>
              <option value="admin">ადმინი</option>
            </select>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 flex items-center px-4 lg:px-8 gap-3 sticky top-0 z-20">
          <button className="lg:hidden" onClick={() => setOpen(!open)}><Menu size={22} /></button>
          <div className="flex-1" />

          <select value={currentUserPn ?? ''} onChange={(e) => setAs(e.target.value)}
            className="text-xs px-2 py-1.5 border border-slate-200 rounded bg-slate-50 text-slate-700 hidden md:block">
            {employees.map(e => <option key={e.id} value={e.personalNumber}>{e.fullName} — {t(e.role)}</option>)}
          </select>

          <select value={lang} onChange={(e) => setLang(e.target.value as Lang)}
            className="text-xs px-2 py-1.5 border border-slate-200 rounded bg-white">
            <option value="ka">ქართული</option>
            <option value="en">English</option>
          </select>

          <div className="relative">
            <button onClick={() => setShowNotif(!showNotif)} className="relative p-2 hover:bg-slate-100 rounded-md">
              <Bell size={18} />
              {unread > 0 && <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-red-500 text-white text-[10px] rounded-full flex items-center justify-center">{unread}</span>}
            </button>
            {showNotif && (
              <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-lg shadow-lg max-h-96 overflow-auto">
                <div className="p-3 text-sm font-medium border-b">შეტყობინებები</div>
                {notifications.filter(n => n.recipientPn === user.personalNumber).length === 0 && (
                  <div className="p-4 text-sm text-slate-400">მონაცემები არ მოიძებნა</div>
                )}
                {notifications.filter(n => n.recipientPn === user.personalNumber).map(n => (
                  <button key={n.id} onClick={() => markNotificationRead(n.id)} className={`w-full text-left p-3 border-b hover:bg-slate-50 ${!n.read ? 'bg-teal-50' : ''}`}>
                    <div className="text-sm font-medium">{n.title}</div>
                    <div className="text-xs text-slate-500 mt-0.5">{n.body}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="relative">
            <button onClick={() => setShowProfile(!showProfile)} className="flex items-center gap-2 p-2 hover:bg-slate-100 rounded-md text-sm">
              <div className="w-7 h-7 rounded-full bg-teal-700 text-white flex items-center justify-center text-xs font-medium">
                {user.fullName.charAt(0)}
              </div>
              <ChevronDown size={14} />
            </button>
            {showProfile && (
              <div className="absolute right-0 mt-2 w-56 bg-white border border-slate-200 rounded-lg shadow-lg">
                <div className="p-3 border-b">
                  <div className="text-sm font-medium">{user.fullName}</div>
                  <div className="text-xs text-slate-500">{user.personalNumber}</div>
                </div>
                <button onClick={() => { logout(); }} className="w-full flex items-center gap-2 p-3 text-sm hover:bg-slate-50 text-red-600">
                  <LogOut size={16} /> {t('logout')}
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 overflow-auto">{children}</main>
      </div>
    </div>
  );
}
