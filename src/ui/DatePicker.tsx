import { useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';

const MONTHS = ['იან', 'თებ', 'მარ', 'აპრ', 'მაი', 'ივნ', 'ივლ', 'აგვ', 'სექ', 'ოქტ', 'ნოე', 'დეკ'];
export const MONTHS_FULL = ['იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი', 'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'];
const WEEKDAYS = ['ორშ', 'სამ', 'ოთხ', 'ხუთ', 'პარ', 'შაბ', 'კვი'];

function parseIsoDate(value?: string | null): Date | null {
  if (!value) return null;
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDateKa(value?: string | null): string {
  const date = parseIsoDate(value);
  if (!date) return '—';
  return `${String(date.getDate()).padStart(2, '0')} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

export function DatePicker({
  value,
  onChange,
  disabled = false,
  placeholder = 'აირჩიეთ თარიღი',
}: {
  value?: string | null;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const selected = parseIsoDate(value);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => selected ?? new Date());
  const days = useMemo(() => {
    const first = new Date(view.getFullYear(), view.getMonth(), 1);
    const start = new Date(first);
    const mondayOffset = (first.getDay() + 6) % 7;
    start.setDate(first.getDate() - mondayOffset);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [view]);

  const moveMonth = (delta: number) => {
    setView(prev => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => { setView(selected ?? new Date()); setOpen(prev => !prev); }}
        className="w-full min-w-44 inline-flex items-center justify-between gap-3 px-3 py-2 border border-slate-300 rounded-md bg-white text-sm text-slate-900 shadow-sm hover:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed"
      >
        <span>{selected ? formatDateKa(value) : placeholder}</span>
        <Calendar size={16} className="text-slate-500" />
      </button>

      {open && (
        <div className="absolute left-0 top-[calc(100%+0.5rem)] z-[70] w-80 rounded-lg border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-3">
            <button type="button" className="p-2 rounded-md hover:bg-slate-100" onClick={() => moveMonth(-1)}>
              <ChevronLeft size={18} />
            </button>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              {MONTHS_FULL[view.getMonth()]}
              <select aria-label="წელი" value={view.getFullYear()} onChange={e => setView(new Date(+e.target.value, view.getMonth(), 1))} className="rounded border border-slate-200 bg-white px-1 py-0.5">
                {Array.from({ length: new Date().getFullYear() + 3 - 1940 }, (_, i) => new Date().getFullYear() + 2 - i).map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            <button type="button" className="p-2 rounded-md hover:bg-slate-100" onClick={() => moveMonth(1)}>
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 px-3 pt-3 text-center text-[11px] font-medium text-slate-500">
            {WEEKDAYS.map(day => <div key={day}>{day}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-1 p-3">
            {days.map(day => {
              const iso = toIsoDate(day);
              const isSelected = value === iso;
              const isMuted = day.getMonth() !== view.getMonth();
              const isToday = iso === toIsoDate(new Date());
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => { onChange(iso); setOpen(false); }}
                  className={[
                    'h-9 rounded-md text-sm transition-colors',
                    isSelected ? 'bg-teal-700 text-white font-semibold shadow-sm' : '',
                    !isSelected && isToday ? 'border border-teal-600 text-teal-700 font-semibold' : '',
                    !isSelected && !isToday ? 'hover:bg-slate-100' : '',
                    isMuted && !isSelected ? 'text-slate-400' : 'text-slate-900',
                  ].join(' ')}
                >
                  {day.getDate()}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 px-3 py-3">
            <button type="button" className="text-sm font-medium text-slate-600 hover:text-slate-900" onClick={() => { onChange(''); setOpen(false); }}>გასუფთავება</button>
            <button type="button" className="text-sm font-medium text-teal-700 hover:text-teal-900" onClick={() => { const today = new Date(); setView(today); onChange(toIsoDate(today)); setOpen(false); }}>დღეს</button>
          </div>
        </div>
      )}
    </div>
  );
}
