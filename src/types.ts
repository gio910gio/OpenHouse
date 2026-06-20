export type Role = 'specialist' | 'manager' | 'director' | 'administrator' | 'admin';

export type UserStatus = 'active' | 'inactive' | 'blocked';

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
  hasFixedSalary?: boolean;
  hasPerVisit?: boolean;
  hasBonus?: boolean;
}

export interface EmployeeEmploymentPeriod {
  id: string;
  employeeId: string;
  startDate: string;        // ISO date (YYYY-MM-DD)
  endDate: string | null;   // null = მიმდინარე ღია პერიოდი
  reason?: string;
  closedBy?: string | null; // actor pn that closed this period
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
  parentName?: string;
  phone?: string;
  email?: string;
  address?: string;
  note?: string;
  lastVisitDate?: string | null;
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

export interface PlanItem {
  id: string;
  planId: string;
  childPn: string;
  programCode: string;
  funderCode: string;
  statusCode: string;
  visits: number;
  price: number;
}

export interface MonthlyPlan {
  id: string;
  year: number;
  month: number;
  employeePn: string;
  managerPn: string;
  state: 'draft' | 'submitted' | 'approved';
  items: PlanItem[];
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
  | 'child_outside_plan'
  | 'visits_lt_plan';

export interface Deviation {
  id: string;
  year: number;
  month: number;
  employeePn: string;
  childPn: string;
  programCode: string;
  funderCode: string;
  statusCode: string;
  kind: DeviationKind;
  planVisits: number;
  reportVisits: number;
  tariffPrice: number;
  reportPrice: number;
  state: 'pending' | 'approved' | 'rejected';
  resolutionNote: string;
  required: boolean;
}

export interface PayrollEntry {
  id: string;
  year: number;
  month: number;
  employeePn: string;
  gross: number;
  pension: number;
  incomeTax: number;
  net: number;
  manual: boolean;
  comment: string;
}

export interface MonthClosing {
  year: number;
  month: number;
  closed: boolean;
  closedAt?: string;
  closedBy?: string;
}

export interface AuditEntry {
  id: string;
  actorPn: string;
  action: string;
  entity: string;
  entityId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface Notification {
  id: string;
  recipientPn: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}
