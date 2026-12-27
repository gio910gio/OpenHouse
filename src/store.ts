import { create } from 'zustand';
import type {
  Employee, Child, RefItem, Tariff, MonthlyPlan, Report, Deviation,
  PayrollEntry, MonthClosing, AuditEntry, Notification, DeviationKind,
  EmployeeEmploymentPeriod, Role,
} from './types';
import { getSessionProfile, loadBasics as loadBasicsFromDb, loadWorkflowData, signIn, signOut } from './lib/api';
import type { SessionProfile } from './lib/api';
import { isSupabaseConfigured } from './lib/supabase';

interface State {
  authStatus: 'checking' | 'signed_out' | 'must_change_password' | 'signed_in';
  authMessage: string | null;
  profile: SessionProfile | null;
  currentUserPn: string | null;
  previewRole: Role;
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
  refreshSession: () => Promise<void>;
  login: (pn: string, password: string) => Promise<void>;
  logout: (message?: string) => Promise<void>;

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

// გასვლისას მეხსიერებიდან ყველაფერი იშლება.
const emptyData = {
  profile: null,
  currentUserPn: null,
  previewRole: 'specialist' as Role,
  basicsStatus: 'idle' as const,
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
};

export const useStore = create<State>((set, get) => ({
  authStatus: 'checking',
  authMessage: null,
  ...emptyData,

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
    const pn = get().currentUserPn;
    const stillMe = () => get().currentUserPn === pn;
    try {
      const data = await loadBasicsFromDb(get().previewRole);
      if (!stillMe()) return;
      set({ ...data, basicsStatus: 'ready' });
      const workflow = await loadWorkflowData();
      if (stillMe()) set({ plans: workflow.plans, reports: workflow.reports });
    } catch (err) {
      if (stillMe()) set({ basicsStatus: 'error', basicsError: formatError(err) });
    }
  },

  // ვინ არის შესული — ამას ყოველთვის ბაზა ადგენს.
  refreshSession: async () => {
    if (!isSupabaseConfigured) {
      set({ authStatus: 'signed_out', authMessage: 'Supabase is not configured.' });
      return;
    }
    let profile: SessionProfile | null;
    try {
      profile = await getSessionProfile();
    } catch (err) {
      // დროებითი შეცდომა (მაგ. ინტერნეტი) უკვე შესულს არ აგდებს
      if (get().authStatus === 'checking') set({ authStatus: 'signed_out', authMessage: formatError(err) });
      return;
    }
    if (!profile || !profile.accessOk) {
      const wasSignedIn = get().authStatus === 'signed_in' || get().authStatus === 'must_change_password';
      await get().logout(wasSignedIn || profile ? 'სესია დასრულდა ან წვდომა გაითიშა. შედით თავიდან.' : undefined);
      return;
    }
    if (profile.mustChangePassword) {
      set({ ...emptyData, profile, authStatus: 'must_change_password', authMessage: null });
      return;
    }
    const sameUser = get().authStatus === 'signed_in' && get().currentUserPn === profile.personalNumber && get().previewRole === profile.role;
    if (sameUser) return;
    set({
      ...emptyData, profile, currentUserPn: profile.personalNumber, previewRole: profile.role,
      authStatus: 'signed_in', authMessage: null,
    });
    await get().loadBasics();
  },

  login: async (pn, password) => {
    await signIn(pn.trim(), password);
    await get().refreshSession();
  },
  logout: async (message) => {
    set({ ...emptyData, authStatus: 'signed_out', authMessage: message ?? null });
    if (isSupabaseConfigured) await signOut().catch(() => undefined);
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
