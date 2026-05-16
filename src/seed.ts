import type {
  Employee, Child, RefItem, Tariff, MonthlyPlan, Report, PayrollEntry,
  Deviation, AuditEntry, Notification, MonthClosing, EmployeeEmploymentPeriod
} from './types';

export const seedEmployees: Employee[] = [
  { id: 'e1', personalNumber: '11111111111', fullName: 'ნინო ადმინაძე',         firstName: 'ნინო',   lastName: 'ადმინაძე',        role: 'admin',         active: true, mustChangePassword: false },
  { id: 'e2', personalNumber: '22222222222', fullName: 'გიორგი ადმინისტრატორი', firstName: 'გიორგი', lastName: 'ადმინისტრატორი',  role: 'administrator', active: true, mustChangePassword: false },
  { id: 'e3', personalNumber: '33333333333', fullName: 'თამარ დირექტორი',       firstName: 'თამარ',  lastName: 'დირექტორი',       role: 'director',      active: true, mustChangePassword: false },
  { id: 'e4', personalNumber: '44444444444', fullName: 'დავით მენეჯერი',        firstName: 'დავით',  lastName: 'მენეჯერი',        role: 'manager',       active: true, mustChangePassword: false },
  { id: 'e5', personalNumber: '55555555555', fullName: 'მარიამ სპეციალისტი',    firstName: 'მარიამ', lastName: 'სპეციალისტი',     role: 'specialist',    managerPn: '44444444444', active: true, mustChangePassword: false },
  { id: 'e6', personalNumber: '66666666666', fullName: 'ლუკა სპეციალისტი',      firstName: 'ლუკა',   lastName: 'სპეციალისტი',     role: 'specialist',    managerPn: '44444444444', active: true, mustChangePassword: true  },
];

export const seedEmploymentPeriods: EmployeeEmploymentPeriod[] = [
  // ერთჯერადი ღია პერიოდები — უმეტესობა თანამშრომელი არ წასულა
  { id: 'ep_e1', employeeId: 'e1', startDate: '2024-01-15', endDate: null },
  { id: 'ep_e2', employeeId: 'e2', startDate: '2024-03-01', endDate: null },
  { id: 'ep_e3', employeeId: 'e3', startDate: '2024-02-01', endDate: null },
  { id: 'ep_e4', employeeId: 'e4', startDate: '2024-06-10', endDate: null },
  // e5 — წავიდა და დაბრუნდა; 2 პერიოდი ერთი employee_id-ით
  { id: 'ep_e5a', employeeId: 'e5', startDate: '2025-01-01', endDate: '2026-02-10', reason: 'პირადი მიზეზი', closedBy: '44444444444' },
  { id: 'ep_e5b', employeeId: 'e5', startDate: '2026-06-01', endDate: null },
  // e6 — ერთი ღია პერიოდი
  { id: 'ep_e6', employeeId: 'e6', startDate: '2025-09-05', endDate: null },
];

export const seedChildren: Child[] = [
  {
    id: 'c1', personalNumber: '01010101010',
    fullName: 'ანა ბერიძე', firstName: 'ანა', lastName: 'ბერიძე',
    birthDate: '2018-03-12',
    parentName: 'ნინო ბერიძე', phone: '+995 555 12 34 56',
    address: 'ქუთაისი, ჭავჭავაძის გამზ. 12',
    note: 'მგრძნობიარეა ხმაურზე',
    lastVisitDate: '2026-05-10', isForeigner: false,
    computedStatus: 'active', active: true,
  },
  {
    id: 'c2', personalNumber: '02020202020',
    fullName: 'ნიკა კვარაცხელია', firstName: 'ნიკა', lastName: 'კვარაცხელია',
    birthDate: '2017-07-21',
    parentName: 'გიორგი კვარაცხელია', phone: '+995 593 88 77 66',
    address: 'ქუთაისი, რუსთაველის გამზ. 45/2',
    note: '',
    lastVisitDate: '2026-05-12', isForeigner: false,
    computedStatus: 'active', active: true,
  },
  {
    id: 'c3', personalNumber: '03030303030',
    fullName: 'სალომე ჯავახიშვილი', firstName: 'სალომე', lastName: 'ჯავახიშვილი',
    birthDate: '2019-01-05',
    parentName: 'თამარ ჯავახიშვილი', phone: '+995 577 11 22 33',
    address: 'ქუთაისი, ფალიაშვილის ქ. 8',
    note: 'სიარულის შეფერხება',
    lastVisitDate: '2026-04-02', isForeigner: false, // > 30 days — highlight
    computedStatus: 'active', active: true,
  },
  {
    id: 'c4', personalNumber: '04040404040',
    fullName: 'ლუკა გელაშვილი', firstName: 'ლუკა', lastName: 'გელაშვილი',
    birthDate: '2016-11-18',
    parentName: 'მარიამ გელაშვილი', phone: '+995 595 44 55 66',
    address: 'ქუთაისი, ნიკეას ქ. 22',
    note: 'ABA კურსი დაასრულა',
    lastVisitDate: '2025-12-15', isForeigner: false,
    computedStatus: 'inactive', active: false,
  },
  {
    id: 'c5', personalNumber: 'FR-2018-7741',
    fullName: 'Léa Dubois', firstName: 'Léa', lastName: 'Dubois',
    birthDate: '2018-08-30',
    parentName: 'Marc Dubois', phone: '+995 558 99 00 11',
    address: 'Kutaisi, Tabukashvili str. 3',
    note: 'French citizen, English-speaking family',
    lastVisitDate: '2026-05-08', isForeigner: true,
    computedStatus: 'active', active: true,
  },
  {
    id: 'c6', personalNumber: '06060606060',
    fullName: 'დემეტრე კოხრეიძე', firstName: 'დემეტრე', lastName: 'კოხრეიძე',
    birthDate: '2014-02-09',
    parentName: 'ლევან კოხრეიძე', phone: '+995 599 22 11 00',
    address: '',
    note: 'მშობელმა მოითხოვა შეჩერება',
    lastVisitDate: null, isForeigner: false,
    computedStatus: 'closed', active: false,
  },
];

export const seedPrograms: RefItem[] = [
  { id: 'p1', code: 'ABA', name: 'ABA თერაპია', state: 'active' },
  { id: 'p2', code: 'SPEECH', name: 'მეტყველების თერაპია', state: 'active' },
  { id: 'p3', code: 'OT', name: 'ოკუპაციური თერაპია', state: 'active' },
];
export const seedFunders: RefItem[] = [
  { id: 'f1', code: 'STATE', name: 'სახელმწიფო', state: 'active' },
  { id: 'f2', code: 'MUNIC', name: 'მუნიციპალიტეტი', state: 'active' },
  { id: 'f3', code: 'PRIVATE', name: 'კერძო', state: 'active' },
];
export const seedStatuses: RefItem[] = [
  { id: 's1', code: 'NEW', name: 'ახალი', state: 'active' },
  { id: 's2', code: 'ACTIVE', name: 'აქტიური', state: 'active' },
];

export const seedTariffs: Tariff[] = [
  { id: 't1', personalNumber: '55555555555', programCode: 'ABA', funderCode: 'STATE', statusCode: 'ACTIVE', price: 40, active: true },
  { id: 't2', personalNumber: '55555555555', programCode: 'SPEECH', funderCode: 'STATE', statusCode: 'ACTIVE', price: 35, active: true },
  { id: 't3', personalNumber: '66666666666', programCode: 'OT', funderCode: 'MUNIC', statusCode: 'ACTIVE', price: 45, active: true },
  { id: 't4', personalNumber: '66666666666', programCode: 'ABA', funderCode: 'PRIVATE', statusCode: 'NEW', price: 60, active: true },
];

const now = new Date();
const Y = now.getFullYear();
const M = now.getMonth() + 1;

export const seedPlans: MonthlyPlan[] = [
  {
    id: 'pl1', year: Y, month: M, employeePn: '55555555555', managerPn: '44444444444', state: 'approved',
    items: [
      { id: 'pi1', planId: 'pl1', childPn: '01010101010', programCode: 'ABA', funderCode: 'STATE', statusCode: 'ACTIVE', visits: 10, price: 40 },
      { id: 'pi2', planId: 'pl1', childPn: '02020202020', programCode: 'SPEECH', funderCode: 'STATE', statusCode: 'ACTIVE', visits: 8, price: 35 },
    ],
  },
  {
    id: 'pl2', year: Y, month: M, employeePn: '66666666666', managerPn: '44444444444', state: 'approved',
    items: [
      { id: 'pi3', planId: 'pl2', childPn: '01010101010', programCode: 'OT', funderCode: 'MUNIC', statusCode: 'ACTIVE', visits: 6, price: 45 },
    ],
  },
];

export const seedReports: Report[] = [
  {
    id: 'r1', year: Y, month: M, employeePn: '55555555555', state: 'submitted',
    items: [
      { id: 'ri1', reportId: 'r1', childPn: '01010101010', programCode: 'ABA', funderCode: 'STATE', statusCode: 'ACTIVE', visits: 12, price: 40, overridePrice: false, correctionMode: false },
      { id: 'ri2', reportId: 'r1', childPn: '02020202020', programCode: 'SPEECH', funderCode: 'STATE', statusCode: 'ACTIVE', visits: 8, price: 38, overridePrice: true, correctionMode: false },
      { id: 'ri3', reportId: 'r1', childPn: '03030303030', programCode: 'ABA', funderCode: 'STATE', statusCode: 'ACTIVE', visits: 3, price: 40, overridePrice: false, correctionMode: false },
    ],
  },
];

export const seedDeviations: Deviation[] = [];
export const seedPayroll: PayrollEntry[] = [];
export const seedClosings: MonthClosing[] = [];
export const seedAudit: AuditEntry[] = [
  { id: 'a1', actorPn: '44444444444', action: 'plan_approved', entity: 'monthly_plan', entityId: 'pl1', details: {}, createdAt: new Date().toISOString() },
];
export const seedNotifications: Notification[] = [
  { id: 'n1', recipientPn: '44444444444', title: 'ახალი რეპორტი', body: 'მარიამ სპეციალისტმა წარმოადგინა თვის რეპორტი', read: false, createdAt: new Date().toISOString() },
];
