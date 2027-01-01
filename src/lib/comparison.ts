import type { Deviation, DeviationKind, PlanLine, Report, ReportItem, Tariff } from '../types';

const base = (x: { childPn: string; programCode: string; funderCode: string }) =>
  [x.childPn, x.programCode, x.funderCode].join('|');

/**
 * გეგმის შესაბამისი სტრიქონი: ბავშვი + პროგრამა + დამფინანსებელი + ხანგრძლივობა.
 * თუ რეპორტის სტრიქონს ხანგრძლივობა არ აქვს (ტარიფში არ წერია), გამოიყენება ერთადერთი შესაბამისი სტრიქონი.
 */
export function findPlanLine(lines: PlanLine[], item: Pick<ReportItem, 'childPn' | 'programCode' | 'funderCode' | 'visitTime'>): PlanLine | undefined {
  const candidates = lines.filter(l => base(l) === base(item));
  if (item.visitTime) return candidates.find(l => l.visitTime === item.visitTime);
  return candidates.length === 1 ? candidates[0] : undefined;
}

const tariffKey = (t: Tariff) => [t.personalNumber, t.programCode, t.funderCode, t.statusCode].join('|');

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

/** ერთ ბავშვზე ყველა სპეციალისტის ვიზიტი ჯამდება და ისე დარდება გეგმას. დრაფტი არ მონაწილეობს. */
export function compareMonth(year: number, month: number, reports: Report[], lines: PlanLine[], versions: Tariff[], newId: () => string): Deviation[] {
  const tariffs = tariffsForMonth(versions, year, month);
  const rows = reports
    .filter(r => r.year === year && r.month === month && r.state !== 'draft')
    .flatMap(r => r.items.map(item => ({ employeePn: r.employeePn, item, line: findPlanLine(lines, item) })));

  const totals = new Map<string, number>();
  for (const { item, line } of rows) if (line) totals.set(line.id, (totals.get(line.id) ?? 0) + item.visits);

  return rows.flatMap(({ employeePn, item, line }) => {
    const tariffPrice = tariffs.find(t =>
      t.personalNumber === employeePn && t.programCode === item.programCode &&
      t.funderCode === item.funderCode && t.statusCode === item.statusCode)?.price ?? 0;
    const make = (kind: DeviationKind, reportVisits: number, required = true): Deviation => ({
      id: newId(), year, month, employeePn, childPn: item.childPn, programCode: item.programCode,
      funderCode: item.funderCode, statusCode: item.statusCode, kind, planVisits: line?.visits ?? 0,
      reportVisits, tariffPrice, reportPrice: item.price, state: 'pending', resolutionNote: '', required,
    });
    const found: Deviation[] = [];
    if (!line) found.push(make('child_outside_plan', item.visits));
    else {
      const total = totals.get(line.id) ?? 0;
      if (total > line.visits) found.push(make('visits_gt_plan', total));
      else if (total < line.visits) found.push(make('visits_lt_plan', total, false));
    }
    if (item.overridePrice && item.price !== tariffPrice) found.push(make('price_differs', item.visits));
    return found;
  });
}
