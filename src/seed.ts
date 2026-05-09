import type {
  Employee, Child, RefItem, Tariff, MonthlyPlan, Report, PayrollEntry,
  Deviation, AuditEntry, Notification, MonthClosing
} from './types';

export const seedEmployees: Employee[] = [
  { id: 'e1', personalNumber: '11111111111', fullName: 'ნინო ადმინი', role: 'admin', active: true, mustChangePassword: false },
  { id: 'e2', personalNumber: '22222222222', fullName: 'გიორგი ადმინისტრატორი', role: 'administrator', active: true, mustChangePassword: false },
  { id: 'e3', personalNumber: '33333333333', fullName: 'თამარ დირექტორი', role: 'director', active: true, mustChangePassword: false },
  { id: 'e4', personalNumber: '44444444444', fullName: 'დავით მენეჯერი', role: 'manager', active: true, mustChangePassword: false },
  { id: 'e5', personalNumber: '55555555555', fullName: 'მარიამ სპეციალისტი', role: 'specialist', managerPn: '44444444444', active: true, mustChangePassword: false },
  { id: 'e6', personalNumber: '66666666666', fullName: 'ლუკა სპეციალისტი', role: 'specialist', managerPn: '44444444444', active: true, mustChangePassword: true },
];

export const seedChildren: Child[] = [
  { id: 'c1', personalNumber: '01010101010', fullName: 'ანა ბერიძე', birthDate: '2018-03-12', active: true },
  { id: 'c2', personalNumber: '02020202020', fullName: 'ნიკა კვარაცხელია', birthDate: '2017-07-21', active: true },
  { id: 'c3', personalNumber: '03030303030', fullName: 'სალომე ჯავახიშვილი', birthDate: '2019-01-05', active: true },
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
