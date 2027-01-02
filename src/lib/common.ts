import type { Employee, Role } from '../types';

export const ROLE_LABEL: Record<Role, string> = {
  specialist: 'სპეციალისტი',
  manager: 'მენეჯერი',
  director: 'დირექტორი',
  administrator: 'ადმინისტრატორი',
  admin: 'ადმინი',
};
export const ALL_ROLES = Object.keys(ROLE_LABEL) as Role[];

/** დღევანდელი თარიღი თბილისის დროით (YYYY-MM-DD). toISOString() ღამის 4 საათამდე წინა დღეს აბრუნებს. */
export const todayIso = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tbilisi' });

/** შეცდომის ტექსტი მომხმარებლისთვის. ბაზის შეცდომა ჩვეულებრივი ობიექტია და არა Error. */
export function errorText(error: unknown): string {
  const e = (error && typeof error === 'object' ? error : {}) as { message?: unknown; code?: unknown };
  if (e.code === '23505') return 'ასეთი ჩანაწერი უკვე არსებობს (შეიძლება წაშლილებში)';
  if (e.code === '23503') return 'დაკავშირებული ჩანაწერი არსებობს ან ვერ მოიძებნა';
  if (e.code === 'PGRST205' || e.code === 'PGRST204' || e.code === '42P01') return 'ბაზის ეს ნაწილი ჯერ გაშვებული არ არის';
  if (e.code === '42501') return 'ამ მოქმედების უფლება არ გაქვთ';
  if (typeof e.message === 'string' && e.message) {
    return /failed to fetch|networkerror|load failed/i.test(e.message) ? 'ინტერნეტთან ან სერვერთან კავშირი არ არის' : e.message;
  }
  return 'უცნობი შეცდომა';
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function includesFilter(value: unknown, filter: string): boolean {
  return String(value ?? '').toLowerCase().includes(filter.trim().toLowerCase());
}

export function splitFullName(fullName: string): { first: string; last: string } {
  const [first = '', ...rest] = (fullName ?? '').trim().split(/\s+/);
  return { first, last: rest.join(' ') };
}

export function effectiveName(e: { firstName?: string; lastName?: string; fullName?: string } | undefined): { first: string; last: string } {
  if (e?.firstName || e?.lastName) return { first: e.firstName ?? '', last: e.lastName ?? '' };
  return splitFullName(e?.fullName ?? '');
}

/** „+995 “ ველის საწყისი ტექსტია და არა ნომერი. */
export function cleanPhone(phone?: string): string | undefined {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits === '' || digits === '995' ? undefined : phone!.trim();
}

/** მშობლების შეცდომა ან null. ნომერი და სახელი სავალდებულო არ არის. */
export function parentsProblem(c: { personalNumber: string; motherPn?: string; fatherPn?: string }): string | null {
  const valid = (pn?: string) => !pn || /^\d{11}$/.test(pn) || (/[A-Za-z]/.test(pn) && /^[A-Za-z0-9-]{5,20}$/.test(pn));
  if (!valid(c.motherPn) || !valid(c.fatherPn)) return 'მშობლის პირადი ნომერი: 11 ციფრი ან უცხო დოკუმენტი';
  if (c.motherPn && c.motherPn === c.fatherPn) return 'დედის და მამის პირადი ნომერი ერთნაირია';
  if ([c.motherPn, c.fatherPn].includes(c.personalNumber)) return 'მშობლის პირადი ნომერი ბავშვისას ემთხვევა';
  return null;
}

/** რომელ როლებს მართავს მომხმარებელი. იგივე წესი ბაზაში: app.can_manage_role(). */
export function manageableRoles(role: Role): Role[] {
  if (role === 'admin') return ALL_ROLES;
  if (role === 'director') return ['specialist', 'administrator', 'manager'];
  if (role === 'manager') return ['specialist', 'administrator'];
  return [];
}

export const canManageEmployee = (role: Role, employee: Employee) => manageableRoles(role).includes(employee.role);

export const ACTION_LABEL: Record<string, string> = {
  create: 'დამატება', update: 'შეცვლა', delete: 'წაშლა', approve: 'დადასტურება',
  update_hr: 'ბარათის შეცვლა', soft_delete_employee: 'წაშლა',
  manual_disable_access: 'წვდომის გამორთვა', manual_enable_access: 'წვდომის ჩართვა',
  issue_temporary_password: 'დროებითი პაროლი', change_password: 'პაროლის შეცვლა',
  add_fixed_salary: 'ფიქსირებული ხელფასი', add_employment_period: 'მუშაობის პერიოდი', update_employment_period: 'პერიოდის შეცვლა',
  presentation_submitted: 'გადაგზავნა', presentation_pending: 'ჩასწორების გაგზავნა', presentation_approved: 'ჩასწორებაზე თანხმობა',
  presentation_rejected: 'ჩასწორებაზე უარი', presentation_cancelled: 'გაუქმება', month_close: 'თვის დახურვა', month_reopen: 'თვის გახსნა', month_reopen_request: 'გახსნის მოთხოვნა', month_reopen_reject: 'გახსნაზე უარი',
  bonus_add: 'დამატება', bonus_cancel: 'გაუქმება',
  report_payer: 'ორგანიზაციის შეცვლა', report_draft: 'რეპორტის შენახვა', report_submitted: 'რეპორტის გაგზავნა',
  deviation_approved: 'დადასტურება', deviation_rejected: 'უარი',
};

export const ENTITY_LABEL: Record<string, string> = {
  employees: 'თანამშრომელი', children: 'ბავშვი', programs: 'პროგრამა', funders: 'დამფინანსებელი', statuses: 'სტატუსი',
  visit_times: 'ვიზიტის დრო', tariffs: 'ტარიფი', reports: 'რეპორტი', presentations: 'წარდგენილი', month_closings: 'თვის დახურვა', bonus_orders: 'ბონუსის ბრძანება',
  deviations: 'აცდენა', rejection_reasons: 'უარის მიზეზი',
};
