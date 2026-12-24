import { lazy, Suspense, useEffect, useState } from 'react';
import { AppProvider, useApp } from './store.jsx';
import { ROLE } from './utils.js';
import { className } from './logic.js';
import { CHURCH_NAME } from './branding.js';
import { cloudConfigurationMissing } from './firebase.js';
import archangelImage from './assets/archangel-michael.jpg';

const Login = lazy(() => import('./components/Login.jsx'));
const Dashboard = lazy(() => import('./components/Dashboard.jsx'));
const Attendance = lazy(() => import('./components/Attendance.jsx'));
const People = lazy(() => import('./components/People.jsx'));
const Reports = lazy(() => import('./components/Reports.jsx'));
const Admin = lazy(() => import('./components/Admin.jsx'));
const ProfileEditor = lazy(() => import('./components/Panels.jsx').then((module) => ({ default: module.ProfileEditor })));
const FileView = lazy(() => import('./components/Panels.jsx').then((module) => ({ default: module.FileView })));

function PageLoading() {
  return <div className="card page-loading" role="status" aria-live="polite">جار تحميل الصفحة…</div>;
}

function Shell() {
  const { data, me, isAdmin, logout, err } = useApp();
  const [tab, setTab] = useState(() => me?.role === 'servant' ? 'att' : 'dash');
  const [params, setParams] = useState({});
  const [panel, setPanel] = useState(null); // {type:'prof'|'file', id}
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => { window.removeEventListener('online', updateOnline); window.removeEventListener('offline', updateOnline); };
  }, []);
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return undefined;
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      if (import.meta.env.DEV) console.warn('PWA service worker registration failed:', error);
    });
    return undefined;
  }, []);

  if (cloudConfigurationMissing) return <main className="setup-blocker"><div className="card" role="alert"><h2>إعداد Firebase غير مكتمل</h2><p>لم يتم تحميل إعدادات Firebase لنسخة الموقع. أضف متغيرات Firebase في إعدادات النشر ثم أعد البناء. لم يتم تشغيل وضع التخزين المحلي حفاظًا على تزامن البيانات.</p></div></main>;
  if (!me) return <Suspense fallback={<main className="login-page"><PageLoading /></main>}><Login /></Suspense>;

  const go = (t, p = {}) => { setPanel(null); setParams(p); setTab(t); window.scrollTo(0, 0); };
  const tabs = me.role === 'servant'
    ? [['att', 'الحضور']]
    : [['dash', 'الرئيسية'], ['att', 'الحضور'], ['stu', 'الأسماء'], ['rep', 'التقارير'], ...(isAdmin ? [['adm', 'الإدارة']] : [])];
  const cur = tabs.some((t) => t[0] === tab) ? tab : tabs[0]?.[0] || 'dash';
  const open = (type, id) => { setPanel({ type, id }); window.scrollTo(0, 0); };
  const ctx = { go, open, params };
  const viewKey = panel ? `${panel.type}-${panel.id}` : `${cur}-${params.edit || ''}-${params.rep || ''}`;

  return (
    <>
      <header className="app-header noprint">
        <div className="wrap">
          <div className="app-header-top">
            <h1 className="app-brand">
              <img className="app-brand-logo" src={archangelImage} alt="" aria-hidden="true" />
              <span className="app-brand-copy">
                <span>{data.cfg.org || CHURCH_NAME}</span>
                <small>خدمة مدارس الأحد</small>
              </span>
            </h1>
            <div className="app-user">
              <div className="app-user-meta">
                <span className="app-user-name">{me.name}</span>
                <span className="app-user-role">
                  {ROLE[me.role]}{me.classId && me.role !== 'admin' ? ` · ${className(data, me.classId)}` : ''}
                </span>
              </div>
              <div className="app-user-actions">
                {!online && <span className="offline-indicator" role="status">غير متصل</span>}
                <button type="button" className="g app-header-button" aria-label="فتح الملف الشخصي" onClick={() => open('prof', me.username)}>ملفي</button>
                <button type="button" className="g app-header-button" onClick={logout}>خروج</button>
              </div>
            </div>
          </div>
          <nav className="app-nav" aria-label="أقسام البرنامج">
            {tabs.map(([k, t]) => (
              <button key={k} type="button" className={cur === k ? 'on' : ''} aria-current={cur === k ? 'page' : undefined} onClick={() => go(k)}>{t}</button>
            ))}
          </nav>
        </div>
      </header>
      <main className="app-main">
        {!online && <div className="offline-banner" role="status">الاتصال غير متاح؛ لا تسجّل حضورًا ولا تعدّل البيانات الآن. قد لا تُحفظ التغييرات.</div>}
        {err && <div className="card app-error" role="alert" style={{ borderColor: 'var(--bad)', color: 'var(--bad)' }}>
          <span>{err}</span><button className="g" type="button" onClick={() => window.location.reload()}>إعادة المحاولة</button>
        </div>}
        <div className="app-view" key={viewKey}>
          <Suspense fallback={<PageLoading />}>
            {panel ? (
              panel.type === 'prof'
                ? <ProfileEditor id={panel.id} onClose={() => setPanel(null)} />
                : panel.type === 'file'
                  ? <FileView id={panel.id} onClose={() => setPanel(null)} {...ctx} />
                  : null
            ) : <>
              {cur === 'dash' && <Dashboard {...ctx} />}
              {cur === 'att' && <Attendance />}
              {cur === 'stu' && <People key={params.edit || 'x'} {...ctx} />}
              {cur === 'rep' && <Reports {...ctx} />}
              {cur === 'adm' && isAdmin && <Admin {...ctx} />}
            </>}
          </Suspense>
        </div>
      </main>
    </>
  );
}

export default function App() {
  return <AppProvider><Shell /></AppProvider>;
}
