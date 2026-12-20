import { useState } from 'react';
import archangelImage from '../assets/archangel-michael.jpg';
import { CHURCH_NAME } from '../branding.js';
import { useApp } from '../store.jsx';
import { validEmail, validPassword, validUser, validUsername } from '../utils.js';

export default function Login() {
  const { data, login, completeMfaLogin, setupAdmin, resetPasswordByEmail, cloudEnabled, cloudReady, cloudInitialized } = useApp();
  const first = cloudEnabled ? cloudReady && !cloudInitialized : Object.keys(data.users).length === 0;
  const loading = cloudEnabled && !cloudReady;
  const [f, setF] = useState({ name: '', username: '', email: '', password: '' });
  const [msg, setMsg] = useState('');
  const [resetMode, setResetMode] = useState(false);
  const [mfaResolver, setMfaResolver] = useState(null);
  const [mfaCode, setMfaCode] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setMsg('');
    if (mfaResolver) {
      if (!/^\d{6}$/.test(mfaCode.trim())) return setMsg('أدخل الرمز المكوّن من ٦ أرقام من تطبيق المصادقة.');
      try {
        await completeMfaLogin(mfaResolver, mfaCode);
        setMfaResolver(null);
        setMfaCode('');
      } catch {
        setMsg('الرمز غير صحيح أو انتهت صلاحيته. افتح تطبيق المصادقة وأدخل الرمز الحالي.');
      }
      return;
    }
    if (resetMode) {
      const error = validEmail(f.email);
      if (error) return setMsg(error);
      try {
        await resetPasswordByEmail(f.email);
      } catch { /* keep the response generic to avoid revealing registered accounts */ }
      setMsg('لو كان البريد مسجلًا، ستصلك رسالة بخطوات إعادة تعيين كلمة المرور.');
      return;
    }
    const username = f.username.trim().toLowerCase();
    if (first) {
      const error = validUser(f.name.trim(), username, f.password);
      if (error) return setMsg(error);
      if (cloudEnabled) {
        const emailError = validEmail(f.email);
        if (emailError) return setMsg(emailError);
      }
      try {
        const result = await setupAdmin({ name: f.name.trim(), username, email: f.email.trim().toLowerCase(), password: f.password });
        if (result?.verificationRequired) setMsg('تم إنشاء الحساب. افتح رسالة تأكيد البريد ثم سجّل الدخول باستخدام البريد وكلمة المرور.');
      } catch (error) {
        setMsg(error?.code === 'auth/email-already-in-use'
          ? 'هذا البريد مسجل بالفعل. استخدم تسجيل الدخول.'
          : error?.code === 'auth/email-verification-send-failed'
            ? 'تم إنشاء الحساب لكن تعذر إرسال التأكيد. سجّل الدخول بالبريد مرة أخرى لإعادة إرسال رسالة التأكيد.'
          : 'تعذر إنشاء الحساب. تحقق من إعداد Firebase وقواعد Firestore.');
      }
    } else {
      const error = (username.includes('@') ? validEmail(username) : validUsername(username))
        || (!f.password ? 'اكتب كلمة المرور.' : f.password.length > 128 ? 'كلمة المرور طويلة جدًا.' : '');
      if (error) return setMsg(error);
      try {
        if (!(await login(username, f.password))) setMsg('اسم المستخدم أو كلمة المرور غير صحيحة.');
      } catch (error) {
        if (error?.code === 'auth/multi-factor-auth-required' && error.mfaResolver) {
          setMfaResolver(error.mfaResolver);
          setMsg('أدخل الرمز الحالي من تطبيق المصادقة لإكمال الدخول.');
        } else {
          setMsg(error?.code === 'auth/email-not-verified'
            ? 'أكد بريدك الإلكتروني من الرسالة التي أرسلناها، ثم سجّل الدخول مرة أخرى.'
            : 'تعذر تسجيل الدخول. تحقق من البيانات أو إعداد Firebase.');
        }
      }
    }
  }

  return (
    <main className="login-page" aria-busy={loading}>
      <div className="login-layout">
        <section className="login-visual" aria-label={CHURCH_NAME}>
          <div className="login-image-stage">
            <div className="login-halo" aria-hidden="true" />
            <img className="login-saint-image" src={archangelImage} alt="رئيس الملائكة ميخائيل" />
          </div>
          <p className="login-visual-caption">خدمة مدارس الأحد · بالعقال البحري</p>
        </section>

        {loading ? (
          <section className="card login login-form" role="status">
            <div className="login-heading">
              <p className="login-church-name">{CHURCH_NAME}</p>
              <p className="login-service-label">خدمة مدارس الأحد</p>
            </div>
            <h2>جارٍ الاتصال بقاعدة البيانات</h2>
          </section>
        ) : (
          <form className="card login login-form" onSubmit={submit}>
            <div className="login-heading">
              <p className="login-church-name">{CHURCH_NAME}</p>
              <p className="login-service-label">خدمة مدارس الأحد</p>
            </div>
            <h2>{first ? 'إعداد أول مرة' : 'تسجيل الدخول'}</h2>
            {first
              ? <p className="note">أنشئ حساب أمين الخدمة للبدء في إعداد الفصول وحسابات الخدام.</p>
              : <p className="note">سجّل الدخول لمتابعة حضور وخدمة الفصول.</p>}
            {cloudEnabled && <p className="login-sync-note">بيانات الخدمة متزامنة بين أجهزتك.</p>}
            {first && <><label htmlFor="login-name">الاسم</label><input id="login-name" value={f.name} onChange={set('name')} autoComplete="name" maxLength={80} required />
              {cloudEnabled && <><label htmlFor="login-email" style={{ marginTop: 10 }}>بريد أمين الخدمة لاستعادة الحساب</label><input id="login-email" dir="ltr" type="email" value={f.email} onChange={set('email')} autoComplete="email" maxLength={254} required /></>}</>}
            {resetMode ? <><label htmlFor="login-email" style={{ marginTop: 10 }}>البريد الإلكتروني</label><input id="login-email" dir="ltr" type="email" value={f.email} onChange={set('email')} autoComplete="email" maxLength={254} required /></>
              : mfaResolver ? <>
                <p className="note">افتح تطبيق المصادقة المرتبط بحسابك واكتب الرمز الحالي.</p>
                <label htmlFor="login-totp" style={{ marginTop: 10 }}>رمز المصادقة</label>
                <input id="login-totp" dir="ltr" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" value={mfaCode}
                  onChange={(event) => { setMfaCode(event.target.value.replace(/\D/g, '').slice(0, 6)); setMsg(''); }} maxLength={6} autoFocus required />
                <button className="g" type="button" style={{ width: '100%', marginTop: 8 }} onClick={() => { setMfaResolver(null); setMfaCode(''); setMsg(''); }}>العودة لتسجيل الدخول</button>
              </> : <><label htmlFor="login-username" style={{ marginTop: 10 }}>{cloudEnabled ? 'البريد الإلكتروني' : 'اسم المستخدم'}</label>
                <input id="login-username" dir="ltr" value={f.username} onChange={set('username')} autoComplete="username" autoCapitalize="off" spellCheck="false" minLength={3} maxLength={254} required />
                <label htmlFor="login-password" style={{ marginTop: 10 }}>كلمة المرور</label>
                <input id="login-password" dir="ltr" type="password" value={f.password} onChange={set('password')} autoComplete={first ? 'new-password' : 'current-password'} minLength={first ? 12 : undefined} maxLength={128} required /></>}
            <p className="note login-message" role="alert">{msg}</p>
            <button className="b" type="submit">{mfaResolver ? 'تأكيد الرمز والدخول' : resetMode ? 'إرسال رابط الاستعادة' : first ? 'إنشاء الحساب' : 'دخول'}</button>
            {!first && cloudEnabled && !mfaResolver && <button className="g" type="button" style={{ width: '100%', marginTop: 8 }} onClick={() => { setResetMode(!resetMode); setMsg(''); }}>{resetMode ? 'العودة لتسجيل الدخول' : 'نسيت كلمة المرور؟'}</button>}
            {first && <p className="note login-backup-note">لو عندك نسخة احتياطية، سجّل الدخول أولًا ثم استعدها من «الإدارة ← نسخة احتياطية».</p>}
          </form>
        )}
      </div>
    </main>
  );
}
