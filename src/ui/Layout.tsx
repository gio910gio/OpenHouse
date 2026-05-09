import { ReactNode, useState } from 'react';
import {
  LayoutDashboard, Users, Baby, BookOpen, Calculator, CalendarDays, FileSpreadsheet,
  GitCompare, AlertTriangle, Lock, FileBarChart, Wallet, ScrollText, Settings, Bell,
  LogOut, Menu, ChevronDown, Copy,
} from 'lucide-react';
import { useStore } from '../store';
import { useLang, useT, Lang } from '../i18n';
import type { Role } from '../types';

type NavKey =
  | 'dashboard' | 'employees' | 'children' | 'reference' | 'tariffs'
  | 'plans' | 'reports' | 'previous' | 'comparison' | 'corrections'
  | 'closing' | 'monthly' | 'payroll' | 'audit' | 'settings';

const ROLE_NAV: Record<Role, NavKey[]> = {
  specialist: ['dashboard', 'reports', 'previous', 'corrections', 'monthly', 'payroll', 'settings'],
  manager: ['dashboard', 'employees', 'children', 'tariffs', 'plans', 'comparison', 'corrections', 'monthly', 'payroll', 'settings'],
  director: ['dashboard', 'employees', 'children', 'reference', 'tariffs', 'plans', 'comparison', 'closing', 'monthly', 'payroll', 'audit', 'settings'],
  administrator: ['dashboard', 'employees', 'children', 'reference', 'tariffs', 'plans', 'comparison', 'closing', 'monthly', 'payroll', 'audit', 'settings'],
  admin: ['dashboard', 'employees', 'children', 'reference', 'tariffs', 'plans', 'reports', 'previous', 'comparison', 'corrections', 'closing', 'monthly', 'payroll', 'audit', 'settings'],
};

const ICONS: Record<NavKey, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard, employees: Users, children: Baby, reference: BookOpen, tariffs: Calculator,
  plans: CalendarDays, reports: FileSpreadsheet, previous: Copy, comparison: GitCompare, corrections: AlertTriangle,
  closing: Lock, monthly: FileBarChart, payroll: Wallet, audit: ScrollText, settings: Settings,
};

const I18N_KEY: Record<NavKey, string> = {
  dashboard: 'dashboard', employees: 'employees', children: 'children', reference: 'reference_data', tariffs: 'tariffs',
  plans: 'plans', reports: 'reports', previous: 'previous_month', comparison: 'comparison', corrections: 'corrections',
  closing: 'month_closing', monthly: 'monthly_report', payroll: 'payroll', audit: 'audit_log', settings: 'settings',
};

export function Layout({ current, onNavigate, children }: { current: NavKey; onNavigate: (k: NavKey) => void; children: ReactNode }) {
  const t = useT();
  const { lang, setLang } = useLang();
  const { currentUserPn, employees, logout, notifications, markNotificationRead, setAs } = useStore();
  const user = employees.find(e => e.personalNumber === currentUserPn)!;
  const nav = ROLE_NAV[user.role];
  const [open, setOpen] = useState(false);
  const [showNotif, setShowNotif] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const unread = notifications.filter(n => n.recipientPn === user.personalNumber && !n.read).length;

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <aside className={`${open ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0 fixed lg:static inset-y-0 left-0 z-30 w-64 bg-slate-900 text-slate-100 transition-transform flex flex-col`}>
        <div className="px-5 py-5 border-b border-slate-800">
          <div className="font-semibold text-lg">Open House</div>
          <div className="text-xs text-slate-400 mt-0.5">{t('app_title')}</div>
        </div>
        <nav className="flex-1 overflow-y-auto py-3">
          {nav.map(k => {
            const Icon = ICONS[k];
            const active = current === k;
            return (
              <button key={k} onClick={() => { onNavigate(k); setOpen(false); }}
                className={`w-full flex items-center gap-3 px-5 py-2.5 text-sm transition-colors ${active ? 'bg-teal-700 text-white' : 'text-slate-300 hover:bg-slate-800'}`}>
                <Icon size={18} />
                <span>{t(I18N_KEY[k])}</span>
              </button>
            );
          })}
        </nav>
        <div className="px-5 py-3 border-t border-slate-800 text-xs text-slate-400">
          <div>{user.fullName}</div>
          <div>{t(user.role)}</div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 flex items-center px-4 lg:px-8 gap-3 sticky top-0 z-20">
          <button className="lg:hidden" onClick={() => setOpen(!open)}><Menu size={22} /></button>
          <div className="flex-1" />

          {/* Demo role switcher */}
          <select value={currentUserPn ?? ''} onChange={(e) => setAs(e.target.value)}
            className="text-xs px-2 py-1.5 border border-slate-200 rounded bg-slate-50 text-slate-700">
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
              {unread > 0 && <span className="absolute top-1 right-1 w-4 h-4 bg-red-500 text-white text-[10px] rounded-full flex items-center justify-center">{unread}</span>}
            </button>
            {showNotif && (
              <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-lg shadow-lg max-h-96 overflow-auto">
                <div className="p-3 text-sm font-medium border-b">{t('notifications')}</div>
                {notifications.filter(n => n.recipientPn === user.personalNumber).length === 0 && (
                  <div className="p-4 text-sm text-slate-400">{t('no_data')}</div>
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

export type { NavKey };
export { ROLE_NAV };
