import { useEffect, useState } from 'react';
import { useApp } from '../store.jsx';
import { Avatar, Empty } from '../ui.jsx';
import { held, status, missN, rosterItems, sortedClasses, className } from '../logic.js';
import { cairoToday, fmtY, monthLabel, MON } from '../utils.js';

function InstallAppButton() {
  const [promptEvent, setPromptEvent] = useState(null);
  const [installed, setInstalled] = useState(() => window.matchMedia?.('(display-mode: standalone)').matches || false);
  useEffect(() => {
    const beforeInstall = (event) => { event.preventDefault(); setPromptEvent(event); };
    const installedEvent = () => { setInstalled(true); setPromptEvent(null); };
    window.addEventListener('beforeinstallprompt', beforeInstall);
    window.addEventListener('appinstalled', installedEvent);
    return () => { window.removeEventListener('beforeinstallprompt', beforeInstall); window.removeEventListener('appinstalled', installedEvent); };
  }, []);
  if (installed) return null;
  if (!promptEvent) {
    return /iphone|ipad|ipod/i.test(navigator.userAgent)
      ? <span className="note install-help">للتثبيت على iPhone أو iPad: افتح قائمة المشاركة ثم اختر «إضافة إلى الشاشة الرئيسية».</span>
      : null;
  }
  return <button className="g" type="button" onClick={async () => {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === 'accepted') setPromptEvent(null);
  }}>تثبيت التطبيق على الهاتف</button>;
}

export default function Dashboard({ go }) {
  const { data, me, isAdmin } = useApp();
  if (!Object.keys(data.classes).length)
    return <Empty>{isAdmin ? 'ابدأ بإضافة الفصول من تبويب «الإدارة»، ثم أنشئ حسابات الخدام وأضف المخدومين.' : 'حسابك غير مرتبط بفصل. اطلب من أمين الخدمة ربطه.'}</Empty>;
  const att = data.att;
  const all = held(data.cfg);
  const visibleClasses = isAdmin ? Object.keys(data.classes) : [me.classId];
  const rd = all.filter((d) => visibleClasses.some((c) => att[d + '_' + c]?.closed === true));
  const last = rd.length ? rd[rd.length - 1] : null;
  const its = rosterItems(data, { cls: isAdmin ? 'all' : me.classId });
  const stu = its.filter((x) => x.role === 'm'), srv = its.filter((x) => x.role === 's');
  const pct = (list) => {
    let p = 0, a = 0, e = 0;
    if (last) list.forEach((it) => {
      if (att[last + '_' + it.cls]?.closed !== true) return;
      const value = status(att, last, it);
      if (value === 'p') p++; else if (value === 'a') a++; else if (value === 'e') e++;
    });
    const t = p + a + e;
    return t ? { p, a, t, v: Math.round((p / t) * 100) } : null;
  };
  const lp = pct(stu);
  const mo = new Date().getMonth() + 1, yr = new Date().getFullYear();
  const bd = its.filter((x) => x.birth && +x.birth.slice(5, 7) === mo).sort((a, b) => +a.birth.slice(8, 10) - +b.birth.slice(8, 10));
  const fl = stu.map((it) => ({ it, c: missN(att, it, all) })).filter((x) => x.c >= 2).sort((a, b) => b.c - a.c);
  const monthKeys = [...new Set(rd.map((date) => date.slice(0, 7)))].slice(-6);
  const trend = monthKeys.map((month) => {
    let present = 0, absent = 0, excused = 0;
    rd.filter((date) => date.slice(0, 7) === month).forEach((date) => stu.forEach((item) => {
      if (att[date + '_' + item.cls]?.closed !== true) return;
      const value = status(att, date, item);
      if (value === 'p') present++;
      else if (value === 'a') absent++;
      else if (value === 'e') excused++;
    }));
    const recorded = present + absent + excused;
    return { month, present, absent, rate: recorded ? Math.round((present / recorded) * 100) : 0, recorded };
  });
  const today = cairoToday();
  const reminders = Object.values(data.followups || {}).filter((followup) => followup.status !== 'resolved' && followup.dueDate && followup.dueDate <= today &&
    (isAdmin || (followup.classId === me.classId && (!followup.assignedTo || followup.assignedTo === me.username))))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 6);
  const K = ({ n, t }) => <div className="k"><b>{n}</b>{t}</div>;

  return (
    <>
      <div className="card">
        <h2>لوحة المتابعة{last ? ` · آخر جمعة مسجلة ${fmtY(last)}` : ''}</h2>
        <div className="kp">
          <K n={stu.length} t="مخدوم" /><K n={srv.length} t="خادم" />
          <K n={lp ? lp.v + '%' : '—'} t="حضور آخر جمعة" /><K n={lp ? lp.a : '—'} t="غياب آخر جمعة" />
          <K n={fl.length} t="يحتاجون افتقاد" /><K n={bd.length} t={'أعياد ميلاد ' + MON[mo - 1]} />
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="b" onClick={() => go('att')}>تسجيل الحضور</button>
          <button className="g" onClick={() => go('rep', { rep: 'follow' })}>قائمة الافتقاد</button>
          <button className="g" onClick={() => go('rep', { rep: 'sheet' })}>كشف الحضور الشهري</button>
          <InstallAppButton />
        </div>
      </div>
      {isAdmin && (
        <div className="card"><h2>ملخص الفصول</h2><div className="tw"><table>
          <thead><tr><th>الفصل</th><th>مخدومين</th><th>خدام</th><th>حضور آخر جمعة</th><th>افتقاد</th></tr></thead>
          <tbody>{sortedClasses(data).map((c) => {
            const q = pct(stu.filter((x) => x.cls === c));
            return <tr key={c}><td className="n">{className(data, c)}</td><td>{stu.filter((x) => x.cls === c).length}</td><td>{srv.filter((x) => x.cls === c).length}</td><td>{q ? q.v + '%' : '—'}</td><td>{fl.filter((x) => x.it.cls === c).length}</td></tr>;
          })}</tbody></table></div></div>
      )}
      <div className="card"><h2>يحتاجون افتقاد</h2>
        {fl.slice(0, 8).map((x) => <div className="item" key={x.it.id}><Avatar p={x.it.photo} n={x.it.name} />
          <span>{x.it.name} <small>{className(data, x.it.cls)} · {x.it.phone}</small></span><span className="chip bad">غاب {x.c} جمعات</span></div>)}
        {!fl.length && <div className="note">لا يوجد من يحتاج افتقادًا الآن.</div>}
      </div>
      <div className="card"><h2>اتجاه الحضور خلال الأشهر الأخيرة</h2>
        {trend.length ? <div className="trend-grid" role="list" aria-label="نسبة الحضور حسب الشهر">
          {trend.map((item) => <div className="trend-month" role="listitem" key={item.month} aria-label={`${monthLabel(item.month)}: نسبة الحضور ${item.rate} بالمئة`}>
            <div className="trend-bar-track"><div className="trend-bar" style={{ height: `${item.rate}%` }} /></div>
            <b>{item.rate}%</b><small>{monthLabel(item.month)}</small><small>{item.present} حضور · {item.absent} غياب</small>
          </div>)}
        </div> : <p className="note">سيظهر الاتجاه بعد اعتماد كشوف الحضور.</p>}
      </div>
      <div className="card"><h2>مواعيد افتقاد تحتاج متابعة</h2>
        {reminders.length ? reminders.map((item) => {
          const person = data.people[item.personId];
          const assignee = Object.values(data.users).find((user) => user.username === item.assignedTo)?.name;
          return <div className="item" key={`${item.classId}_${item.personId}`}>
            <span>{person?.name || 'اسم غير موجود'}<small>{className(data, item.classId)} · {item.dueDate}{assignee ? ` · المسؤول: ${assignee}` : ''}</small></span>
            <button className="g" onClick={() => go('rep', { rep: 'follow' })}>فتح الافتقاد</button>
          </div>;
        }) : <p className="note">لا توجد مواعيد افتقاد متأخرة أو مستحقة اليوم.</p>}
      </div>
      <div className="card"><h2>أعياد ميلاد {MON[mo - 1]}</h2>
        {bd.slice(0, 8).map((x) => <div className="item" key={x.id}><Avatar p={x.photo} n={x.name} />
          <span>{x.name} <small>{className(data, x.cls)} · {x.role === 's' ? 'خادم' : 'مخدوم'}</small></span>
          <span>🎂 {+x.birth.slice(8, 10)} {MON[mo - 1]} <small>({yr - +x.birth.slice(0, 4)} سنة)</small></span></div>)}
        {!bd.length && <div className="note">لا توجد أعياد ميلاد مسجلة هذا الشهر.</div>}
      </div>
    </>
  );
}
