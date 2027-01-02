export type Role = 'specialist' | 'manager' | 'director' | 'administrator' | 'admin';

type UserStatus = 'active' | 'inactive' | 'blocked';

export interface Employee {
  id: string;
  personalNumber: string;
  fullName: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  language?: 'ka' | 'en';
  status?: UserStatus;
  lastLoginAt?: string | null;
  failedLoginAttempts?: number;
  manualDisabled?: boolean;
  manualDisabledAt?: string | null;
  manualDisabledBy?: string | null;
  autoDisabled?: boolean;
  autoDisabledAt?: string | null;
  autoDisabledReason?: string | null;
  role: Role;
  managerPn?: string;
  active: boolean;
  mustChangePassword: boolean;
  hireDate?: string | null;
  leaveDate?: string | null;
  accountStatus?: 'active' | 'notice_period' | 'inactive';
  pensionEnrolled?: boolean;
  iban?: string | null;
  pendingRole?: Role | null;
  statusChangeEffective?: string | null;
}

export interface FixedSalaryVersion {
  id: string;
  employeeId: string;
  amount: number;
  validFrom: string;
  validTo?: string | null;
  comment: string;
  createdBy?: string | null;
  createdAt: string;
}

export type EmploymentPeriod = {
  id: string;
  employeeId: string;
  hireDate: string;
  leaveDate: string | null;
  leaveReason: string;
  comment: string;
  createdBy: string | null;
  createdAt: string;
};

export interface Child {
  id: string;
  personalNumber: string;
  fullName: string;
  firstName?: string;
  lastName?: string;
  birthDate?: string;
  /** ძველი ველი: არ ჩანს, დედაა თუ მამა. */
  parentName?: string;
  motherPn?: string;
  motherName?: string;
  fatherPn?: string;
  fatherName?: string;
  phone?: string;
  email?: string;
  address?: string;
  note?: string;
  lastVisitMonth?: string | null;
  isForeigner?: boolean;
  computedStatus?: 'active' | 'passive' | 'suspended';
  active: boolean;
}

export interface RefItem {
  id: string;
  code: string;
  name: string;
  state: 'pending' | 'active' | 'inactive';
}

export interface Tariff {
  id: string;
  personalNumber: string;
  programCode: string;
  funderCode: string;
  statusCode: string;
  visitTime?: string | null;
  price: number;
  active: boolean;
  validFrom?: string;
  validTo?: string | null;
}

/** გეგმის ერთი სტრიქონი: რამდენი ვიზიტია დაშვებული ბავშვზე თვეში. */
export interface PlanLine {
  id: string;
  year: number;
  month: number;
  childPn: string;
  funderCode: string;
  visitTime: string;
  visits: number;
}

export interface PresentationItem {
  childPn: string;
  /** სახელი ფაილიდან ან სიიდან: საჭიროა, როცა ბავშვი ბაზაში ვერ მოიძებნა. */
  name: string;
  visits: number | null;
}

/** ერთი თვის „წარდგენილი“ სია ერთ დამფინანსებელზე და ხანგრძლივობაზე. */
export interface Presentation {
  id: string;
  year: number;
  month: number;
  funderCode: string;
  visitTime: string;
  state: 'draft' | 'pending' | 'submitted' | 'replaced' | 'cancelled';
  replacesId: string | null;
  childrenCount: number;
  visitsSum: number;
  fileName: string | null;
  version: number;
  decisionNote: string;
  createdBy: string;
  updatedAt: string;
  submittedBy: string | null;
  submittedAt: string | null;
}

export interface ReportItem {
  id: string;
  reportId: string;
  childPn: string;
  tariffId?: string | null;
  programCode: string;
  funderCode: string;
  statusCode: string;
  visitTime?: string | null;
  visits: number;
  price: number;
  overridePrice: boolean;
  correctionMode: boolean;
  payer: Payer;
  /** რატომ არის წარდგენილზე მეტი; სურვილისამებრ */
  excessReason: string;
  /** გაგზავნისას დაფიქსირებული სახელები; მონახაზში ცარიელია */
  names: Partial<Record<'employee' | 'child' | 'program' | 'funder' | 'status' | 'time', string>>;
}

export interface Report {
  id: string;
  year: number;
  month: number;
  employeePn: string;
  state: 'draft' | 'submitted' | 'in_correction' | 'finalized';
  items: ReportItem[];
}

export type DeviationKind =
  | 'visits_gt_plan'
  | 'price_differs'
  | 'child_outside_plan';

export interface Deviation {
  id: string;
  year: number;
  month: number;
  employeePn: string;
  childPn: string;
  programCode: string;
  funderCode: string;
  statusCode: string;
  visitTime: string | null;
  kind: DeviationKind;
  planVisits: number;
  /** ამ ბავშვზე ყველა სპეციალისტის ჯამი (გეგმაზე მეტის დროს); სხვა დროს — მხოლოდ ამ სპეციალისტის. */
  reportVisits: number;
  ownVisits: number;
  tariffPrice: number;
  reportPrice: number;
  state: 'pending' | 'approved' | 'rejected';
  resolutionNote: string;
  reasonCode: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

/** რეპორტში ჩაწერილი ახალი ტარიფი, რომელსაც დირექტორი განიხილავს. */
export interface TariffRequest {
  id: string;
  year: number;
  month: number;
  employeePn: string;
  programCode: string;
  funderCode: string;
  statusCode: string;
  visitTime: string;
  /** სპეციალისტის ჩაწერილი ფასი */
  price: number;
  state: 'pending' | 'approved' | 'rejected';
  note: string;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

/** ვინ უხდის სპეციალისტს: ღია სახლი (ავტომატურად) ან ნინო კილაძე („კლიენტის“ ვიზიტებზე). */
export type Payer = 'open_house' | 'kiladze';

/** ერთი თანამშრომლის თვის ხელფასი ერთი ორგანიზაციიდან. დახურულ თვეში შენახულია, ღიაში — წინასწარი. */
export interface PayrollRow {
  employeePn: string;
  payer: Payer;
  pensionEnrolled: boolean;
  visits: number;
  fixed: number;
  earned: number;
  bonus: number;
  addition: number;
  gross: number;
  pension: number;
  incomeTax: number;
  net: number;
}

/** ხელით დამატებული (ან მინუსით — დაკავებული) თანხა. */
export interface PayrollAddition {
  id: string;
  year: number;
  month: number;
  employeeId: string;
  amount: number;
  comment: string;
  createdBy: string;
  cancelledAt: string | null;
}

/** ბონუსის ბრძანება: ერთი თვე, ერთი მიზეზი, ერთი ან რამდენიმე თანამშრომელი. */
export interface BonusOrder {
  id: string;
  number: number;
  year: number;
  month: number;
  orderDate: string;
  reason: string;
  /** net — ჩაწერილი თანხა ხელზეა; gross — ჩაწერილ თანხას გადასახადები აკლდება. */
  taxMode: 'net' | 'gross';
  createdBy: string;
  cancelledBy: string | null;
  cancelledAt: string | null;
  lines: { employeeId: string; amount: number }[];
}
