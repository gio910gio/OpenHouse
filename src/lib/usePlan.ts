import { useCallback, useEffect, useState } from 'react';
import type { PlanLine } from '../types';
import * as api from './api';

/** ერთი თვის გეგმა ბაზიდან. */
export function usePlan(year: number, month: number) {
  const [lines, setLines] = useState<PlanLine[]>([]);
  const [closed, setClosed] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(v => v + 1), []);

  useEffect(() => {
    let alive = true;
    setStatus('loading');
    Promise.all([api.getPlanLines(year, month), api.isMonthClosed(year, month)])
      .then(([nextLines, nextClosed]) => {
        if (!alive) return;
        setLines(nextLines);
        setClosed(nextClosed);
        setStatus('ready');
      })
      .catch(() => { if (alive) { setLines([]); setStatus('error'); } });
    return () => { alive = false; };
  }, [year, month, version]);

  return { lines, closed, status, reload };
}
