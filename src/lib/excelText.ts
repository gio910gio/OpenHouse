import type { RefItem } from '../types';

export interface ExcelError { row: number; column: string; message: string }

export const text = (v: unknown) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim();
export const norm = (v: unknown) => text(v).toLowerCase();

export const sameName = (a: string, b: string) => {
  const words = (s: string) => norm(s).split(' ').sort().join(' ');
  return words(a) === words(b);
};

export function findRef(list: RefItem[], value: unknown): RefItem | undefined {
  const v = norm(value);
  return list.find(x => norm(x.name) === v || norm(x.code) === v);
}
