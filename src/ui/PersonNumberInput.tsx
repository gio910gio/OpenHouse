import { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import * as api from '../lib/api';
import { errorText } from '../lib/common';
import { Input } from './primitives';

const isGeorgianPn = (pn: string) => /^\d{11}$/.test(pn);

/**
 * პირადი ნომრის ველი: 11 ციფრის ჩაწერისას სახელს და გვარს RS.GE-ს რეესტრში თვითონ პოულობს.
 * foreign: 'never' — მხოლოდ 11 ციფრი; 'allowed' — ან უცხო დოკუმენტი; 'only' — მხოლოდ უცხო დოკუმენტი, ძებნის გარეშე.
 */
export function PersonNumberInput({ value, onChange, onFound, foreign = 'never', label = 'პირადი ნომერი' }: {
  value: string;
  onChange: (value: string) => void;
  onFound: (person: { firstName: string; lastName: string }) => void;
  foreign?: 'never' | 'allowed' | 'only';
  label?: string;
}) {
  const [state, setState] = useState<{ kind: 'loading' | 'found' | 'problem'; text: string } | null>(null);
  const request = useRef(0);
  const typed = useRef(false); // გახსნისას არსებულ ნომერზე ძებნა არ იწყება
  const found = useRef(onFound);
  found.current = onFound;
  const canLookup = foreign !== 'only' && isGeorgianPn(value);

  const lookup = async (pn: string) => {
    const id = ++request.current;
    setState({ kind: 'loading', text: 'მიმდინარეობს RS.GE რეესტრში ძებნა...' });
    try {
      const person = await api.lookupPersonByPersonalNumber(pn);
      if (request.current !== id) return;
      if (!person.found || (!person.firstName && !person.lastName)) {
        setState({ kind: 'problem', text: 'პირი ვერ მოიძებნა. შეამოწმეთ ნომერი ან სახელი ხელით ჩაწერეთ.' });
        return;
      }
      found.current(person);
      setState({ kind: 'found', text: 'სახელი მოიძებნა. საჭიროებისას შეასწორეთ.' });
    } catch (e) {
      if (request.current === id) setState({ kind: 'problem', text: `${errorText(e)}. სახელი ხელით ჩაწერეთ.` });
    }
  };

  useEffect(() => {
    request.current += 1;
    setState(null);
    if (!typed.current || !canLookup) return;
    const timer = window.setTimeout(() => { void lookup(value); }, 450);
    return () => window.clearTimeout(timer);
  }, [value, canLookup]);
  useEffect(() => () => { request.current += 1; }, []);

  const clean = (text: string) => foreign === 'never' ? text.replace(/\D/g, '').slice(0, 11) : text.replace(/[^A-Za-z0-9-]/g, '').slice(0, 20);

  return (
    <div>
      <div className="relative">
        <Input value={value} aria-label={label} className="w-full pr-11" inputMode={foreign === 'never' ? 'numeric' : 'text'}
          placeholder={foreign === 'only' ? 'მაგ: FR-2018-1234' : '11 ციფრი'}
          onChange={e => { typed.current = true; onChange(clean(e.target.value)); }} />
        {foreign !== 'only' && (
          <button type="button" title="RS.GE რეესტრში ხელახლა ძებნა" aria-label="RS.GE რეესტრში ხელახლა ძებნა"
            onClick={() => { void lookup(value); }} disabled={state?.kind === 'loading' || !canLookup}
            className="absolute inset-y-0 right-1 my-auto inline-flex h-8 w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-40">
            {state?.kind === 'loading' ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
          </button>
        )}
      </div>
      {state && <div className={`mt-1.5 text-xs ${state.kind === 'found' ? 'text-emerald-700' : state.kind === 'loading' ? 'text-slate-500' : 'text-red-600'}`}>{state.text}</div>}
    </div>
  );
}
