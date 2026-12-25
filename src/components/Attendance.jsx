import { useEffect, useRef, useState } from 'react';
import { useApp } from '../store.jsx';
import { Avatar, Empty } from '../ui.jsx';
import { fridays, marksOf, sortedClasses, className } from '../logic.js';
import { fmt, fmtY, LBL, ROLE } from '../utils.js';

const bdWeek = (b, d) => {
  if (!b) return false;
  const t = Date.parse(d + 'T00:00:00Z');
  for (let k = 0; k < 7; k++) if (new Date(t - k * 864e5).toISOString().slice(5, 10) === b.slice(5, 10)) return true;
  return false;
};

function Roster({ title, rows, edit, mk, date, onMark, none }) {
  const c = { p: 0, a: 0, e: 0, n: 0 };
  rows.forEach((r) => { const v = mk[r.id]; if (v) c[v]++; else c.n++; });
  return (
    <div className="card">
      <div className="sec">
        <span>{title} ({rows.length})</span>
        {edit && rows.length > 0 && <button className="g" onClick={() => onMark(rows.map((r) => r.id), 'p', false)}>الكل حاضر</button>}
      </div>
      {rows.length ? (
        <>
          <div className="chips">
            <span className="chip ok">حاضر {c.p}</span><span className="chip bad">غائب {c.a}</span>
            <span className="chip exc">معتذر {c.e}</span><span className="chip">لم يُسجَّل {c.n}</span>
          </div>
          <div className="tw"><table className="at">
            <thead><tr><th>م</th><th>الاسم</th><th>حاضر</th><th>غائب</th><th>معتذر</th></tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const v = mk[r.id] || '';
                return (
                  <tr key={r.id} className={v ? 'r-' + v : ''}>
                    <td>{i + 1}</td>
                    <td className="n"><div className="nc"><Avatar p={r.photo} n={r.name} />
                      <span>{r.name}{bdWeek(r.birth, date) && ' 🎂'}<small>{r.sub}</small></span></div></td>
                    {edit
                      ? ['p', 'a', 'e'].map((k) => (
                        <td key={k}><button className={`st ${k} ${v === k ? 'on' : ''}`} aria-label={`${LBL[k]}: ${r.name}`}
                          onClick={() => onMark([r.id], k, true)}>{v === k ? '✓' : ''}</button></td>))
                      : <td colSpan="3">{LBL[v] || '—'}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        </>
      ) : <div className="note">{none}</div>}
    </div>
  );
}

export default function Attendance() {
  const { data, me, isAdmin, canSrv, canTakeAttendance, mark, setCfg, closeAttendance } = useApp();
  const [cls0, setCls] = useState('');
  const [date0, setDate] = useState('');
  const onRef = useRef(null);
  const classes = sortedClasses(data);
  const cls = isAdmin ? (data.classes[cls0] ? cls0 : classes[0]) : me.classId;
  const fr = fridays(data.cfg.start);
  const date = fr.includes(date0) ? date0 : fr[fr.length - 1];
  useEffect(() => { onRef.current?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [date]);

  if (!data.classes[cls]) return <Empty>{isAdmin ? 'ابدأ بإضافة الفصول من تبويب «الإدارة».' : 'حسابك غير مرتبط بفصل. اطلب من أمين الخدمة ربطه.'}</Empty>;
  if (!fr.length) return <Empty>لا توجد جمعة حتى الآن. يضبط أمين الخدمة تاريخ بداية التقويم من «الإدارة».</Empty>;

  const off = data.cfg.off.includes(date);
  const mk = marksOf(data.att, date, cls);
  const closed = data.att[date + '_' + cls]?.closed === true;
  const byName = (a, b) => a.name.localeCompare(b.name, 'ar');
  const stu = Object.entries(data.people).filter(([, p]) => p.classId === cls && p.kind !== 's' && p.archived !== true)
    .map(([id, p]) => ({ id, name: p.name, photo: p.photo, birth: p.birth, sub: p.phone })).sort(byName);
  const srv = [
    ...Object.entries(data.users).filter(([, u]) => u.classId === cls && u.role !== 'admin' && !u.off)
      .map(([id, u]) => ({ id, name: u.name, photo: u.photo, birth: u.birth, sub: ROLE[u.role] })),
    ...Object.entries(data.people).filter(([, p]) => p.classId === cls && p.kind === 's' && p.archived !== true)
      .map(([id, p]) => ({ id, name: p.name, photo: p.photo, birth: p.birth, sub: 'خادم' })),
  ].sort(byName);
  const onMark = (ids, v, tog) => mark(date, cls, ids, v, tog);
  const totalRows = [...srv, ...stu];
  const totals = totalRows.reduce((counts, row) => {
    const value = mk[row.id];
    if (value === 'p') counts.p++;
    else if (value === 'a') counts.a++;
    else if (value === 'e') counts.e++;
    else counts.n++;
    return counts;
  }, { p: 0, a: 0, e: 0, n: 0 });

  return (
    <>
      <div className="card">
        {isAdmin && <>
          <label>الفصل</label>
          <select value={cls} onChange={(e) => setCls(e.target.value)}>{classes.map((c) => <option key={c} value={c}>{className(data, c)}</option>)}</select>
        </>}
        <label style={{ marginTop: isAdmin ? 12 : 0 }}>الجمعة</label>
        <div className="ribbon">
          {fr.map((x) => (
            <button key={x} ref={x === date ? onRef : null} className={`fri ${x === date ? 'on' : ''} ${data.cfg.off.includes(x) ? 'off' : ''}`} onClick={() => setDate(x)}>
              {fmt(x)}<small>{fmt(x, { year: 'numeric' })}</small>
            </button>
          ))}
        </div>
        <div className="row" style={{ alignItems: 'center' }}>
          <span className="cnt">يوم الجمعة {fmtY(date)}{off ? ' · إجازة، لا تُحسب في الأسابيع المتتالية' : ''}</span>
          {isAdmin && <button className="g" onClick={() => setCfg({ off: off ? data.cfg.off.filter((d) => d !== date) : [...data.cfg.off, date] })}>{off ? 'إلغاء الإجازة' : 'جعلها إجازة'}</button>}
          {!off && <span className={`chip ${closed ? 'ok' : 'exc'}`}>{closed ? 'كشف معتمد' : 'جاري الرصد'}</span>}
          {!off && canSrv && !closed && totals.n === 0 && totalRows.length > 0 && <button className="b" onClick={() => closeAttendance(date, cls, true)}>اعتماد كشف الحضور</button>}
          {!off && canSrv && !closed && totals.n > 0 && <span className="note">سجّل حالة كل الأسماء قبل اعتماد الكشف.</span>}
          {!off && isAdmin && closed && <button className="g" onClick={() => window.confirm('إعادة فتح الكشف للتعديل؟ ستظهر التنبيهات بعد اعتماده مرة أخرى.') && closeAttendance(date, cls, false)}>إعادة فتح للتعديل</button>}
        </div>
        {!off && <p className="note" style={{ margin: '8px 0 0' }}>اضغط الدائرة لتسجيل الحالة، واضغطها مرة ثانية لمسحها. 🎂 تعني عيد ميلاد هذا الأسبوع.</p>}
      </div>
      {!off && <>
        <section className="card attendance-summary" aria-labelledby="attendance-summary-title">
          <div className="attendance-summary-head">
            <h2 id="attendance-summary-title">ملخص الحضور والغياب</h2>
            <span className="cnt">{fmtY(date)}</span>
          </div>
          <div className="attendance-total-grid" aria-live="polite">
            <div className="attendance-total present">
              <span>إجمالي الحضور</span><strong key={totals.p} className="count-bump">{totals.p}</strong>
            </div>
            <div className="attendance-total absent">
              <span>إجمالي الغياب</span><strong key={totals.a} className="count-bump">{totals.a}</strong>
            </div>
          </div>
          <p className="cnt attendance-summary-note">
            إجمالي الأسماء: {totalRows.length} · معتذر: {totals.e} · لم يُسجَّل: {totals.n}
          </p>
        </section>
        <div key={`${cls}-${date}`} className="interaction-transition">
          <Roster title="الخدام" rows={srv} edit={canTakeAttendance && !closed} mk={mk} date={date} onMark={onMark} none="لا يوجد خدام مرتبطون بالفصل." />
          <Roster title="المخدومين" rows={stu} edit={canTakeAttendance && !closed} mk={mk} date={date} onMark={onMark} none="لا يوجد مخدومين في الفصل بعد. أضفهم من تبويب «الأسماء»." />
        </div>
      </>}
    </>
  );
}
