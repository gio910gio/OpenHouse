import { useT } from '../i18n';
import { Select } from './primitives';

/** 2024-დან მომავალ წლამდე. */
export const YEARS = Array.from({ length: new Date().getFullYear() + 2 - 2024 }, (_, i) => 2024 + i);

export function MonthPicker({ year, month, setYear, setMonth }: { year: number; month: number; setYear: (y: number) => void; setMonth: (m: number) => void }) {
  const t = useT();
  return (
    <div className="flex items-center gap-2">
      <Select value={year} onChange={e => setYear(+e.target.value)}>
        {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
      </Select>
      <Select value={month} onChange={e => setMonth(+e.target.value)}>
        {Array.from({ length: 12 }, (_, i) => i + 1).map(m => <option key={m} value={m}>{t('month')} {m}</option>)}
      </Select>
    </div>
  );
}
