import { useEffect, useState } from 'react';
import { LangContext, Lang } from './i18n';
import { useStore } from './store';
import { Login } from './screens/Login';
import { Layout, NavKey } from './ui/Layout';
import { Dashboard } from './screens/Dashboard';
import { Employees, Children, ReferenceData, Tariffs, Settings, AuditLog } from './screens/BasicScreens';
import { EmployeesHr } from './screens/EmployeesHr';
import { ManagerPlans, SpecialistReport, PreviousMonthCopy } from './screens/PlanReport';
import { Comparison, Corrections, MonthClosing, MonthlyReport, Payroll } from './screens/Workflow';
import {
  DiscrepancyApproval, MonthlyGeneralReport, PensionReport, IncomeTaxReport, NetPayoutReport,
  MonthCloseHistory, FilesHistory, Packages, ChildrenBalances, MyPayroll,
} from './screens/Placeholders';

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
      case 'employees': return <EmployeesHr />;
      case 'children': return <Children />;
      case 'users': return <Employees />;
      case 'reference': return <ReferenceData />;
      case 'tariffs': return <Tariffs />;
      case 'plans': return <ManagerPlans />;
      case 'reports': return <SpecialistReport />;
      case 'previous': return <PreviousMonthCopy />;
      case 'comparison': return <Comparison />;
      case 'discrepancies': return <DiscrepancyApproval />;
      case 'corrections': return <Corrections />;
      case 'closing': return <MonthClosing />;
      case 'monthly_general': return <MonthlyGeneralReport />;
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
