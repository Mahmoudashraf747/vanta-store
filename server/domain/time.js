export const nowIso = () => new Date().toISOString();

export const addDays = (days, from = new Date()) => new Date(from.getTime() + days * 86400000).toISOString();

export const dateOnly = (iso) => (iso ? String(iso).slice(0, 10) : null);

export function isInt(v) {
  return typeof v === 'number' && Number.isInteger(v);
}
