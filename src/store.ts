import { create } from 'zustand';
import type {
  Employee, Child, RefItem, Tariff, Report, Role,
} from './types';
import { getSessionProfile, loadBasics as loadBasicsFromDb, getPeople, getReports, signIn, signOut } from './lib/api';
import type { SessionProfile } from './lib/api';
import { errorText } from './lib/common';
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
  rejectionReasons: [],
  tariffs: [],
  reports: [],
  openReport: null,
  openDiscrepancies: null,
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
}));
