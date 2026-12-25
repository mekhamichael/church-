import { useEffect, useState } from 'react';
import { useApp } from '../store.jsx';
import { Empty, Sel, Tbl } from '../ui.jsx';
import { held, status, currentMissDates, rosterItems, sortedClasses, className, isAttendanceDateRecorded } from '../logic.js';
import { cairoToday, fmt, fmtY, MON, monthLabel, saveFile } from '../utils.js';
import { CHURCH_NAME } from '../branding.js';

const GROUPS = [
  ['الحضور', [['sheet', 'كشف الحضور الشهري'], ['log', 'سجل الحضور'], ['absent', 'كشف غياب جمعة'], ['four', '٤ أسابيع متتالية'], ['stats', 'نسب الحضور']]],
  ['المتابعة', [['follow', 'الافتقاد']]],
  ['البيانات', [['dir', 'دليل الأسماء'], ['bday', 'أعياد الميلاد']]],
];
const RL = (x) => (x === 's' ? 'خادم' : 'مخدوم');
const FOLLOWUP_STATUS = { pending: 'بانتظار التواصل', contacted: 'تم التواصل', no_answer: 'لا يوجد رد', resolved: 'تمت المتابعة' };

function FollowupRow({ item, count, saved, onSave, index, assignees, currentUsername }) {
  const [status0, setStatus] = useState(saved?.status || 'pending');
  const [note, setNote] = useState(saved?.note || '');
  const [assignedTo, setAssignedTo] = useState(saved?.assignedTo || currentUsername);
  const [dueDate, setDueDate] = useState(saved?.dueDate || '');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setStatus(saved?.status || 'pending'); setNote(saved?.note || '');
    setAssignedTo(saved?.assignedTo || currentUsername); setDueDate(saved?.dueDate || '');
  }, [saved?.status, saved?.note, saved?.assignedTo, saved?.dueDate, currentUsername]);
  const save = async () => {
    setBusy(true); setMessage('');
    const result = await onSave(item.id, item.cls, status0, note, assignedTo, dueDate);
    setBusy(false);
    setMessage(result === null ? 'تعذر الحفظ' : 'تم الحفظ');
  };
  const today = cairoToday();
  const overdue = dueDate && dueDate < today && status0 !== 'resolved';
  return <tr className={overdue ? 'followup-overdue' : ''}>
    <td>{index + 1}</td><td className="n">{item.name}</td><td>{item.className}</td><td>{RL(item.role)}</td><td>{count}</td>
    <td className="followup-absence-dates">
      {item.absenceDates?.length
        ? <div className="followup-date-list">{item.absenceDates.map((date, dateIndex) => <span className="followup-date-chip" key={`${date}-${dateIndex}`}>{dateIndex > 0 && '، '}{date}</span>)}</div>
        : '—'}
    </td><td>{item.phone || '—'}</td>
    <td><select aria-label={`حالة متابعة ${item.name}`} value={status0} onChange={(e) => setStatus(e.target.value)}>
      {Object.entries(FOLLOWUP_STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></td>
    <td><select aria-label={`المسؤول عن متابعة ${item.name}`} value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
      {assignees.map((user) => <option key={user.username} value={user.username}>{user.name}</option>)}
    </select></td>
    <td><input aria-label={`موعد متابعة ${item.name}`} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />{overdue && <small className="overdue-label">متأخر</small>}</td>
    <td><input aria-label={`ملاحظة متابعة ${item.name}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={240} placeholder="نتيجة مختصرة، بدون تفاصيل حساسة" /></td>
    <td className="noprint"><button className="g" disabled={busy} onClick={save}>{busy ? 'جارٍ الحفظ' : 'حفظ'}</button>{message && <small className="followup-save-message">{message}</small>}</td>
  </tr>;
}

function FollowupTable({ items, followups, onSave, assignees, currentUsername }) {
  return <div className="tw"><table className="followup-table">
    <thead><tr>{['م', 'الاسم', 'الفصل', 'الفئة', 'غياب متتابع', 'تواريخ الغياب', 'موبايل ولي الأمر', 'حالة المتابعة', 'المسؤول', 'موعد المتابعة', 'النتيجة المختصرة', 'حفظ'].map((x) => <th key={x}>{x}</th>)}</tr></thead>
    <tbody>{items.map(({ it, c }, index) => <FollowupRow key={it.id} index={index} item={{ ...it, className: it.className }} count={c} saved={followups[`${it.cls}_${it.id}`]} onSave={onSave} assignees={assignees.filter((user) => user.role === 'admin' || user.classId === it.cls)} currentUsername={currentUsername} />)}</tbody>
  </table></div>;
}

export default function Reports({ params }) {
  const { data, me, isAdmin, canSrv, saveFollowup } = useApp();
  const [S, setS] = useState({ rep: params.rep || 'sheet', rc: 'all', role: 'all', fm: '', rf: '', rt: '', af: '', th: '2', mo: String(new Date().getMonth() + 1) });
  const up = (p) => setS((s) => ({ ...s, ...p }));
  useEffect(() => {
    document.body.classList.add('report-screen');
    return () => document.body.classList.remove('report-screen');
  }, []);
  if (!Object.keys(data.classes).length) return <Empty>لا توجد فصول بعد.</Empty>;

  const att = data.att, r = S.rep;
  const all = held(data.cfg);
  const rf = all.includes(S.rf) ? S.rf : all[0];
  const rt = all.includes(S.rt) ? S.rt : all[all.length - 1];
  const mths = [...new Set(all.map((d) => d.slice(0, 7)))];
  let fm = S.fm;
  if (fm === '') { const g = mths.filter((m) => all.filter((d) => d.slice(0, 7) === m).length >= 4); fm = g.length ? g[g.length - 1] : 'all'; }
  if (fm !== 'all' && !mths.includes(fm)) fm = 'all';
  const sm = fm === 'all' ? mths[mths.length - 1] : fm;
  const wk = all.filter((d) => d >= rf && d <= rt && (fm === 'all' || d.slice(0, 7) === fm));
  const recd = all.filter((d) => Object.keys(data.classes).some((c) => isAttendanceDateRecorded(att[d + '_' + c], d)));
  const afd = all.includes(S.af) ? S.af : recd[recd.length - 1] || all[all.length - 1];
  const cls = isAdmin ? S.rc : me.classId;
  const rl = canSrv && r !== 'log' ? S.role : (canSrv ? 'all' : 'm');
  const mine = (withS) => rosterItems(data, { cls, withServants: withS });
  let its = mine(canSrv);
  if (rl !== 'all') its = its.filter((x) => x.role === rl);
  const followupOptions = [['2', 'جمعتين أو أكثر'], ['3', '٣ جمعات أو أكثر'], ['4', '٤ جمعات أو أكثر']];
  const sts = (d, it) => isAttendanceDateRecorded(att[d + '_' + it.cls], d) ? status(att, d, it) : '';
  const clsT = isAdmin ? (S.rc === 'all' ? 'كل الفصول' : className(data, S.rc)) : className(data, me.classId);
  const rolT = rl === 'all' ? 'الخدام والمخدومين' : rl === 'm' ? 'المخدومين' : 'الخدام';
  const perT = fm === 'all' ? (wk.length ? `${fmtY(wk[0])} إلى ${fmtY(wk[wk.length - 1])}` : '') : monthLabel(fm);

  let title = '', per = '', n = null, body = null;
  const noF = !all.length && r !== 'dir' && r !== 'bday';
  if (noF) { title = 'لا توجد جمعات'; body = <div className="empty">لا توجد جمعات مسجلة بعد.</div>; }
  else if (r === 'sheet') {
    const fs = all.filter((d) => d.slice(0, 7) === sm);
    title = 'كشف الحضور الشهري'; per = monthLabel(sm);
    const by = {};
    its.forEach((it) => (by[it.cls] = by[it.cls] || []).push(it));
    const sections = Object.keys(by).sort((a, b) => className(data, a).localeCompare(className(data, b), 'ar')).map((c) => {
      const rows = by[c].map((it, i) => {
        let p = 0, a = 0;
        const cells = fs.map((d) => {
          const s = sts(d, it);
          if (s === 'p') { p++; return <span className="yes">✓</span>; }
          if (s === 'a') { a++; return '✗'; }
          if (s === 'e') return 'ع';
          return '—';
        });
        return [i + 1, it.name, RL(it.role), ...cells, p, a];
      });
      return <div className="report-table-section" key={c}><h3>{className(data, c)}</h3>
        <Tbl head={['م', 'الاسم', 'الفئة', ...fs.map((d) => fmt(d, { day: 'numeric', month: 'numeric' })), 'مرات الحضور للاسم', 'مرات الغياب للاسم']} rows={rows} /></div>;
    });
    body = <>
      {sections}
      <p className="note">أعداد الحضور والغياب في كل صف تخص الاسم نفسه خلال الشهر. ✓ حاضر · ✗ غائب · ع معتذر · — لم تُسجّل الحالة.</p>
    </>;
  } else if (r === 'log') {
    title = 'سجل الحضور';
    const records = Object.values(att)
      .filter((record) => record?.date && record.classId && (cls === 'all' || record.classId === cls))
      .sort((a, b) => b.date.localeCompare(a.date) || className(data, a.classId).localeCompare(className(data, b.classId), 'ar'));
    const rows = records.map((record, index) => {
      const marks = Object.values(record.marks || {});
      const present = marks.filter((mark) => mark === 'p').length;
      const absent = marks.filter((mark) => mark === 'a').length;
      const excused = marks.filter((mark) => mark === 'e').length;
      return [index + 1, fmtY(record.date), className(data, record.classId) || '—', present + absent + excused, present, absent, excused, record.closed ? 'معتمد' : 'مفتوح'];
    });
    n = rows.length;
    body = rows.length
      ? <Tbl head={['م', 'تاريخ الجمعة', 'الفصل', 'أسماء مسجلة', 'حاضر', 'غائب', 'معتذر', 'حالة الكشف']} rows={rows} />
      : <div className="empty">لا توجد كشوف حضور مسجلة لهذا الفصل.</div>;
  } else if (r === 'absent') {
    title = 'كشف الغياب'; per = fmtY(afd);
    const rows = its.filter((it) => sts(afd, it) === 'a')
      .map((it, i) => [i + 1, it.name, className(data, it.cls), RL(it.role), sts(afd, it) === 'e' ? 'معتذر' : 'غائب', it.phone]);
    n = rows.length; body = <Tbl head={['م', 'الاسم', 'الفصل', 'الفئة', 'الحالة', 'الموبايل']} rows={rows} />;
  } else if (r === 'four') {
    title = 'من حضروا ٤ جمعات متتالية'; per = perT;
    const rows = [];
    its.forEach((it) => {
      for (let i = wk.length - 4; i >= 0; i--)
        if ([0, 1, 2, 3].every((k) => sts(wk[i + k], it) === 'p')) { rows.push([rows.length + 1, it.name, className(data, it.cls), RL(it.role), ...wk.slice(i, i + 4).map((d) => '✓ ' + fmt(d))]); break; }
    });
    n = rows.length;
    body = <><Tbl head={['م', 'الاسم', 'الفصل', 'الفئة', 'الأسبوع ١', 'الأسبوع ٢', 'الأسبوع ٣', 'الأسبوع ٤']} rows={rows} />
      <p className="note">الجمعة غير المسجلة تُحسب غيابًا، وجمعات الإجازة لا تكسر التتابع. يظهر آخر ٤ أسابيع متتالية داخل الفترة.</p></>;
  } else if (r === 'stats') {
    title = 'نسب الحضور'; per = perT;
    const rows = its.map((it, i) => {
      const w = wk.filter((d) => att[d + '_' + it.cls]); let p = 0, a = 0, e = 0, n0 = 0;
      w.forEach((d) => { const s = sts(d, it); if (s === 'p') p++; else if (s === 'a') a++; else if (s === 'e') e++; else n0++; });
      const recorded = w.length - n0;
      return [i + 1, it.name, className(data, it.cls), RL(it.role), p, a, e, n0, recorded ? Math.round((p / recorded) * 100) + '%' : '—'];
    });
    n = rows.length; body = <Tbl head={['م', 'الاسم', 'الفصل', 'الفئة', 'حضور', 'غياب', 'اعتذار', 'غير مسجل', 'النسبة']} rows={rows} />;
  } else if (r === 'follow') {
    const nn = Math.max(2, Math.min(4, Number(S.th) || 2));
    const thresholdLabel = followupOptions.find(([value]) => Number(value) === nn)?.[1] || 'جمعتين أو أكثر';
    title = 'قائمة الافتقاد'; per = `حد الافتقاد الحالي: ${thresholdLabel}`;
    const rs = []; its.forEach((it) => {
      const absenceDates = currentMissDates(att, it, all);
      const c = absenceDates.length;
      if (c >= nn) {
        rs.push({ it, c, absenceDates: absenceDates.map((date) => fmtY(date)) });
      }
    });
    rs.sort((a, b) => b.c - a.c);
    const rows = rs.map((x, i) => [i + 1, x.it.name, className(data, x.it.cls), RL(x.it.role), x.c, x.it.phone]);
    n = rows.length;
    const assignees = Object.entries(data.users).filter(([, user]) => !user.off && user.role !== 'admin').map(([username, user]) => ({ username, name: user.name, role: user.role, classId: user.classId }));
    if (isAdmin) assignees.unshift({ username: me.username, name: `${me.name} (أمين الخدمة)`, role: 'admin', classId: '' });
    body = <><FollowupTable items={rs.map(({ it, c, absenceDates }) => ({ it: { ...it, className: className(data, it.cls), absenceDates }, c }))} followups={data.followups || {}} onSave={saveFollowup} assignees={assignees} currentUsername={me.username} />
      <p className="note">الجمعة الحالية تظل «جاري الرصد» ولا تُضاف غياباتها للافتقاد قبل اعتماد كشفها. الخانات غير المسجلة لا تُحسب غيابًا؛ والحضور المسجل يقطع تتابع الغياب، والمعتذر لا يُحسب غيابًا.</p></>;
  } else if (r === 'dir') {
    title = 'دليل الأسماء';
    const rows = its.map((it, i) => [i + 1, it.name, className(data, it.cls), RL(it.role), it.phone, it.birth ? fmtY(it.birth) : '']);
    n = rows.length; body = <Tbl head={['م', 'الاسم', 'الفصل', 'الفئة', 'الموبايل', 'تاريخ الميلاد']} rows={rows} />;
  } else {
    const mo = +S.mo, yr = new Date().getFullYear();
    title = 'أعياد ميلاد شهر ' + MON[mo - 1];
    const b = mine(true).filter((x) => x.birth && +x.birth.slice(5, 7) === mo && (!canSrv || rl === 'all' || x.role === rl))
      .sort((a, c) => +a.birth.slice(8, 10) - +c.birth.slice(8, 10) || a.name.localeCompare(c.name, 'ar'));
    const rows = b.map((x, i) => [i + 1, x.name, className(data, x.cls), RL(x.role), `${+x.birth.slice(8, 10)} ${MON[mo - 1]}`, `${yr - +x.birth.slice(0, 4)} سنة`]);
    n = rows.length; body = <Tbl head={['م', 'الاسم', 'الفصل', 'الفئة', 'اليوم', 'يكمل']} rows={rows} />;
  }
  const sub = [clsT, rolT, per].filter(Boolean).join(' · ');
  const today = new Date().toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });

  const csv = () => {
    const q = (v) => { v = String(v).replace(/\s+/g, ' ').trim(); return /[",]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const rows = [[title], [sub], []];
    document.querySelectorAll('#rpt table, #rpt h3').forEach((e) => {
      if (e.tagName === 'H3') rows.push([e.textContent]);
      else { [...e.rows].forEach((tr) => rows.push([...tr.cells].map((c) => c.textContent))); rows.push([]); }
    });
    saveFile(`report-${r}-${new Date().toISOString().slice(0, 10)}.csv`, '\uFEFF' + rows.map((x) => x.map(q).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  };

  const monthOpts = mths.map((m) => [m, monthLabel(m)]);
  const dopt = all.map((d) => [d, fmtY(d)]);
  return (
    <>
      <div className="card noprint reports-controls">
        <div className="reports-picker">
          {GROUPS.map(([g, list]) => (
            <section className="report-group" key={g}>
              <b className="report-group-title">{g}</b>
              <div className="report-options">
                {list.map(([k, t]) => <button key={k} className={`tb ${r === k ? 'on' : ''}`} aria-pressed={r === k} onClick={() => up({ rep: k })}>{t}</button>)}
              </div>
            </section>
          ))}
        </div>
        <div className="row report-filters">
          {isAdmin && <Sel label="الفصل" v={S.rc} on={(v) => up({ rc: v })} o={[['all', 'كل الفصول'], ...sortedClasses(data).map((c) => [c, className(data, c)])]} />}
          {canSrv && <Sel label="الفئة" v={rl} on={(v) => up({ role: v })} o={[['all', 'الكل'], ['m', 'المخدومين'], ['s', 'الخدام']]} />}
          {r === 'sheet' && <Sel label="الشهر" v={sm || ''} on={(v) => up({ fm: v })} o={monthOpts} />}
          {(r === 'four' || r === 'stats') && <>
            <Sel label="الشهر" v={fm} on={(v) => up({ fm: v, rf: '', rt: '' })} o={[['all', 'كل الفترة'], ...monthOpts]} />
            {fm === 'all' && <><Sel label="من" v={rf || ''} on={(v) => up({ rf: v })} o={dopt} /><Sel label="إلى" v={rt || ''} on={(v) => up({ rt: v })} o={dopt} /></>}
          </>}
          {r === 'absent' && <Sel label="الجمعة" v={afd || ''} on={(v) => up({ af: v })} o={[...dopt].reverse()} />}
          {r === 'follow' && <Sel label="عدد الجمعات المتتالية" v={String(Math.max(2, Math.min(4, Number(S.th) || 2)))} on={(v) => up({ th: v })} o={followupOptions} />}
          {r === 'bday' && <Sel label="الشهر" v={S.mo} on={(v) => up({ mo: v })} o={MON.map((m, i) => [String(i + 1), m])} />}
        </div>
        <div className="row report-actions">
          <button className="b" onClick={() => window.print()}>🖨 طباعة</button>
          <button className="g" onClick={csv}>حفظ CSV / Excel</button>
        </div>
      </div>
      <div key={[r, S.rc, rl, fm, sm, rf, rt, afd, S.th, S.mo].join('|')} className="card interaction-transition report-result" id="rpt">
        <div className="pt"><h1>{data.cfg.org || CHURCH_NAME}</h1><h2>{title}</h2><p>{sub} · {today}</p></div>
        <div className="report-result-heading sc">
          <div><h2>{title}</h2><p>{sub}</p></div>
          {n != null && <span className="report-count">{n} سجل</span>}
        </div>
        <div className="report-result-body">{body}</div>
        <div className="pt sg"><span>أمين الفصل: ....................</span><span>أمين الخدمة: ....................</span></div>
      </div>
    </>
  );
}
