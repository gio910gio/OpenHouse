import type { BonusOrder, Payer } from '../types';

export const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** ორგანიზაცია, რომელიც ხელფასს იხდის */
export const PAYER_NAME: Record<Payer, string> = { open_house: 'ღია სახლი', kiladze: 'ნინო კილაძე' };
export const PAYERS: Payer[] = ['open_house', 'kiladze'];

const PENSION = 0.02;
const INCOME_TAX = 0.2;

/** საპენსიო 2% მხოლოდ ჩართულ თანამშრომელს; საშემოსავლო 20% საპენსიოს გამოკლების შემდეგ. */
export function payrollTaxes(gross: number, pensionEnrolled: boolean) {
  const pension = pensionEnrolled ? money(gross * PENSION) : 0;
  const incomeTax = money((gross - pension) * INCOME_TAX);
  return { pension, incomeTax, net: money(gross - pension - incomeTax) };
}

/** ბონუსის დარიცხული თანხა. „ხელზე“ რეჟიმში გადასახადები ზემოდან ემატება, რომ თანამშრომელმა ზუსტად ჩაწერილი მიიღოს. */
export function bonusGross(amount: number, mode: BonusOrder['taxMode'], pensionEnrolled: boolean): number {
  if (mode === 'gross') return money(amount);
  return money(amount / ((pensionEnrolled ? 1 - PENSION : 1) * (1 - INCOME_TAX)));
}
