import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';

export type Toast = { kind: 'ok' | 'err'; text: string } | null;

export function ToastBar({ toast }: { toast: Toast }) {
  if (!toast) return null;
  const cls = toast.kind === 'ok' ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'bg-red-50 border-red-300 text-red-800';
  return <div role="status" className={`fixed bottom-4 right-4 z-[60] max-w-md px-4 py-2 rounded-md border text-sm shadow-lg ${cls}`}>{toast.text}</div>;
}

export function useToast() {
  const [toast, setToast] = useState<Toast>(null);
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const notify = (kind: 'ok' | 'err', text: string) => {
    window.clearTimeout(timer.current);
    setToast({ kind, text });
    timer.current = window.setTimeout(() => setToast(null), kind === 'ok' ? 3500 : 7000);
  };
  return { toast, notify };
}

export function useActor() {
  const { currentUserPn, previewRole } = useStore();
  return { pn: currentUserPn ?? '', role: previewRole };
}

export function Modal({ title, children, onClose, wide = false }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean | 'full' }) {
  return (
    // mousedown და არა click: ველში ტექსტის მონიშვნისას ფანჯარა აღარ იკეტება
    <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label={title} className={`bg-white rounded-lg shadow-xl w-full max-h-[92vh] overflow-y-auto ${wide === 'full' ? 'max-w-5xl' : wide ? 'max-w-2xl' : 'max-w-lg'}`}>
        <div className="p-5 border-b font-medium text-slate-900">{title}</div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-slate-600 mb-1">{label}</label>
      {children}
    </div>
  );
}

/** ეტაპი, რომლის შედეგიც ბაზაში ჯერ არ ინახება. */
export function NotSavedBanner() {
  return (
    <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      საცდელი ეკრანი: შედეგი ბაზაში ჯერ არ ინახება და გვერდის განახლებისას იშლება.
    </div>
  );
}
