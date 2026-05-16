import { LogOut } from 'lucide-react';
import { useLang } from '../i18n';
import { Button } from '../ui/primitives';

interface ParentDashboardProps {
  onLogout: () => void;
}

export function ParentDashboard({ onLogout }: ParentDashboardProps) {
  const { lang } = useLang();
  const tr = (ka: string, en: string) => (lang === 'ka' ? ka : en);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/logo.png" alt="Open House" className="w-9 h-9 object-cover rounded-full" />
            <span className="font-semibold text-slate-900">Open House</span>
          </div>
          <Button variant="secondary" onClick={onLogout}>
            <LogOut size={14} /> {tr('გასვლა', 'Logout')}
          </Button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <h1 className="text-2xl font-semibold text-slate-900">
          {tr('ჩემი შვილის რეპორტები', "My child's reports")}
        </h1>

        <div className="mt-6 bg-white rounded-2xl border border-slate-200 p-10 text-center shadow-sm">
          <div className="text-slate-700 font-medium">
            {tr('მალე იქნება ხელმისაწვდომი', 'Coming soon')}
          </div>
          <div className="text-sm text-slate-500 mt-2">
            {tr('ბავშვის თვიური რეპორტები', "Child's monthly reports")}
          </div>
        </div>
      </main>
    </div>
  );
}
