import { useEffect, useState } from 'react';
import { LangContext, Lang } from './i18n';
import { useStore } from './store';
import { Login } from './screens/Login';
import { FirstLogin } from './screens/FirstLogin';
import { Landing } from './screens/Landing';
import { ParentLogin } from './screens/ParentLogin';
import { ParentDashboard } from './screens/ParentDashboard';
import { Layout, NavKey } from './ui/Layout';
import { Dashboard } from './screens/Dashboard';
import { Employees, Children, ReferenceData, Tariffs, Settings, AuditLog } from './screens/BasicScreens';
import { EmployeesHr } from './screens/EmployeesHr';
import { Bonuses } from './screens/Bonuses';
import { Presentations } from './screens/Presentations';
import { SpecialistReport } from './screens/SpecialistReport';
import { Comparison, Corrections, DiscrepancyApproval } from './screens/Deviations';
import { MonthCloseHistory, MonthClosing } from './screens/MonthClosing';
import { Payroll } from './screens/Workflow';
import {
  MonthlyGeneralReport, PensionReport, IncomeTaxReport, NetPayoutReport,
  FilesHistory, Packages, ChildrenBalances, MyPayroll,
} from './screens/Placeholders';

type PublicView = 'landing' | 'login' | 'parent-login' | 'parent-dashboard';

const pathToView = (path: string): PublicView => {
  if (path === '/login') return 'login';
  if (path === '/parent-login') return 'parent-login';
  if (path === '/parent-dashboard') return 'parent-dashboard';
  return 'landing';
};

function App() {
  const [lang, setLang] = useState<Lang>('ka');
  const [nav, setNav] = useState<NavKey>('dashboard');
  const [view, setView] = useState<PublicView>(
    typeof window !== 'undefined' ? pathToView(window.location.pathname) : 'landing'
  );
  const authStatus = useStore(s => s.authStatus);
  const currentUserPn = useStore(s => s.currentUserPn);
  const refreshSession = useStore(s => s.refreshSession);
  const basicsStatus = useStore(s => s.basicsStatus);
  const basicsError = useStore(s => s.basicsError);
  const loadBasics = useStore(s => s.loadBasics);

  // სესია მოწმდება გახსნისას, ფანჯარაში დაბრუნებისას და ყოველ 2 წუთში.
  useEffect(() => {
    refreshSession();
    const onVisible = () => { if (document.visibilityState === 'visible') refreshSession(); };
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(onVisible, 120_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [refreshSession]);

  // სხვა მომხმარებლის შესვლისას წინა მომხმარებლის გვერდი აღარ რჩება.
  useEffect(() => { setNav('dashboard'); }, [currentUserPn]);

  const navigate = (path: string) => {
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setView(pathToView(path));
  };

  // Sync browser back/forward with the public view.
  useEffect(() => {
    const onPop = () => setView(pathToView(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const content = (() => {
    switch (nav) {
      case 'dashboard': return <Dashboard onNavigate={setNav} />;
      case 'employees': return <EmployeesHr />;
      case 'children': return <Children />;
      case 'users': return <Employees />;
      case 'reference': return <ReferenceData />;
      case 'tariffs': return <Tariffs />;
      case 'plans': return <Presentations />;
      case 'reports': return <SpecialistReport />;
      case 'comparison': return <Comparison />;
      case 'discrepancies': return <DiscrepancyApproval />;
      case 'corrections': return <Corrections onOpenReport={() => setNav('reports')} />;
      case 'closing': return <MonthClosing onNavigate={setNav} />;
      case 'monthly_general': return <MonthlyGeneralReport />;
      case 'bonuses': return <Bonuses />;
      case 'payroll': return <Payroll />;
      case 'my_payroll': return <MyPayroll />;
      case 'pension': return <PensionReport />;
      case 'income_tax': return <IncomeTaxReport />;
      case 'net_payout': return <NetPayoutReport />;
      case 'packages': return <Packages />;
      case 'balances': return <ChildrenBalances />;
      case 'close_history': return <MonthCloseHistory />;
      case 'audit': return <AuditLog />;
      case 'files_history': return <FilesHistory />;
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
    if (authStatus === 'checking') return loadingSplash;
    if (authStatus === 'must_change_password') return <FirstLogin />;
    if (authStatus === 'signed_in') {
      if (basicsStatus === 'loading' || basicsStatus === 'idle') return loadingSplash;
      if (basicsStatus === 'error') return errorSplash;
      return <Layout current={nav} onNavigate={setNav}>{content}</Layout>;
    }
    if (view === 'login') return <Login onBackToHome={() => navigate('/')} />;
    if (view === 'parent-login') {
      return <ParentLogin
        onBackToHome={() => navigate('/')}
        onSuccess={() => navigate('/parent-dashboard')}
      />;
    }
    if (view === 'parent-dashboard') {
      return <ParentDashboard onLogout={() => navigate('/')} />;
    }
    return <Landing
      onGoToLogin={() => navigate('/login')}
      onGoToParentLogin={() => navigate('/parent-login')}
    />;
  };

  return (
    <LangContext.Provider value={{ lang, setLang }}>
      {gate()}
    </LangContext.Provider>
  );
}

export default App;
