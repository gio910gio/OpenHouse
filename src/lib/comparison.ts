import type { PlanLine, Report, ReportItem, Tariff } from '../types';

const base = (x: { childPn: string; funderCode: string }) => `${x.childPn}|${x.funderCode}`;

/**
 * წარდგენილის შესაბამისი სტრიქონი: ბავშვი + დამფინანსებელი + ხანგრძლივობა (პროგრამა წარდგენილში არ წერია).
 * თუ რეპორტის სტრიქონს ხანგრძლივობა არ აქვს (ტარიფში არ წერია), გამოიყენება ერთადერთი შესაბამისი სტრიქონი.
 */
export function findPlanLine(lines: PlanLine[], item: Pick<ReportItem, 'childPn' | 'funderCode' | 'visitTime'>): PlanLine | undefined {
  const candidates = lines.filter(l => base(l) === base(item));
  if (item.visitTime) return candidates.find(l => l.visitTime === item.visitTime);
  return candidates.length === 1 ? candidates[0] : undefined;
}

/** ამ დამფინანსებელსა და დროზე თვის სია საერთოდ არსებობს? თუ არა, შესადარებელი არაფერია. */
export const hasPlanList = (lines: PlanLine[], x: Pick<ReportItem, 'funderCode' | 'visitTime'>) =>
  lines.some(l => l.funderCode === x.funderCode && (!x.visitTime || l.visitTime === x.visitTime));

const tariffKey = (t: Tariff) => [t.personalNumber, t.programCode, t.funderCode, t.statusCode, t.visitTime ?? ''].join('|');

/** კონკრეტულ თვეში მოქმედი ტარიფები: ტარიფი მოქმედებს იმ თვიდან, რომელშიც ხვდება valid_from. */
export function tariffsForMonth(versions: Tariff[], year: number, month: number): Tariff[] {
  const target = `${year}-${String(month).padStart(2, '0')}`;
  const best = new Map<string, Tariff>();
  for (const t of versions) {
    const from = t.validFrom ?? '';
    if (from.slice(0, 7) > target || (t.validTo && t.validTo <= from)) continue;
    const current = best.get(tariffKey(t));
    if (!current || from > (current.validFrom ?? '')) best.set(tariffKey(t), t);
  }
  return [...best.values()];
}

/** თვის ტარიფებიდან შესაბამისი. ტარიფი, რომელშიც დრო არ წერია, ნებისმიერ დროს ერგება; ზუსტი დრო უპირატესია. */
export function findTariff(list: Tariff[], pn: string, x: Pick<ReportItem, 'programCode' | 'funderCode' | 'statusCode' | 'visitTime'>): Tariff | undefined {
  const same = list.filter(t => t.personalNumber === pn && t.programCode === x.programCode && t.funderCode === x.funderCode && t.statusCode === x.statusCode);
  if (!x.visitTime) return same.length === 1 ? same[0] : same.find(t => !t.visitTime);
  return same.find(t => t.visitTime === x.visitTime) ?? same.find(t => !t.visitTime);
}

export interface ComparisonRow {
  key: string;
  childPn: string;
  /** რეპორტებში ნახსენები პროგრამები. */
  programCodes: string[];
  funderCode: string;
  visitTime: string | null;
  /** null — ამ დამფინანსებელსა და დროზე სია ჯერ არ არის; 0 — სია არის, ბავშვი მასში არ წერია. */
  planned: number | null;
  reported: number;
  bySpecialist: { employeePn: string; visits: number }[];
}

/** რომელ სტრიქონს ეკუთვნის რეპორტის ჩანაწერი ან აცდენა. */
export const comparisonKey = (lines: PlanLine[], x: Pick<ReportItem, 'childPn' | 'funderCode' | 'visitTime'>) =>
  findPlanLine(lines, x)?.id ?? `${base(x)}|${x.visitTime ?? ''}`;

/** წარდგენილი და რეპორტები ერთად: ერთ ბავშვზე ყველა სპეციალისტის ვიზიტი ჯამდება. დრაფტი არ მონაწილეობს. */
export function compareMonth(year: number, month: number, reports: Report[], lines: PlanLine[]): ComparisonRow[] {
  const rows = new Map<string, ComparisonRow>(lines.map(l => [l.id, {
    key: l.id, childPn: l.childPn, programCodes: [], funderCode: l.funderCode, visitTime: l.visitTime,
    planned: l.visits, reported: 0, bySpecialist: [],
  }]));
  for (const report of reports) {
    if (report.year !== year || report.month !== month || report.state === 'draft') continue;
    for (const item of report.items) {
      const key = comparisonKey(lines, item);
      const row: ComparisonRow = rows.get(key) ?? {
        key, childPn: item.childPn, programCodes: [], funderCode: item.funderCode, visitTime: item.visitTime ?? null,
        planned: hasPlanList(lines, item) ? 0 : null, reported: 0, bySpecialist: [],
      };
      rows.set(key, row);
      row.reported += item.visits;
      if (!row.programCodes.includes(item.programCode)) row.programCodes.push(item.programCode);
      const own = row.bySpecialist.find(x => x.employeePn === report.employeePn);
      if (own) own.visits += item.visits; else row.bySpecialist.push({ employeePn: report.employeePn, visits: item.visits });
    }
  }
  return [...rows.values()];
}
