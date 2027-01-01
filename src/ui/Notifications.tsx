import { useCallback, useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import * as api from '../lib/api';
import type { AppNotification } from '../types';
import { formatDateTime } from '../lib/common';

/** შეტყობინებები სათაურის ზოლში. ახლდება გვერდზე დაბრუნებისას და 2 წუთში ერთხელ. */
export function Notifications() {
  const [list, setList] = useState<AppNotification[]>([]);
  const [open, setOpen] = useState(false);
  const load = useCallback(() => { api.getNotifications().then(setList).catch(() => undefined); }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 120_000);
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  const unread = list.filter(n => !n.read);
  const close = () => {
    setOpen(false);
    if (!unread.length) return;
    // რაც უკვე ნახა, წაკითხულია
    setList(items => items.map(n => ({ ...n, read: true })));
    api.markNotificationsRead(unread.map(n => n.id)).catch(load);
  };

  return (
    <div className="relative">
      <button type="button" aria-label={unread.length ? `შეტყობინებები: ${unread.length} ახალი` : 'შეტყობინებები'} onClick={() => (open ? close() : (setOpen(true), load()))}
        className="relative rounded-full p-2 text-slate-700 transition hover:bg-slate-100">
        <Bell size={22} />
        {unread.length > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-bold text-white">{unread.length}</span>}
      </button>
      {open && (
        <>
          <button type="button" aria-label="შეტყობინებების დახურვა" className="fixed inset-0 cursor-default" onClick={close} />
          <div role="dialog" aria-label="შეტყობინებები" className="fixed inset-x-4 top-20 z-10 max-h-[70vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-3 sm:w-80">
            {list.length === 0 ? <p className="p-4 text-sm text-slate-500">შეტყობინება არ არის</p> : (
              <ul className="divide-y divide-slate-100">
                {list.map(n => (
                  <li key={n.id} className={`p-4 ${n.read ? '' : 'bg-blue-50'}`}>
                    <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                    <p className="mt-0.5 text-sm text-slate-700">{n.body}</p>
                    <p className="mt-1 text-xs text-slate-500">{formatDateTime(n.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
