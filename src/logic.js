import { cairoToday } from './utils.js';

// منطق الحضور والتقويم (جمعات فقط)
export function fridays(start) {
  const out = [];
  let d = new Date(start + 'T00:00:00Z');
  if (isNaN(d)) return out;
  while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() + 1);
  const t = new Date();
  const today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  while (d.getTime() <= today && out.length < 300) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 7);
  }
  return out;
}
export const held = (cfg) => fridays(cfg.start).filter((d) => !cfg.off.includes(d));
export const marksOf = (att, d, c) => att[d + '_' + c]?.marks || {};
export const status = (att, d, it) => marksOf(att, d, it.cls)[it.id] || '';
export const isAttendanceDateRecorded = (record, date, today = cairoToday()) =>
  !!record && (date !== today || (record.closed === true && record.finalized === true));
export const className = (data, id) => data.classes[id]?.name || '';
export const isFixedClassName = (name) => {
  const normalized = String(name || '').normalize('NFKC').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[\u064B-\u065F\u0670\s]/g, '');
  return ['رابع', 'خامس', 'سادس'].some((stage) => normalized.includes(stage));
};
const classRank = (name) => {
  const normalized = name.normalize('NFKC').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
  if (normalized.includes('رابع')) return 0;
  if (normalized.includes('خامس')) return 1;
  if (normalized.includes('سادس')) return 2;
  return 3;
};
export const sortedClasses = (data) =>
  Object.keys(data.classes).sort((a, b) => {
    const nameA = data.classes[a].name || '';
    const nameB = data.classes[b].name || '';
    return classRank(nameA) - classRank(nameB) || nameA.localeCompare(nameB, 'ar');
  });

// تواريخ تتابع الغياب الحالي للشخص. الجمعة الحالية لا تُحسب قبل اعتماد كشفها.
export function currentMissDates(att, it, all) {
  const w = all.filter((d) => isAttendanceDateRecorded(att[d + '_' + it.cls], d));
  const dates = [];
  for (let i = w.length - 1; i >= 0; i--) {
    const value = status(att, w[i], it);
    if (value === 'a') { dates.push(w[i]); continue; }
    if (value === '') continue;
    break;
  }
  return dates;
}
export const missN = (att, it, all) => currentMissDates(att, it, all).length;

// قائمة الأسماء الموحدة: المخدومين + الخدام (حسابات وأسماء بدون حساب)
export function rosterItems(data, { cls = 'all', withServants = true } = {}) {
  const o = [];
  Object.entries(data.people).forEach(([id, p]) => {
    if (p.archived === true) return;
    const s = p.kind === 's';
    if ((cls !== 'all' && p.classId !== cls) || (s && !withServants)) return;
    const privateInfo = data.privatePeople?.[id] || {};
    o.push({ id, name: p.name, cls: p.classId, role: s ? 's' : 'm', phone: privateInfo.phone || p.phone || '', birth: privateInfo.birth || p.birth || '', photo: p.photo });
  });
  if (withServants)
    Object.entries(data.users).forEach(([id, u]) => {
      if (u.role === 'admin' || u.off || !u.classId) return;
      if (cls !== 'all' && u.classId !== cls) return;
      o.push({ id, name: u.name, cls: u.classId, role: 's', phone: '', birth: u.birth, photo: u.photo });
    });
  return o
    .filter((x) => data.classes[x.cls])
    .sort((a, b) => data.classes[a.cls].name.localeCompare(data.classes[b.cls].name, 'ar') || a.name.localeCompare(b.name, 'ar'));
}
