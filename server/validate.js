import { HttpError } from './http.js';

// Each helper throws a 400 error that names the field. Messages are plain English.
const bad = (field, message) => {
  throw new HttpError(400, 'validation_failed', message, { field });
};

export function text(v, field, { min = 0, max = 500, required = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) bad(field, `${field} is required.`);
    return '';
  }
  if (typeof v !== 'string') bad(field, `${field} must be text.`);
  const s = v.trim();
  if (s.length < min) bad(field, `${field} is too short.`);
  if (s.length > max) bad(field, `${field} is too long (max ${max} characters).`);
  return s;
}

export function int(v, field, { min = -Infinity, max = Infinity, required = true, def = 0 } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) bad(field, `${field} is required.`);
    return def;
  }
  const n = typeof v === 'string' && /^-?\d+$/.test(v.trim()) ? Number(v) : v;
  if (!Number.isInteger(n)) bad(field, `${field} must be a whole number.`);
  if (n < min || n > max) bad(field, `${field} must be between ${min} and ${max}.`);
  return n;
}

export function bool(v, def = false) {
  if (v === undefined || v === null) return def;
  return v === true || v === 'true' || v === 1 || v === '1';
}

export function oneOf(v, field, list, { required = true, def = null } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) bad(field, `${field} is required.`);
    return def;
  }
  if (!list.includes(v)) bad(field, `${field} is not a valid choice.`);
  return v;
}

export function email(v, field = 'email', { required = true } = {}) {
  const s = text(v, field, { max: 190, required });
  if (!s) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) bad(field, 'Enter a valid email address.');
  return s.toLowerCase();
}

export function slug(v, field = 'slug') {
  const s = text(v, field, { max: 120 }).toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)) bad(field, 'Use lowercase letters, numbers and dashes only.');
  return s;
}

export function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100) || 'item';
}

export function password(v, field = 'password') {
  if (typeof v !== 'string' || v.length < 10) bad(field, 'Password must be at least 10 characters.');
  if (v.length > 200) bad(field, 'Password is too long.');
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) bad(field, 'Password must include a letter and a number.');
  return v;
}

export function array(v, field, { max = 200 } = {}) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) bad(field, `${field} must be a list.`);
  if (v.length > max) bad(field, `${field} has too many items.`);
  return v;
}

export function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function body(req) {
  if (!isPlainObject(req.body)) return {};
  return req.body;
}
