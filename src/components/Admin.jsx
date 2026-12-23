import { useState } from 'react';
import { useApp } from '../store.jsx';
import { Avatar } from '../ui.jsx';
import { fridays, sortedClasses, className, isFixedClassName } from '../logic.js';
import { fmtY, ROLE, saveFile, validChurchName, validClassName, validOptionalBirthDate, validOptionalPhone, validPassword, validUser } from '../utils.js';
import { ProfileEditor } from './Panels.jsx';
import { CHURCH_NAME } from '../branding.js';

const SUB = [['cls', 'الفصول'], ['usr', 'الحسابات'], ['cal', 'التقويم والإعدادات'], ['audit', 'سجل الحضور'], ['priv', 'الخصوصية'], ['bak', 'نسخة احتياطية']];
const MARK_NAME = { p: 'حاضر', a: 'غائب', e: 'معتذر', '': 'غير مسجل' };
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
function validBackupShape(value) {
  if (!isRecord(value) || !isRecord(value.users) || !isRecord(value.classes) || !isRecord(value.people)) return false;
  if (Object.keys(value.users).length > 500 || Object.keys(value.classes).length > 500 || Object.keys(value.people).length > 10000) return false;
  if (value.att != null && (!isRecord(value.att) || Object.keys(value.att).length > 10000)) return false;
  if (value.privatePeople != null && !isRecord(value.privatePeople)) return false;
  if (value.followups != null && (!isRecord(value.followups) || Object.keys(value.followups).length > 10000)) return false;
  if (!isRecord(value.cfg) || !validDate(value.cfg.start)) return false;
  const classIds = new Set(Object.keys(value.classes));
  if (Object.entries(value.classes).some(([id, item]) => !/^[\w-]{1,80}$/.test(id) || !isRecord(item) || typeof item.name !== 'string' || item.name.length < 2 || item.name.length > 50)) return false;
  if (Object.entries(value.users).some(([id, user]) => !/^[a-z0-9_.-]{3,20}$/i.test(id) || !isRecord(user) ||
    typeof user.name !== 'string' || user.name.length < 2 || user.name.length > 80 ||
    !['admin', 'leader', 'servant'].includes(user.role) || typeof user.classId !== 'string' ||
    (user.role !== 'admin' && !classIds.has(user.classId)))) return false;
  if (Object.entries(value.people).some(([id, person]) => {
    const privateInfo = value.privatePeople?.[id] || person;
    return !/^[\w-]{1,100}$/.test(id) || !isRecord(person) || !classIds.has(person.classId) ||
      !['m', 's'].includes(person.kind) || typeof person.name !== 'string' || person.name.length < 2 || person.name.length > 80 ||
      !isRecord(privateInfo) || typeof (privateInfo.phone || '') !== 'string' || typeof (privateInfo.birth || '') !== 'string' ||
      (privateInfo?.phone && validOptionalPhone(privateInfo.phone)) || (privateInfo?.birth && validOptionalBirthDate(privateInfo.birth)) ||
      (person.archived != null && typeof person.archived !== 'boolean') ||
      (person.classHistory != null && (!Array.isArray(person.classHistory) || person.classHistory.length > 50 || person.classHistory.some((classId) => typeof classId !== 'string' || !classIds.has(classId)))) ||
      (person.photo && (typeof person.photo !== 'string' || person.photo.length > 250000));
  })) return false;
  if (Object.entries(value.att || {}).some(([id, record]) => !isRecord(record) || !validDate(record.date) ||
    !classIds.has(record.classId) || id !== `${record.date}_${record.classId}` || !isRecord(record.marks) ||
    Object.keys(record.marks).length > 500 || (record.closed != null && typeof record.closed !== 'boolean') ||
    Object.values(record.marks).some((mark) => !['', 'p', 'a', 'e'].includes(mark)))) return false;
  if (Object.entries(value.followups || {}).some(([id, followup]) => !isRecord(followup) ||
    typeof followup.personId !== 'string' || !classIds.has(followup.classId) || id !== `${followup.classId}_${followup.personId}` ||
    !['pending', 'contacted', 'no_answer', 'resolved'].includes(followup.status) || typeof (followup.note || '') !== 'string' || (followup.note || '').length > 240 ||
    typeof (followup.assignedTo || '') !== 'string' || (followup.assignedTo || '').length > 20 || (followup.dueDate && !validDate(followup.dueDate)))) return false;
  if (!Array.isArray(value.cfg.off || []) || (value.cfg.off || []).some((date) => !validDate(date))) return false;
  return true;
}

export default function Admin({ params, open }) {
  const A = useApp();
  const { data, session, cloudEnabled, migratePrivacy, migrateLegacyAttendance, deleteAttendanceAuditMonth } = A;
  const [as, setAs] = useState(params.edit ? 'usr' : 'cls');
  const [editId, setEditId] = useState(params.edit || '');
  const [cn, setCn] = useState('');
  const [nu, setNu] = useState({ name: '', username: '', password: '', role: 'servant', classId: '' });
  const [rp, setRp] = useState({ k: '', pw: '' });
  const [msg, setMsg] = useState('');
  const [auditMonth, setAuditMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [auditDeleting, setAuditDeleting] = useState(false);
  const classes = sortedClasses(data), users = Object.keys(data.users).sort();
  const auditForMonth = (data.audit || []).filter((event) => event.date?.slice(0, 7) === auditMonth);
  const adminCount = users.filter((username) => data.users[username]?.role === 'admin').length;
  const cnt = (c) => `${Object.values(data.people).filter((p) => p.classId === c).length} اسم · ${Object.values(data.users).filter((u) => u.classId === c).length} حساب`;

  const addUser = async () => {
    const un = nu.username.trim().toLowerCase(), m = validUser(nu.name.trim(), un, nu.password);
    if (m) return setMsg(m);
    if (data.users[un]) return setMsg('اسم المستخدم مستخدم من قبل.');
    const classId = nu.role === 'admin' ? '' : (nu.classId || classes[0]);
    if (nu.role !== 'admin' && !classId) return setMsg('أضف فصلًا أولًا.');
    const created = await A.makeUser({ ...nu, name: nu.name.trim(), username: un, classId });
    if (!created) return setMsg('تعذر إنشاء الحساب. تحقق من الاتصال أو أن اسم المستخدم غير مستخدم.');
    setNu({ name: '', username: '', password: '', role: 'servant', classId: '' });
    setMsg('تمت إضافة الحساب. يسجّل الدخول باسم المستخدم وكلمة المرور.');
  };
  const addClass = async () => {
    const name = cn.trim();
    const error = validClassName(name);
    if (error) return setMsg(error);
    if (Object.values(data.classes).some((item) => (item.name || '').trim().toLowerCase() === name.toLowerCase())) return setMsg('هذا الفصل موجود بالفعل.');
    const id = await A.addClass(name);
    if (!id) return setMsg('تعذرت إضافة الفصل. تحقق من الاتصال ثم حاول مرة أخرى.');
    setCn(''); setMsg('تمت إضافة الفصل.');
  };
  const deleteAuditMonth = async () => {
    if (!auditMonth || auditDeleting) return;
    const label = new Date(`${auditMonth}-01T12:00:00`).toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });
    if (!window.confirm(`حذف سجلات تغييرات الحضور الخاصة بشهر ${label} فقط؟ لن تُحذف كشوف الحضور أو الغياب الخاصة بالطلاب. هذا الحذف لا يمكن التراجع عنه.`)) return;
    setAuditDeleting(true);
    setMsg('');
    const count = await deleteAttendanceAuditMonth(auditMonth);
    setAuditDeleting(false);
    setMsg(count === null
      ? 'تعذر حذف سجل التغييرات. تأكد من اتصال Firebase ونشر قواعد Firestore المحدّثة.'
      : `تم حذف ${count} سجل تغيير لشهر ${label}. كشوف حضور وغياب الطلاب لم تتغير.`);
  };
  const reset = async () => {
    if (cloudEnabled) return setMsg('غيّر كل مستخدم كلمة مروره من ملفه الشخصي.');
    const k = rp.k || users[0];
    const error = validPassword(rp.pw);
    if (error) return setMsg(error);
    if (!k) return setMsg('لا يوجد حساب لتغيير كلمة مروره.');
    await A.setPassword(k, rp.pw); setRp({ k: '', pw: '' }); setMsg('تم تغيير كلمة المرور.');
  };
  const saveChurchName = async (event) => {
    const name = event.target.value.trim();
    const error = validChurchName(name);
    if (error) { event.target.setAttribute('aria-invalid', 'true'); return setMsg(error); }
    event.target.removeAttribute('aria-invalid');
    const result = await A.setCfg({ org: name });
    if (cloudEnabled && result === null) return;
    setMsg('تم حفظ اسم الكنيسة.');
  };
  const importFile = async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    if (f.size > 20 * 1024 * 1024) { setMsg('حجم ملف النسخة أكبر من ٢٠ ميجابايت.'); ev.target.value = ''; return; }
    let o;
    try {
      o = JSON.parse(await f.text());
      if (!validBackupShape(o)) throw 0;
    } catch { setMsg('الملف غير صالح.'); ev.target.value = ''; return; }
    if (window.confirm('سيتم استبدال بيانات الأسماء والحضور والإعدادات. قبل المتابعة سننزّل نسخة من البيانات الحالية على جهازك، ثم نستعيد الملف المحدد. متابعة؟')) {
      const { audit, ...beforeRestore } = data;
      saveFile(`backup-before-restore-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(beforeRestore), 'application/json');
      const result = await A.importData(o);
      if (!result) setMsg('تعذرت الاستعادة. تحقق من الاتصال وقواعد Firebase ثم حاول مرة أخرى.');
      else if (cloudEnabled && result.ignoredAccounts) setMsg(`تمت استعادة بيانات الخدمة. بقي ${result.ignoredAccounts} حسابًا قديمًا؛ أنشئ له حساب دخول سحابي جديدًا.`);
      else setMsg('تمت الاستعادة.');
    }
    ev.target.value = '';
  };
  const fr = fridays(data.cfg.start).slice().reverse();

  return (
    <>
      <div className="grp">{SUB.map(([k, t]) => <button key={k} className={`tb ${as === k ? 'on' : ''}`} onClick={() => { setAs(k); setMsg(''); }}>{t}</button>)}</div>
      {msg && <p className="note validation-message" style={{ color: msg.startsWith('تم') ? 'var(--ok)' : 'var(--bad)' }} role="status">{msg}</p>}

      <div key={`${as}-${editId}`} className="interaction-transition">
      {as === 'cls' && (
        <div className="card"><h2>الفصول</h2>
          <p className="note">الفصول الأساسية رابعة وخامسة وسادسة ثابتة ولا يمكن حذفها. يمكن إضافة فصول أخرى عند الحاجة.</p>
          {classes.map((c) => {
            const fixed = isFixedClassName(className(data, c));
            return <div className="item" key={c}><span>{className(data, c)} <small>{cnt(c)}</small></span>
              {fixed ? <span className="chip fixed-class-label">ثابت</span> : <button className="g" onClick={() => {
                if (Object.values(data.people).some((p) => p.classId === c) || Object.values(data.users).some((u) => u.classId === c)) return setMsg('الفصل فيه أسماء أو حسابات. انقلها أو احذفها أولًا.');
                window.confirm(`حذف فصل ${className(data, c)}؟`) && A.delClass(c);
              }}>حذف</button>}</div>;
          })}
          {!classes.length && <div className="note">لا توجد فصول.</div>}
          <div className="row" style={{ marginTop: 10 }}>
            <div><label>اسم الفصل</label><input value={cn} placeholder="مثل: ثانية ابتدائي" onChange={(e) => { setCn(e.target.value); setMsg(''); }} maxLength={50} required /></div>
            <button className="b" type="button" onClick={addClass}>إضافة فصل</button>
          </div>
        </div>
      )}

      {as === 'usr' && <>
        {editId && <ProfileEditor id={editId} onClose={() => setEditId('')} />}
        <div className="card"><h2>الحسابات</h2>
          {cloudEnabled && <p className="note">حذف الحساب هنا يزيل ملفه من البرنامج ويمنع دخوله. لحذف بريد الدخول نهائيًا من Firebase Authentication وإتاحته مجددًا، احذف المستخدم أيضًا من Firebase Console.</p>}
          <div className="people-grid account-grid">
            {users.map((k) => {
              const u = data.users[k];
              return <article className={`people-person account-person ${u.off ? 'archived-person' : ''}`} key={k}>
                <div className="people-person-main">
                  <Avatar p={u.photo} n={u.name} />
                  <div className="people-person-info">
                    <strong>{u.name}</strong>
                    <small className="account-username" dir="ltr">{k}</small>
                    <small>{ROLE[u.role]}{u.classId ? ` · ${className(data, u.classId)}` : ''}</small>
                    {u.off && <small className="archive-label">معطّل</small>}
                  </div>
                </div>
                <div className="people-person-actions">
                  <button type="button" className="g" onClick={() => open('file', k)}>الملف</button>
                  <button type="button" className="g" onClick={() => setEditId(k)}>تعديل</button>
                  {k !== session && <>
                    <button type="button" className="g" onClick={() => A.saveUser(k, { off: !u.off })}>{u.off ? 'تفعيل' : 'تعطيل'}</button>
                    <button type="button" className="g" onClick={async () => {
                      if (u.role === 'admin' && adminCount <= 1) return setMsg('لا يمكن حذف آخر حساب أمين خدمة.');
                      const prompt = cloudEnabled
                        ? `سيُحذف ملف حساب ${u.name} من البرنامج وسيُمنع من الدخول. سيظل مستخدم تسجيل الدخول موجودًا في Firebase Auth، ويمكن حذفه منفصلًا من Firebase Console. هل تريد المتابعة؟`
                        : `حذف حساب ${u.name} نهائيًا؟`;
                      if (!window.confirm(prompt)) return;
                      const deleted = await A.delUser(k);
                      setMsg(deleted
                        ? cloudEnabled ? 'تم حذف الحساب من البرنامج. احذف مستخدمه من Firebase Authentication إذا أردت تحرير البريد الإلكتروني.' : 'تم حذف الحساب.'
                        : 'تعذر حذف الحساب. تحقق من الاتصال وصلاحيات Firebase ثم أعد المحاولة.');
                    }}>حذف</button>
                  </>}
                </div>
              </article>;
            })}
          </div>
          {!users.length && <p className="note">لا توجد حسابات.</p>}
        </div>
        <div className="card"><h2>إضافة حساب</h2><div className="row">
          <div><label>الاسم</label><input value={nu.name} onChange={(e) => { setNu({ ...nu, name: e.target.value }); setMsg(''); }} minLength={2} maxLength={80} required /></div>
          <div><label>اسم المستخدم</label><input dir="ltr" value={nu.username} onChange={(e) => { setNu({ ...nu, username: e.target.value }); setMsg(''); }} autoCapitalize="off" spellCheck="false" minLength={3} maxLength={20} pattern="[a-zA-Z0-9_.-]{3,20}" required /></div>
          <div><label>كلمة المرور (١٢ حرفًا على الأقل)</label><input dir="ltr" type="password" autoComplete="new-password" value={nu.password} onChange={(e) => { setNu({ ...nu, password: e.target.value }); setMsg(''); }} minLength={12} maxLength={128} required /></div>
          <div><label>الصلاحية</label><select value={nu.role} onChange={(e) => setNu({ ...nu, role: e.target.value, classId: e.target.value === 'admin' ? '' : nu.classId })}>{Object.entries(ROLE).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
          {nu.role !== 'admin' && <div><label>الفصل</label><select value={nu.classId || classes[0] || ''} onChange={(e) => setNu({ ...nu, classId: e.target.value })}>{classes.map((c) => <option key={c} value={c}>{className(data, c)}</option>)}</select></div>}
          <button className="b" onClick={addUser}>إضافة</button></div></div>
        {!cloudEnabled && <div className="card"><h2>إعادة تعيين كلمة مرور</h2><div className="row">
          <div><label>الحساب</label><select value={rp.k || users[0]} onChange={(e) => setRp({ ...rp, k: e.target.value })}>{users.map((k) => <option key={k} value={k}>{data.users[k].name} ({k})</option>)}</select></div>
          <div><label>كلمة المرور الجديدة</label><input dir="ltr" type="password" autoComplete="new-password" value={rp.pw} onChange={(e) => { setRp({ ...rp, pw: e.target.value }); setMsg(''); }} minLength={12} maxLength={128} required /></div>
          <button className="b" onClick={reset}>تغيير</button></div></div>}
        {cloudEnabled && <p className="note">في قاعدة Firebase، يغيّر كل مستخدم كلمة مروره من ملفه الشخصي.</p>}
      </>}

      {as === 'cal' && <>
        <div className="card"><h2>بيانات الخدمة</h2><label>اسم الكنيسة / الخدمة (يظهر أعلى الصفحة والكشوف المطبوعة)</label>
          <input defaultValue={data.cfg.org || CHURCH_NAME} placeholder={CHURCH_NAME} onChange={() => setMsg('')} onBlur={saveChurchName} minLength={2} maxLength={100} required /></div>
        <div className="card"><h2>التقويم</h2>
          <div className="row"><div><label>أول جمعة في العام الدراسي</label><input type="date" value={data.cfg.start} onChange={(e) => e.target.value && A.setCfg({ start: e.target.value })} /></div></div>
          <p className="note">التسجيل يوم الجمعة فقط. جمعات الإجازة الحالية:</p>
          {[...data.cfg.off].sort().map((d) => <span className="chip" key={d}>{fmtY(d)} <button className="g" style={{ padding: '0 6px' }} onClick={() => A.setCfg({ off: data.cfg.off.filter((x) => x !== d) })}>✕</button></span>)}
          {!data.cfg.off.length && <span className="note">لا توجد.</span>}
          <div className="row" style={{ marginTop: 10 }}>
            <div><label>إضافة إجازة</label><select id="of">{fr.map((d) => <option key={d} value={d}>{fmtY(d)}</option>)}</select></div>
            <button className="b" onClick={() => { const d = document.getElementById('of').value; if (d && !data.cfg.off.includes(d)) A.setCfg({ off: [...data.cfg.off, d] }); }}>إضافة</button>
          </div>
        </div>
      </>}

      {as === 'audit' && <div className="card">
        <h2>سجل تغييرات الحضور</h2>
        <p className="note">فلتر السجل بالشهر، أو احذف سجلات التغيير لذلك الشهر فقط. لا يؤثر الحذف على كشوف حضور أو غياب الطلاب.</p>
        <div className="audit-log-actions">
          <div><label htmlFor="audit-month">الشهر</label><input id="audit-month" type="month" value={auditMonth} onChange={(event) => { setAuditMonth(event.target.value); setMsg(''); }} /></div>
          <span className="cnt">{auditForMonth.length} سجل ظاهر</span>
          <button type="button" className="g d" disabled={auditDeleting} onClick={deleteAuditMonth}>
            {auditDeleting ? 'جارٍ الحذف…' : 'حذف تغييرات الشهر'}
          </button>
        </div>
        <p className="note audit-log-retention-note">يعرض الجدول آخر ٢٠٠ إجراء محمّلًا، بينما يبحث الحذف في كل سجلات التغيير للشهر المختار. لا تُحذف سجلات حضور أو غياب المخدومين.</p>
        {auditForMonth.length ? <div className="tw audit-log-wrap">
          <table className="audit-log-table" aria-label="سجل تغييرات الحضور">
            <thead><tr><th>م</th><th>التاريخ والوقت</th><th>الفصل</th><th>الإجراء</th><th>الحساب</th><th>تفاصيل التغيير</th></tr></thead>
            <tbody>{auditForMonth.map((event, index) => {
              const actor = Object.values(data.users).find((user) => user.authId === event.actorUid);
              const action = event.action === 'finalize' ? 'اعتماد الكشف' : event.action === 'reopen' ? 'إعادة فتح الكشف' : 'تعديل حضور';
              const when = event.createdAt?.toDate
                ? event.createdAt.toDate().toLocaleString('ar-EG')
                : event.createdAt ? new Date(event.createdAt).toLocaleString('ar-EG') : '—';
              const changes = event.changes || [];
              const details = changes.slice(0, 4).map((change) => {
                const person = data.people[change.personId] || data.users[change.personId];
                return `${person?.name || 'اسم محذوف'}: ${MARK_NAME[change.from] || 'غير معروف'} ← ${MARK_NAME[change.to] || 'غير معروف'}`;
              });
              return <tr key={event.id}>
                <td>{index + 1}</td>
                <td>{when}</td>
                <td>{className(data, event.classId) || '—'}</td>
                <td>{action}<small className="audit-log-date">جمعة {fmtY(event.date)}</small></td>
                <td>{actor?.name || 'حساب غير نشط'}</td>
                <td className="n audit-log-details">{details.length
                  ? `${details.join('؛ ')}${changes.length > details.length ? `؛ و${changes.length - details.length} آخرين` : ''}`
                  : '—'}</td>
              </tr>;
            })}</tbody>
          </table>
        </div> : <p className="note">لا توجد سجلات تغيير ظاهرة لهذا الشهر ضمن آخر ٢٠٠ إجراء.</p>}
      </div>}

      {as === 'priv' && <div className="card">
        <h2>تقليل بيانات الأطفال</h2>
        <p>الاسم والصورة والفصل تبقى في سجل الأشخاص العام للفصل. الهاتف وتاريخ الميلاد الكامل ينتقلان إلى مجموعة خاصة لا يقرأها إلا أمين الفصل وأمين الخدمة. العناوين تُحذف ولا تُنقل.</p>
        <p className="note">شغّل ترحيل الخصوصية مرة واحدة لإزالة الحقول الحساسة من سجلات الأشخاص القديمة ونقل الهاتف وتاريخ الميلاد. لا تُضمّن هذه البيانات في تقارير أو نسخ احتياطية إلا عند الحاجة.</p>
        <button className="d" onClick={async () => {
          if (!window.confirm('ترحيل بيانات الأطفال الحساسة إلى مجموعة خاصة وحذف العناوين القديمة؟')) return;
          const count = await migratePrivacy();
          setMsg(count === null ? 'تعذر ترحيل بعض السجلات. تحقق من اتصال Firebase والقواعد.' : `اكتمل ترحيل الخصوصية. عولج ${count} سجلًا قديمًا.`);
        }}>ترحيل السجلات القديمة وحذف العناوين</button>
        <hr />
        <h2>تقارير الحضور القديمة</h2>
        <p>الكشوف القديمة التي تحتوي حالة واضحة لكل اسم مؤهل ستُعتمد لتعود إلى التقارير. الكشوف الناقصة تظل مفتوحة ولا تُسجل غيابًا تلقائيًا.</p>
        <button className="g" onClick={async () => {
          if (!window.confirm('اعتماد الكشوف القديمة المكتملة فقط؟ لن تُعتمد الكشوف التي تحتوي أسماء بلا حالة مسجلة.')) return;
          const count = await migrateLegacyAttendance();
          setMsg(count === null ? 'تعذر تحديث الكشوف القديمة.' : `تم اعتماد ${count} كشف مكتمل.`);
        }}>اعتماد الكشوف التاريخية المكتملة</button>
      </div>}

      {as === 'bak' && (
        <div className="card"><h2>نسخة احتياطية</h2>
          <p className="note">{cloudEnabled
            ? 'البيانات متزامنة عبر Firebase. احفظ نسخة احتياطية إضافية؛ ويمكنك استعادتها لنقل البيانات إلى مشروع آخر.'
            : 'البيانات محفوظة في متصفح هذا الجهاز فقط. احفظ نسخة بانتظام، وبها تنقل البيانات لجهاز آخر.'} الملف قد يحتوي بيانات شخصية، فاحتفظ به في مكان آمن.</p>
          <div className="row">
            <button className="b" onClick={() => {
              const { audit, ...backup } = data;
              const children = Object.values(data.people).filter((person) => person.kind !== 's').length;
              if (children && !window.confirm(`تحتوي النسخة على أسماء ${children} طفلًا وتواريخ الميلاد وأرقام هواتف أولياء الأمور. احفظها في مكان خاص وآمن؟`)) return;
              saveFile(`backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backup), 'application/json');
            }}>حفظ نسخة احتياطية</button>
            <label className="g" style={{ cursor: 'pointer', textAlign: 'center', padding: '9px 16px' }}>استعادة من ملف<input type="file" accept="application/json,.json" hidden onChange={importFile} /></label>
          </div>
        </div>
      )}
      </div>
    </>
  );
}
