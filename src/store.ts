import { create } from 'zustand';
import type {
  Employee, Child, RefItem, Tariff, Report,
  PayrollEntry, Role,
} from './types';
import { getBonusOrders, getDeviations, getFixedSalaries, getSessionProfile, loadBasics as loadBasicsFromDb, getPeople, getReports, refreshDeviations, signIn, signOut } from './lib/api';
import type { SessionProfile } from './lib/api';
import { tariffsForMonth } from './lib/comparison';
import { errorText } from './lib/common';
import { bonusGross, money, payrollTaxes } from './lib/pay';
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
  rejectionReasons: RefItem[];
  tariffs: Tariff[];
  reports: Report[];
  /** თვის ანგარიში, რომელიც „ჩასწორებებიდან“ უნდა გაიხსნას. */
  openReport: { year: number; month: number; employeePn: string } | null;
  /** სხვა გვერდიდან გასახსნელი თვე „აცდენებში“ */
  openDiscrepancies: { year: number; month: number; show: 'pending' | 'returned' } | null;
  payroll: PayrollEntry[];

  loadBasics: () => Promise<void>;
  /** თანამშრომლებისა და ბავშვების სიის განახლება; loadBasics-ისგან განსხვავებით გახსნილ გვერდს არ ხურავს. */
  refreshPeople: () => Promise<void>;
  refreshSession: () => Promise<void>;
  login: (pn: string, password: string) => Promise<void>;
  logout: (message?: string) => Promise<void>;

  upsertEmployee: (e: Employee) => void;
  upsertChild: (c: Child) => void;
  upsertRef: (kind: 'programs' | 'funders' | 'statuses' | 'visitTimes' | 'rejectionReasons', r: RefItem) => void;
  setRefs: (kind: 'programs' | 'funders' | 'statuses' | 'visitTimes' | 'rejectionReasons', list: RefItem[]) => void;
  setTariffs: (list: Tariff[]) => void;

  upsertReport: (r: Report) => void;

  refreshReports: () => Promise<void>;
  computePayroll: (year: number, month: number) => Promise<void>;
  addManualPayroll: (entry: Omit<PayrollEntry, 'id'>) => void;
}

function uid() { return Math.random().toString(36).slice(2, 10); }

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
  rejectionReasons: [],
  tariffs: [],
  reports: [],
  openReport: null,
  openDiscrepancies: null,
  payroll: [],
};

export const useStore = create<State>((set, get) => ({
  authStatus: 'checking',
  authMessage: null,
  ...emptyData,

  loadBasics: async () => {
    set({ basicsStatus: 'loading', basicsError: null });
    if (!isSupabaseConfigured) {
      set({
        basicsStatus: 'error',
        basicsError: 'ბაზის მისამართი მითითებული არ არის (.env).',
      });
      return;
    }
    const pn = get().currentUserPn;
    const stillMe = () => get().currentUserPn === pn;
    try {
      const data = await loadBasicsFromDb(get().previewRole);
      if (!stillMe()) return;
      set({ ...data, basicsStatus: 'ready' });
      const reports = await getReports();
      if (stillMe()) set({ reports });
    } catch (err) {
      if (stillMe()) set({ basicsStatus: 'error', basicsError: errorText(err) });
    }
  },

  refreshPeople: async () => {
    const pn = get().currentUserPn;
    const people = await getPeople(get().previewRole);
    if (get().currentUserPn === pn) set(people);
  },

  // ვინ არის შესული — ამას ყოველთვის ბაზა ადგენს.
  refreshSession: async () => {
    if (!isSupabaseConfigured) {
      set({ authStatus: 'signed_out', authMessage: 'ბაზის მისამართი მითითებული არ არის.' });
      return;
    }
    let profile: SessionProfile | null;
    try {
      profile = await getSessionProfile();
    } catch (err) {
      // დროებითი შეცდომა (მაგ. ინტერნეტი) უკვე შესულს არ აგდებს
      if (get().authStatus === 'checking') set({ authStatus: 'signed_out', authMessage: errorText(err) });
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

  upsertEmployee: (e) => set(s => ({
    employees: s.employees.some(x => x.id === e.id) ? s.employees.map(x => x.id === e.id ? e : x) : [...s.employees, e],
  })),
  upsertChild: (c) => set(s => ({
    children: s.children.some(x => x.id === c.id) ? s.children.map(x => x.id === c.id ? c : x) : [...s.children, c],
  })),
  upsertRef: (kind, r) => set(s => ({
    [kind]: s[kind].some(x => x.id === r.id) ? s[kind].map(x => x.id === r.id ? r : x) : [...s[kind], r],
  } as Partial<State>)),
  setRefs: (kind, list) => set({ [kind]: list } as Partial<State>),
  setTariffs: (list) => set({ tariffs: list }),

  upsertReport: (r) => set(s => ({
    reports: s.reports.some(x => x.id === r.id) ? s.reports.map(x => x.id === r.id ? r : x) : [...s.reports, r],
  })),

  refreshReports: async () => {
    const pn = get().currentUserPn;
    const reports = await getReports();
    if (get().currentUserPn === pn) set({ reports });
  },

  // დარიცხული = ფიქსირებული + გამომუშავება რეპორტიდან + თვის ბონუსები
  computePayroll: async (year, month) => {
    await refreshDeviations(year, month);
    const [fixedById, orders, deviations] = await Promise.all([
      getFixedSalaries(year, month), getBonusOrders({ year, month }), getDeviations({ year, month }), get().refreshReports(),
    ]);
    const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const { reports, employees } = get();
    const tariffs = tariffsForMonth(get().tariffs, year, month);
    const entries: PayrollEntry[] = [];

    for (const employee of employees) {
      const left = !!employee.leaveDate && employee.leaveDate < monthStart;
      const fixed = left ? 0 : fixedById.get(employee.id) ?? 0;
      const bonus = orders.filter(o => !o.cancelledAt).flatMap(o => o.lines.filter(l => l.employeeId === employee.id)
        .map(l => bonusGross(l.amount, o.taxMode, !!employee.pensionEnrolled))).reduce((sum, x) => sum + x, 0);
      const report = reports.find(r => r.year === year && r.month === month && r.employeePn === employee.personalNumber && r.state !== 'draft');
      let earned = 0;
      for (const item of report?.items ?? []) {
        const own = deviations.filter(d => d.employeePn === employee.personalNumber && d.childPn === item.childPn
          && d.programCode === item.programCode && d.funderCode === item.funderCode && d.statusCode === item.statusCode
          && d.visitTime === (item.visitTime ?? null));
        // ანაზღაურდება მხოლოდ დადასტურებული ვიზიტი
        if (own.some(d => d.kind !== 'price_differs' && d.state !== 'approved')) continue;
        let price = item.price; // ტარიფის ფასი, რომელიც ბაზამ რეპორტის შენახვისას ჩაწერა
        if (item.overridePrice) {
          const approved = own.some(d => d.kind === 'price_differs' && d.state === 'approved');
          if (!approved) price = tariffs.find(t =>
            t.personalNumber === employee.personalNumber && t.programCode === item.programCode &&
            t.funderCode === item.funderCode && t.statusCode === item.statusCode)?.price ?? 0;
        }
        earned += price * item.visits;
      }
      const gross = money(fixed + earned + bonus);
      if (gross === 0) continue;
      entries.push({
        id: uid(), year, month, employeePn: employee.personalNumber, fixed, earned: money(earned), bonus: money(bonus), gross,
        ...payrollTaxes(gross, !!employee.pensionEnrolled), manual: false, comment: '',
      });
    }
    set(s => ({ payroll: [...s.payroll.filter(p => !(p.year === year && p.month === month && !p.manual)), ...entries] }));
  },

  addManualPayroll: (entry) => set(s => ({ payroll: [...s.payroll, { ...entry, id: uid() }] })),
}));
