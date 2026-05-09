import { useEffect, useState } from 'react';
import { LangContext, Lang } from './i18n';
import { useStore } from './store';
import { Login } from './screens/Login';
import { Layout, NavKey } from './ui/Layout';
import { Dashboard } from './screens/Dashboard';
import { Employees, Children, ReferenceData, Tariffs, Settings, AuditLog } from './screens/BasicScreens';
import { ManagerPlans, SpecialistReport, PreviousMonthCopy } from './screens/PlanReport';
import { Comparison, Corrections, MonthClosing, MonthlyReport, Payroll } from './screens/Workflow';

function App() {
  const [lang, setLang] = useState<Lang>('ka');
  const [nav, setNav] = useState<NavKey>('dashboard');
  const currentUserPn = useStore(s => s.currentUserPn);
  const basicsStatus = useStore(s => s.basicsStatus);
  const basicsError = useStore(s => s.basicsError);
  const loadBasics = useStore(s => s.loadBasics);

  useEffect(() => {
    if (basicsStatus === 'idle') {
      loadBasics();
    }
  }, [basicsStatus, loadBasics]);

  const content = (() => {
    switch (nav) {
      case 'dashboard': return <Dashboard />;
      case 'employees': return <Employees />;
      case 'children': return <Children />;
      case 'reference': return <ReferenceData />;
      case 'tariffs': return <Tariffs />;
      case 'plans': return <ManagerPlans />;
      case 'reports': return <SpecialistReport />;
      case 'previous': return <PreviousMonthCopy />;
      case 'comparison': return <Comparison />;
      case 'corrections': return <Corrections />;
      case 'closing': return <MonthClosing />;
      case 'monthly': return <MonthlyReport />;
      case 'payroll': return <Payroll />;
      case 'audit': return <AuditLog />;
      case 'settings': return <Settings />;
    }
  })();

  const loadingSplash = (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 to-teal-900 flex items-center justify-center">
      <div className="text-white text-sm">{lang === 'ka' ? 'იტვირთება...' : 'Loading...'}</div>
    </div>
  );

  const errorSplash = (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="bg-white border border-red-200 rounded-lg p-6 max-w-md text-center">
        <div className="text-red-700 font-medium mb-2">{lang === 'ka' ? 'მონაცემების ჩატვირთვა ვერ მოხერხდა' : 'Failed to load data'}</div>
        <div className="text-xs text-slate-500 mb-4">{basicsError}</div>
        <button onClick={() => loadBasics()} className="px-4 py-2 bg-teal-700 text-white rounded-md text-sm">
          {lang === 'ka' ? 'სცადეთ თავიდან' : 'Retry'}
        </button>
      </div>
    </div>
  );

  const gate = () => {
    if (basicsStatus === 'loading' || basicsStatus === 'idle') return loadingSplash;
    if (basicsStatus === 'error') return errorSplash;
    return !currentUserPn ? <Login /> : <Layout current={nav} onNavigate={setNav}>{content}</Layout>;
  };

  return (
    <LangContext.Provider value={{ lang, setLang }}>
      {gate()}
    </LangContext.Provider>
  );
}

export default App;
