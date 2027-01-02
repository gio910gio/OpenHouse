import { useEffect, useState } from 'react';
import { useStore } from '../store';
import type { Report } from '../types';
import * as api from './api';
import { errorText } from './common';
import { bonusGross, money, payrollTaxes } from './pay';

/** null — ამ მომხმარებელს ამის ნახვის უფლება არ აქვს (ან თვის დახურვამდე ჯერ არ ეჩვენება). */
export interface ReportMoney { visits: number; fixed: number | null; earned: number; bonus: number | null; addition: number; gross: number | null; net: number | null }

/** რეპორტის თანხები: დახურულ თვეში შენახული ხელფასიდან, ღიაში — რეპორტში ჩაწერილით. version-ის შეცვლა თავიდან კითხულობს. */
export function useReportMoney(version: unknown) {
  const { employees, previewRole } = useStore();
  const [inputs, setInputs] = useState<api.PayrollInputs | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    api.getPayrollInputs().then(x => { if (alive) { setInputs(x); setError(''); } }).catch(e => { if (alive) setError(errorText(e)); });
    return () => { alive = false; };
  }, [version]);

  const moneyOf = (r: Report): ReportMoney => {
    const visits = r.items.reduce((sum, i) => sum + Number(i.visits || 0), 0);
    const earned = money(r.items.reduce((sum, i) => sum + Number(i.visits || 0) * Number(i.price || 0), 0));
    const employee = employees.find(e => e.personalNumber === r.employeePn);
    const nothing = { visits, earned, fixed: null, bonus: null, addition: 0, gross: null, net: null };
    if (!inputs || !employee) return nothing;
    // ორი ორგანიზაციიდან ორი ჩანაწერია
    const saved = inputs.saved.filter(x => x.year === r.year && x.month === r.month && x.employeePn === r.employeePn);
    const sum = (key: 'earned' | 'fixed' | 'bonus' | 'addition' | 'gross' | 'net') => money(saved.reduce((all, x) => all + x[key], 0));
    if (saved.length) return { visits, earned: sum('earned'), fixed: sum('fixed'), bonus: sum('bonus'), addition: sum('addition'), gross: sum('gross'), net: sum('net') };

    const mine = (x: { employeeId: string; year: number; month: number }) => x.employeeId === employee.id && x.year === r.year && x.month === r.month;
    const bonus = previewRole === 'specialist' && !inputs.closed.has(`${r.year}-${r.month}`) ? null
      : money(inputs.bonuses.filter(mine).reduce((sum, b) => sum + bonusGross(b.amount, b.taxMode, !!employee.pensionEnrolled), 0));
    // ფიქსირებულს მენეჯერი ვერ ხედავს, ამიტომ ჯამიც არ ითვლება
    if (previewRole === 'manager') return { ...nothing, bonus };

    const first = `${r.year}-${String(r.month).padStart(2, '0')}-01`;
    const last = new Date(Date.UTC(r.year, r.month, 0)).toISOString().slice(0, 10);
    const version = inputs.fixed.filter(f => f.employeeId === employee.id && f.from <= last && (!f.to || f.to >= last)).sort((a, b) => b.from.localeCompare(a.from))[0];
    const fixed = employee.leaveDate && employee.leaveDate < first ? 0 : version?.amount ?? 0;
    const addition = money(inputs.additions.filter(mine).reduce((sum, a) => sum + a.amount, 0));
    const gross = money(fixed + earned + (bonus ?? 0) + addition);
    // გადასახადი თითო ორგანიზაციაში ცალკე ითვლება
    const other = money(r.items.filter(i => i.payer === 'kiladze').reduce((all, i) => all + Number(i.visits || 0) * Number(i.price || 0), 0));
    const net = (amount: number) => payrollTaxes(amount, !!employee.pensionEnrolled).net;
    return { visits, earned, fixed, bonus, addition, gross, net: money(net(money(gross - other)) + net(other)) };
  };
  return { moneyOf, ready: !!inputs, error };
}
