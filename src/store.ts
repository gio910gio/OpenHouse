import { create } from 'zustand';
import type {
  Employee, Child, RefItem, Tariff, MonthlyPlan, Report, Deviation,
  PayrollEntry, MonthClosing, AuditEntry, Notification, DeviationKind,
  EmployeeEmploymentPeriod,
} from './types';
import { getEmployees, loadBasics as loadBasicsFromDb, loadWorkflowData } from './lib/api';
import { isSupabaseConfigured } from './lib/supabase';

interface State {
  currentUserPn: string | null;
  previewRole: 'specialist' | 'manager' | 'director' | 'administrator' | 'admin';
  setPreviewRole: (r: State['previewRole']) => void;
  basicsStatus: 'idle' | 'loading' | 'ready' | 'error';
  basicsError: string | null;
  employees: Employee[];
  children: Child[];
  programs: RefItem[];
  funders: RefItem[];
  statuses: RefItem[];
  visitTimes: RefItem[];
  tariffs: Tariff[];
  plans: MonthlyPlan[];
  reports: Report[];
  deviations: Deviation[];
  payroll: PayrollEntry[];
  closings: MonthClosing[];
  audit: AuditEntry[];
  notifications: Notification[];
  employmentPeriods: EmployeeEmploymentPeriod[];

  loadBasics: () => Promise<void>;
  closeEmploymentPeriod: (employeeId: string, endDate: string, byPn: string, reason?: string) => void;
  openEmploymentPeriod: (employeeId: string, startDate: string) => void;
  login: (pn: string) => boolean;
  logout: () => void;
  setAs: (pn: string) => void;

  addAudit: (a: Omit<AuditEntry, 'id' | 'createdAt'>) => void;
  addNotification: (n: Omit<Notification, 'id' | 'createdAt' | 'read'>) => void;
  markNotificationRead: (id: string) => void;

  upsertEmployee: (e: Employee) => void;
  upsertChild: (c: Child) => void;
  setChildren: (list: Child[]) => void;
  upsertRef: (kind: 'programs' | 'funders' | 'statuses' | 'visitTimes', r: RefItem) => void;
  setRefs: (kind: 'programs' | 'funders' | 'statuses' | 'visitTimes', list: RefItem[]) => void;
  upsertTariff: (t: Tariff) => void;
  setTariffs: (list: Tariff[]) => void;

  upsertPlan: (p: MonthlyPlan) => void;
  upsertReport: (r: Report) => void;

  runComparison: (year: number, month: number) => void;
  resolveDeviation: (id: string, state: 'approved' | 'rejected', note: string) => void;
  computePayroll: (year: number, month: number) => void;
  addManualPayroll: (entry: Omit<PayrollEntry, 'id'>) => void;
  closeMonth: (year: number, month: number, byPn: string) => { ok: boolean; reason?: string };
}

function uid() { return Math.random().toString(36).slice(2, 10); }

function formatError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object') {
    const e = err as Record<string, unknown>;
    const parts = [e.message, e.details, e.hint, e.code]
      .filter((part): part is string => typeof part === 'string' && part.trim().length > 0);
    if (parts.length > 0) return parts.join(' | ');

    try {
      return JSON.stringify(err);
    } catch {
      return 'Unknown error';
    }
  }
  return String(err);
}

export const useStore = create<State>((set, get) => ({
  currentUserPn: null,
  previewRole: 'admin',
  setPreviewRole: (r) => set({ previewRole: r }),
  basicsStatus: 'idle',
  basicsError: null,
  employees: [],
  children: [],
  programs: [],
  funders: [],
  statuses: [],
  visitTimes: [],
  tariffs: [],
  plans: [],
  reports: [],
  deviations: [],
  payroll: [],
  closings: [],
  audit: [],
  notifications: [],
  employmentPeriods: [],

  // Closes the current open period (endDate=null) for the given employee.
  // If no open period exists, this is a no-op — we never create a new employee.
  closeEmploymentPeriod: (employeeId, endDate, byPn, reason) => set(s => {
    const idx = s.employmentPeriods.findIndex(p => p.employeeId === employeeId && p.endDate === null);
    if (idx === -1) return {};
    const next = [...s.employmentPeriods];
    next[idx] = { ...next[idx], endDate, closedBy: byPn, reason: reason ?? next[idx].reason };
    return { employmentPeriods: next };
  }),

  // Opens a new period (endDate=null) with the SAME employeeId.
  // If an open period already exists for this employee, no new one is created.
  openEmploymentPeriod: (employeeId, startDate) => set(s => {
    const hasOpen = s.employmentPeriods.some(p => p.employeeId === employeeId && p.endDate === null);
    if (hasOpen) return {};
    return {
      employmentPeriods: [
        ...s.employmentPeriods,
        { id: uid(), employeeId, startDate, endDate: null },
      ],
    };
  }),

  loadBasics: async () => {
    set({ basicsStatus: 'loading', basicsError: null });
    if (!isSupabaseConfigured) {
      set({
        basicsStatus: 'error',
        basicsError: 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.',
      });
      return;
    }
    try {
      const employees = await getEmployees();
      set({
        employees,
        basicsStatus: 'ready',
      });

      loadBasicsFromDb().then(data => set({
        employees: data.employees,
        children: data.children,
        programs: data.programs,
        funders: data.funders,
        statuses: data.statuses,
        visitTimes: data.visitTimes,
        tariffs: data.tariffs,
      })).catch(err => set({ basicsError: formatError(err) }));

      loadWorkflowData().then(data => set({
        plans: data.plans,
        reports: data.reports,
      })).catch(err => set({ basicsError: formatError(err) }));
    } catch (err) {
      set({ basicsStatus: 'error', basicsError: formatError(err) });
    }
  },

  login: (pn) => {
    const cleanPn = pn.trim();
    const emp = get().employees.find(e =>
      e.personalNumber === cleanPn &&
      e.active &&
      !e.manualDisabled &&
      !e.autoDisabled
    );
    if (!emp) return false;
    set({ currentUserPn: cleanPn, previewRole: emp.role });
    return true;
  },
  logout: () => set({ currentUserPn: null }),
  setAs: (pn) => {
    const emp = get().employees.find(e => e.personalNumber === pn);
    set({ currentUserPn: pn, previewRole: (emp?.role ?? get().previewRole) });
  },

  addAudit: (a) => set(s => ({
    audit: [{ ...a, id: uid(), createdAt: new Date().toISOString() }, ...s.audit],
  })),
  addNotification: (n) => set(s => ({
    notifications: [{ ...n, id: uid(), createdAt: new Date().toISOString(), read: false }, ...s.notifications],
  })),
  markNotificationRead: (id) => set(s => ({
    notifications: s.notifications.map(n => n.id === id ? { ...n, read: true } : n),
  })),

  upsertEmployee: (e) => set(s => ({
    employees: s.employees.some(x => x.id === e.id) ? s.employees.map(x => x.id === e.id ? e : x) : [...s.employees, e],
  })),
  upsertChild: (c) => set(s => ({
    children: s.children.some(x => x.id === c.id) ? s.children.map(x => x.id === c.id ? c : x) : [...s.children, c],
  })),
  setChildren: (list) => set({ children: list }),
  upsertRef: (kind, r) => set(s => ({
    [kind]: s[kind].some(x => x.id === r.id) ? s[kind].map(x => x.id === r.id ? r : x) : [...s[kind], r],
  } as Partial<State>)),
  setRefs: (kind, list) => set({ [kind]: list } as Partial<State>),
  upsertTariff: (t) => set(s => ({
    tariffs: s.tariffs.some(x => x.id === t.id) ? s.tariffs.map(x => x.id === t.id ? t : x) : [...s.tariffs, t],
  })),
  setTariffs: (list) => set({ tariffs: list }),

  upsertPlan: (p) => set(s => ({
    plans: s.plans.some(x => x.id === p.id) ? s.plans.map(x => x.id === p.id ? p : x) : [...s.plans, p],
  })),
  upsertReport: (r) => set(s => ({
    reports: s.reports.some(x => x.id === r.id) ? s.reports.map(x => x.id === r.id ? r : x) : [...s.reports, r],
  })),

  runComparison: (year, month) => {
    const { plans, reports, tariffs } = get();
    const deviations: Deviation[] = [];

    for (const report of reports.filter(r => r.year === year && r.month === month)) {
      const plan = plans.find(p => p.year === year && p.month === month && p.employeePn === report.employeePn);
      for (const item of report.items) {
        const planItem = plan?.items.find(pi =>
          pi.childPn === item.childPn && pi.programCode === item.programCode &&
          pi.funderCode === item.funderCode && pi.statusCode === item.statusCode);
        const tariff = tariffs.find(t =>
          t.personalNumber === report.employeePn && t.programCode === item.programCode &&
          t.funderCode === item.funderCode && t.statusCode === item.statusCode);
        const tariffPrice = tariff?.price ?? 0;

        const push = (kind: DeviationKind, required = true) => deviations.push({
          id: uid(), year, month, employeePn: report.employeePn, childPn: item.childPn,
          programCode: item.programCode, funderCode: item.funderCode, statusCode: item.statusCode,
          kind, planVisits: planItem?.visits ?? 0, reportVisits: item.visits,
          tariffPrice, reportPrice: item.price, state: 'pending', resolutionNote: '', required,
        });

        if (!planItem) push('child_outside_plan');
        else {
          if (item.visits > planItem.visits) push('visits_gt_plan');
          else if (item.visits < planItem.visits) push('visits_lt_plan', false);
          if (item.overridePrice && item.price !== tariffPrice) push('price_differs');
        }
      }
    }
    set({ deviations: [...get().deviations.filter(d => !(d.year === year && d.month === month)), ...deviations] });
    get().addAudit({ actorPn: get().currentUserPn ?? '', action: 'comparison_run', entity: 'deviation', entityId: `${year}-${month}`, details: { count: deviations.length } });
  },

  resolveDeviation: (id, state, note) => {
    set(s => ({ deviations: s.deviations.map(d => d.id === id ? { ...d, state, resolutionNote: note } : d) }));
    get().addAudit({ actorPn: get().currentUserPn ?? '', action: `deviation_${state}`, entity: 'deviation', entityId: id, details: { note } });
  },

  computePayroll: (year, month) => {
    const { reports, tariffs, deviations } = get();
    const entries: PayrollEntry[] = [];
    const PENSION_RATE = 0.02;
    const INCOME_TAX_RATE = 0.20;

    for (const report of reports.filter(r => r.year === year && r.month === month)) {
      let gross = 0;
      for (const item of report.items) {
        const tariff = tariffs.find(t =>
          t.personalNumber === report.employeePn && t.programCode === item.programCode &&
          t.funderCode === item.funderCode && t.statusCode === item.statusCode);
        const tariffPrice = tariff?.price ?? 0;
        let price = tariffPrice;
        if (item.overridePrice) {
          const priceDev = deviations.find(d =>
            d.year === year && d.month === month && d.employeePn === report.employeePn &&
            d.childPn === item.childPn && d.programCode === item.programCode &&
            d.kind === 'price_differs');
          if (priceDev?.state === 'approved') price = item.price;
        }
        gross += price * item.visits;
      }
      const pension = gross * PENSION_RATE;
      const taxable = gross - pension;
      const incomeTax = taxable * INCOME_TAX_RATE;
      const net = taxable - incomeTax;
      entries.push({ id: uid(), year, month, employeePn: report.employeePn, gross, pension, incomeTax, net, manual: false, comment: '' });
    }
    set(s => ({ payroll: [...s.payroll.filter(p => !(p.year === year && p.month === month && !p.manual)), ...entries] }));
    get().addAudit({ actorPn: get().currentUserPn ?? '', action: 'payroll_computed', entity: 'payroll', entityId: `${year}-${month}`, details: { count: entries.length } });
  },

  addManualPayroll: (entry) => set(s => ({ payroll: [...s.payroll, { ...entry, id: uid() }] })),

  closeMonth: (year, month, byPn) => {
    const blockers = get().deviations.filter(d => d.year === year && d.month === month && d.required && d.state === 'pending');
    if (blockers.length > 0) return { ok: false, reason: `${blockers.length} unresolved required deviations` };
    set(s => ({
      closings: [
        ...s.closings.filter(c => !(c.year === year && c.month === month)),
        { year, month, closed: true, closedAt: new Date().toISOString(), closedBy: byPn },
      ],
    }));
    get().addAudit({ actorPn: byPn, action: 'month_closed', entity: 'month_closing', entityId: `${year}-${month}`, details: {} });
    return { ok: true };
  },
}));
