import { useState } from 'react';
import { useApp } from '../store.jsx';
import { Avatar } from '../ui.jsx';
import { held, status, missN, sortedClasses, className } from '../logic.js';
import { fmt, fmtY, MON, ROLE, hash, resizePhoto, validEmail, validName, validOptionalBirthDate, validPassword, verifyHash } from '../utils.js';
import { cloudTotpFactors, finishCloudTotpEnrollment, reauthenticateCloudUser, removeCloudTotpFactor, startCloudTotpEnrollment } from '../cloudData.js';

// تعديل بيانات حساب: الصورة والميلاد (للجميع على حسابه) + الاسم والصلاحية والفصل (لأمين الخدمة)
export function ProfileEditor({ id, onClose }) {
  const { data, me, isAdmin, saveUser, setPassword, changePassword, changeRecoveryEmail, sendVerificationEmail, cloudEmail, cloudEnabled } = useApp();
  const u = data.users[id];
  const [f, setF] = useState({ name: u?.name || '', role: u?.role || 'servant', classId: u?.classId || '', birth: u?.birth || '' });
  const [photo, setPhoto] = useState(undefined);
  const [pw, setPw] = useState({ old: '', next: '' });
  const [recoveryEmail, setRecoveryEmail] = useState(cloudEmail.endsWith('.invalid') ? '' : cloudEmail);
  const [totpFactors, setTotpFactors] = useState(() => cloudTotpFactors());
  const [totpSetup, setTotpSetup] = useState(null);
  const [totpCode, setTotpCode] = useState('');
  const [mfaPassword, setMfaPassword] = useState('');
  const [msg, setMsg] = useState('');
  if (!u || !(isAdmin || id === me.username)) return null;
  const self = id === me.username;

  const save = async () => {
    const birthError = validOptionalBirthDate(f.birth);
    if (birthError) return setMsg(birthError);
    const d = { birth: f.birth };
    if (photo !== undefined) d.photo = photo;
    if (isAdmin) {
      const role = self ? u.role : f.role;
      const classId = role === 'admin' ? '' : f.classId;
      const nameError = validName(f.name);
      if (nameError) return setMsg(nameError);
      if (role !== 'admin' && !classId) return setMsg('اختر الفصل أولًا.');
      Object.assign(d, { name: f.name.trim(), role, classId });
    }
    setMsg('');
    const result = await saveUser(id, d);
    if (cloudEnabled && result === null) return;
    onClose();
  };
  const changePw = async () => {
    if (!pw.old) return setMsg('اكتب كلمة المرور الحالية.');
    const passwordError = validPassword(pw.next);
    if (passwordError) return setMsg(passwordError);
    if (pw.old === pw.next) return setMsg('اختر كلمة مرور جديدة مختلفة عن الحالية.');
    if (cloudEnabled) {
      try {
        await changePassword(id, pw.old, pw.next);
        setPw({ old: '', next: '' });
        setMsg('تم تغيير كلمة المرور.');
      } catch {
        setMsg('تعذر تغيير كلمة المرور. تحقق من كلمة المرور الحالية وحاول مرة أخرى.');
      }
      return;
    }
    if (!(await verifyHash(u.salt, pw.old, u.hash)).valid) return setMsg('كلمة المرور الحالية غير صحيحة.');
    await setPassword(id, pw.next); setPw({ old: '', next: '' }); setMsg('تم تغيير كلمة المرور.');
  };
  const saveRecoveryEmail = async () => {
    const error = validEmail(recoveryEmail);
    if (error) return setMsg(error);
    if (recoveryEmail.trim().toLowerCase() === cloudEmail.toLowerCase()) return setMsg('هذا هو البريد الحالي بالفعل.');
    try {
      await changeRecoveryEmail(recoveryEmail);
      setMsg('أرسلنا رابط تأكيد للبريد الجديد. يظل البريد السابق فعالًا حتى تأكيد الرابط.');
    } catch {
      setMsg('تعذر إرسال رابط التأكيد. سجّل الدخول من جديد ثم حاول مرة أخرى.');
    }
  };
  const sendVerification = async () => {
    const result = await sendVerificationEmail();
    setMsg(result === null
      ? 'تعذر إرسال رسالة التأكيد. يمكنك استخدام الحساب الآن؛ تحقق من البريد المزعج أو إعدادات قوالب Firebase.'
      : result ? 'أرسلنا رسالة التأكيد. تأكيد البريد اختياري للدخول.' : 'البريد الإلكتروني مؤكد بالفعل.');
  };
  const beginTotpSetup = async () => {
    if (!mfaPassword) return setMsg('اكتب كلمة المرور الحالية لتأكيد إعداد التحقق بخطوتين.');
    try {
      await reauthenticateCloudUser(mfaPassword);
      setTotpSetup(await startCloudTotpEnrollment());
      setTotpCode('');
      setMfaPassword('');
      setMsg('');
    } catch {
      setMsg('تعذر بدء إعداد المصادقة. سجّل الدخول من جديد ثم حاول مرة أخرى.');
    }
  };
  const confirmTotpSetup = async () => {
    if (!/^\d{6}$/.test(totpCode.trim())) return setMsg('أدخل الرمز المكوّن من ٦ أرقام من تطبيق المصادقة.');
    try {
      await finishCloudTotpEnrollment(totpSetup.secret, totpCode);
      setTotpFactors(cloudTotpFactors());
      setTotpSetup(null);
      setTotpCode('');
      setMsg('تم تفعيل التحقق بخطوتين لهذا الحساب.');
    } catch (error) {
      setMsg(error?.code === 'auth/requires-recent-login'
        ? 'سجّل الخروج ثم الدخول مرة أخرى قبل تفعيل المصادقة.'
        : 'لم نقبل الرمز. تحقق من وقت الهاتف والرمز الحالي ثم حاول مرة أخرى.');
    }
  };
  const removeTotp = async (factor) => {
    if (!mfaPassword) return setMsg('اكتب كلمة المرور الحالية لتأكيد إزالة عامل المصادقة.');
    if (!window.confirm('إزالة عامل المصادقة المحدد من الحساب؟')) return;
    try {
      await reauthenticateCloudUser(mfaPassword);
      await removeCloudTotpFactor(factor.uid);
      setTotpFactors(cloudTotpFactors());
      setMfaPassword('');
      setMsg('تمت إزالة عامل المصادقة.');
    } catch (error) {
      setMsg(error?.code === 'auth/requires-recent-login'
        ? 'سجّل الخروج ثم الدخول مرة أخرى قبل إزالة العامل.'
        : 'تعذرت إزالة عامل المصادقة.');
    }
  };

  return (
    <div className="card noprint">
      <h2>{u.name}: تعديل البيانات</h2>
      {isAdmin && (
        <div className="row" style={{ marginBottom: 12 }}>
          <div><label>الاسم</label><input value={f.name} onChange={(e) => { setF({ ...f, name: e.target.value }); setMsg(''); }} minLength={2} maxLength={80} required /></div>
          <div><label>الصلاحية{self ? ' (لا تتغير لحسابك)' : ''}</label>
            <select disabled={self} value={self ? u.role : f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              {Object.entries(ROLE).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
          <div><label>الفصل</label>
            <select value={f.classId} onChange={(e) => setF({ ...f, classId: e.target.value })}>
              <option value="">—</option>{sortedClasses(data).map((c) => <option key={c} value={c}>{className(data, c)}</option>)}</select></div>
        </div>
      )}
      <div className="row">
        <div style={{ flex: '0 0 auto' }}>
          <Avatar p={photo !== undefined ? photo : u.photo} n={u.name} l />
          <label className="g" style={{ display: 'block', marginTop: 6, cursor: 'pointer', textAlign: 'center' }}>
            اختيار صورة<input type="file" accept="image/*" hidden onChange={async (e) => e.target.files[0] && setPhoto(await resizePhoto(e.target.files[0]))} />
          </label>
        </div>
        <div><label>تاريخ الميلاد (اختياري)</label><input type="date" value={f.birth} onChange={(e) => { setF({ ...f, birth: e.target.value }); setMsg(''); }} /></div>
        <button className="b" onClick={save}>حفظ</button>
        <button className="g" onClick={onClose}>إغلاق</button>
      </div>
      {self && <>
        {cloudEnabled && <>
          <h2 style={{ marginTop: 16 }}>بريد استعادة الحساب</h2>
          <div className="row">
            <div><label>البريد الإلكتروني</label><input dir="ltr" type="email" value={recoveryEmail} onChange={(e) => { setRecoveryEmail(e.target.value); setMsg(''); }} autoComplete="email" maxLength={254} required /></div>
            <button className="g" onClick={saveRecoveryEmail}>إرسال رابط التأكيد</button>
          </div>
          <p className="note">تسجيل الدخول لا يحتاج تأكيد البريد. تأكد من صحة البريد لأن رابط استعادة كلمة المرور سيصل إليه. لا يظهر البريد لبقية أعضاء الفصل.</p>
          <button className="g" type="button" onClick={sendVerification}>إرسال تأكيد البريد (اختياري)</button>
          <h2 style={{ marginTop: 16 }}>التحقق بخطوتين</h2>
          <p className="note">استخدم تطبيق مصادقة مثل Google Authenticator أو Microsoft Authenticator. يجب تأكيد البريد وإعادة إدخال كلمة المرور لتغيير إعدادات العامل. احتفظ به على جهاز آمن إضافي لتجنب فقدان الدخول.</p>
          <label htmlFor="mfa-password" style={{ marginTop: 8 }}>كلمة المرور الحالية لتأكيد الإعداد</label>
          <input id="mfa-password" type="password" dir="ltr" autoComplete="current-password" value={mfaPassword}
            onChange={(event) => { setMfaPassword(event.target.value); setMsg(''); }} maxLength={128} />
          {totpFactors.map((factor) => <div className="item" key={factor.uid}>
            <span>تطبيق مصادقة مرتبط<small>{factor.displayName || 'TOTP'}</small></span>
            <button className="g" type="button" onClick={() => removeTotp(factor)}>إزالة</button>
          </div>)}
          {totpSetup ? <div className="card" style={{ marginTop: 10 }}>
            <p className="note">أضف حسابًا يدويًا في تطبيق المصادقة، ثم أدخل الرمز الظاهر. مفتاح الإعداد سري؛ لا ترسله لأحد.</p>
            <div className="note">الحساب: <b dir="ltr">{totpSetup.account}</b></div>
            <label style={{ marginTop: 8 }}>مفتاح الإعداد السري</label>
            <code dir="ltr" style={{ display: 'block', padding: 12, overflowWrap: 'anywhere', background: 'var(--bg2)', borderRadius: 8 }}>{totpSetup.key}</code>
            <label htmlFor="profile-totp-code" style={{ marginTop: 10 }}>رمز المصادقة</label>
            <input id="profile-totp-code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" value={totpCode}
              onChange={(event) => { setTotpCode(event.target.value.replace(/\D/g, '').slice(0, 6)); setMsg(''); }} maxLength={6} />
            <div className="row" style={{ marginTop: 10 }}>
              <button className="b" type="button" onClick={confirmTotpSetup}>تفعيل التحقق</button>
              <button className="g" type="button" onClick={() => { setTotpSetup(null); setTotpCode(''); }}>إلغاء</button>
            </div>
          </div> : <button className="g" type="button" onClick={beginTotpSetup}>إضافة تطبيق مصادقة</button>}
        </>}
        <h2 style={{ marginTop: 16 }}>تغيير كلمة المرور</h2>
        <div className="row">
          <div><label>الحالية</label><input type="password" dir="ltr" autoComplete="current-password" value={pw.old} onChange={(e) => { setPw({ ...pw, old: e.target.value }); setMsg(''); }} maxLength={128} required /></div>
          <div><label>الجديدة (١٢ حرفًا على الأقل)</label><input type="password" dir="ltr" autoComplete="new-password" value={pw.next} onChange={(e) => { setPw({ ...pw, next: e.target.value }); setMsg(''); }} minLength={12} maxLength={128} required /></div>
          <button className="b" onClick={changePw}>تغيير</button>
        </div>
      </>}
      {msg && <p className="note validation-message" style={{ color: msg.startsWith('تم') ? 'var(--ok)' : 'var(--bad)' }} role="status">{msg}</p>}
    </div>
  );
}

// ملف شخص: بيانات + إحصائيات الحضور + آخر ١٢ جمعة + حسب الشهر
export function FileView({ id, onClose, go }) {
  const { data, me, isAdmin, canSrv } = useApp();
  const acc = data.users[id], pp = data.people[id], o = acc || (pp ? { ...pp, ...(data.privatePeople[id] || {}) } : pp);
  if (!o) return null;
  const isS = !!acc || pp.kind === 's';
  if ((isS && !canSrv) || (!isAdmin && o.classId !== me.classId)) return null;
  const att = data.att, all = held(data.cfg);
  const historyClasses = isAdmin ? [o.classId, ...(Array.isArray(o.classHistory) ? o.classHistory : [])] : [o.classId];
  const rec = all.map((date) => {
    const foundClass = historyClasses.find((classId) => att[date + '_' + classId]?.closed === true && att[date + '_' + classId]?.marks?.[id]);
    return foundClass ? { date, classId: foundClass } : null;
  }).filter(Boolean);
  const recordStatus = (record) => status(att, record.date, { id, cls: record.classId });
  let p = 0, a = 0, e = 0;
  rec.forEach((record) => { const s = recordStatus(record); if (s === 'p') p++; else if (s === 'e') e++; else if (s === 'a') a++; });
  let st = 0;
  for (let i = rec.length - 1; i >= 0; i--) { if (recordStatus(rec[i]) === 'p') st++; else break; }
  const by = {};
  rec.forEach((record) => { const m = record.date.slice(0, 7), s = recordStatus(record), x = by[m] || (by[m] = { p: 0, a: 0, e: 0 }); if (s === 'p') x.p++; else if (s === 'e') x.e++; else if (s === 'a') x.a++; });
  const yr = new Date().getFullYear(), b = o.birth;
  const info = [['الفئة', isS ? (acc ? ROLE[acc.role] : 'خادم') : 'مخدوم'], ['الفصل', className(data, o.classId) || '—'],
    ...(acc && isAdmin ? [['اسم المستخدم', id]] : []), ...(o.phone ? [['الموبايل', o.phone]] : []),
    ...(b ? [['تاريخ الميلاد', `${fmtY(b)} (${yr - +b.slice(0, 4)} سنة)`]] : [])];
  const K = ({ n, t }) => <div className="k"><b>{n}</b>{t}</div>;
  const LB = { p: 'حاضر', a: 'غائب', e: 'معتذر' };
  return (
    <div className="card noprint">
      <div className="row" style={{ alignItems: 'center' }}>
        <div style={{ flex: '0 0 auto' }}><Avatar p={o.photo} n={o.name} l /></div>
        <div style={{ minWidth: 200 }}><h2 style={{ margin: 0 }}>{o.name}{pp?.archived && <span className="chip">مؤرشف</span>}</h2><div className="note">{info.map(([k, v]) => `${k}: ${v}`).join(' · ')}</div></div>
        {acc && isAdmin && <button className="g" onClick={() => { onClose(); go('adm', { edit: id }); }}>تعديل</button>}
        {!acc && canSrv && <button className="g" onClick={() => go('stu', { cls: o.classId, edit: id })}>تعديل</button>}
        <button className="g" onClick={onClose}>إغلاق</button>
      </div>
      <div className="kp" style={{ marginTop: 12 }}>
        <K n={rec.length ? Math.round((p / rec.length) * 100) + '%' : '—'} t="نسبة الحضور" /><K n={p} t="حضور" /><K n={a} t="غياب" /><K n={e} t="اعتذار" />
        <K n={st} t="حضور متتالي حاليًا" /><K n={missN(att, it, all)} t="غياب متتالي حاليًا" />
      </div>
      <h3>آخر ١٢ جمعة</h3>
      <div className="chips">
        {rec.slice(-12).map((record) => { const s = recordStatus(record); return <span key={`${record.date}-${record.classId}`} className={`chip ${s === 'p' ? 'ok' : s === 'e' ? 'exc' : 'bad'}`}>{fmt(record.date)}: {LB[s] || 'غائب'}</span>; })}
        {!rec.length && <span className="note">لا توجد جمعات مسجلة بعد.</span>}
      </div>
      <h3>حسب الشهر</h3>
      {Object.keys(by).length ? (
        <div className="tw"><table><thead><tr><th>الشهر</th><th>حضور</th><th>غياب</th><th>اعتذار</th></tr></thead>
          <tbody>{Object.keys(by).sort().reverse().map((m) => <tr key={m}><td>{MON[+m.slice(5) - 1]} {m.slice(0, 4)}</td><td>{by[m].p}</td><td>{by[m].a}</td><td>{by[m].e}</td></tr>)}</tbody></table></div>
      ) : <div className="note">لا توجد بيانات.</div>}
    </div>
  );
}
