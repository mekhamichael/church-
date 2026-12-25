import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { cairoToday, hash, passwordSalt, uid, verifyHash } from './utils.js';
import { auth, cloudEnabled } from './firebase.js';
import { CHURCH_NAME } from './branding.js';
import { isFixedClassName } from './logic.js';
import {
  addCloudClass,
  changeCloudPassword,
  closeCloudAttendance,
  createCloudMember,
  deleteCloudMember,
  deleteCloudAttendanceAuditMonth,
  getCloudMember,
  getSetupStatus,
  importCloudBackup,
  importCloudPeople,
  loginCloud,
  loginCloudWithTotp,
  markCloudAttendance,
  onAuthStateChanged,
  removeCloudClass,
  removeCloudPerson,
  migrateCloudPeoplePrivacy,
  saveCloudFollowup,
  saveCloudPerson,
  setupCloudAdmin,
  signOut,
  updateCloudConfig,
  updateCloudMember,
  watchCloudData,
} from './cloudData.js';

const KEY = 'sunday-school-v1';
const SKEY = 'sunday-school-session';
const isPlainRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const defStart = () => {
  const n = new Date();
  return `${n.getMonth() >= 8 ? n.getFullYear() : n.getFullYear() - 1}-09-01`;
};
const blank = () => ({ users: {}, classes: {}, people: {}, privatePeople: {}, att: {}, followups: {}, audit: [], cfg: { start: defStart(), off: [], org: CHURCH_NAME } });
function normalizeImportedData(source) {
  const base = blank();
  const today = cairoToday();
  const privatePeople = {};
  const people = Object.fromEntries(Object.entries(source.people || {}).map(([id, person]) => {
    const privateInfo = source.privatePeople?.[id] || person || {};
    privatePeople[id] = { classId: person?.classId || privateInfo.classId || '', phone: privateInfo.phone || '', birth: privateInfo.birth || '' };
    return [id, { classId: person?.classId || '', name: person?.name || '', kind: person?.kind || 'm', photo: person?.photo || '', archived: person?.archived === true, classHistory: Array.isArray(person?.classHistory) ? [...new Set(person.classHistory.filter((classId) => typeof classId === 'string'))].slice(-50) : [] }];
  }));
  const next = { ...base, ...source, people, privatePeople, cfg: {
    start: source.cfg?.start || base.cfg.start,
    off: Array.isArray(source.cfg?.off) ? source.cfg.off : [],
    org: typeof source.cfg?.org === 'string' ? source.cfg.org : base.cfg.org,
  } };
  next.att = Object.fromEntries(Object.entries(next.att || {}).map(([key, record]) => {
    if (!record || typeof record !== 'object') return [key, record];
    const ids = [
      ...Object.entries(next.people).filter(([, person]) => person.classId === record.classId && person.archived !== true).map(([id]) => id),
      ...Object.entries(next.users).filter(([, user]) => user.classId === record.classId && user.role !== 'admin' && !user.off).map(([id]) => id),
    ];
    const isToday = record.date === today;
    const finalizationEvent = isToday && Array.isArray(source.audit)
      ? source.audit.find((event) => event.date === record.date && event.classId === record.classId && event.action === 'finalize')
      : null;
    const finalizedToday = !isToday || !!finalizationEvent;
    const complete = !isToday && record.closed === undefined && ids.length > 0 && ids.every((id) => ['p', 'a', 'e'].includes(record.marks?.[id]));
    return [key, {
      date: record.date,
      classId: record.classId,
      marks: isPlainRecord(record.marks) ? record.marks : {},
      closed: (record.closed === true && finalizedToday) || complete,
      ...((record.finalized === true || finalizationEvent) ? { finalized: true } : {}),
    }];
  }));
  return next;
}
function load() {
  try {
    const r = JSON.parse(localStorage.getItem(KEY));
    if (r && r.users) {
      return normalizeImportedData(r);
    }
  } catch { /* ignore invalid local data */ }
  return blank();
}
const omit = (o, k) => { const c = { ...o }; delete c[k]; return c; };
const saveError = 'تعذر حفظ التغيير في قاعدة البيانات. تحقق من الاتصال وقواعد Firebase.';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function AppProvider({ children }) {
  const localMode = !cloudEnabled && !import.meta.env.PROD;
  const [data, setData] = useState(() => localMode ? load() : blank());
  const [session, setSession] = useState(() => {
    if (cloudEnabled) return null;
    if (!localMode) return null;
    try { return sessionStorage.getItem(SKEY); } catch { return null; }
  });
  const [cloudUid, setCloudUid] = useState(null);
  const [cloudProfile, setCloudProfile] = useState(null);
  const [cloudReady, setCloudReady] = useState(!cloudEnabled);
  const [cloudInitialized, setCloudInitialized] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!cloudEnabled) return undefined;
    let live = true;
    const stopAuth = onAuthStateChanged(auth, (user) => {
      setCloudUid(user?.uid || null);
      if (!user) {
        setCloudProfile(null);
        setSession(null);
        setData(blank());
        try { sessionStorage.removeItem(SKEY); } catch { /* ignore */ }
      }
    });
    getSetupStatus().then((ready) => {
      if (!live) return;
      setCloudInitialized(ready);
      setCloudReady(true);
    }).catch(() => {
      if (!live) return;
      setErr('تعذر الاتصال بقاعدة البيانات. تحقق من إعداد Firebase.');
      setCloudInitialized(true);
      setCloudReady(true);
    });
    return () => { live = false; stopAuth(); };
  }, []);

  useEffect(() => {
    if (!cloudEnabled || !cloudUid) return undefined;
    let live = true;
    getCloudMember(cloudUid).then((profile) => {
      if (!live) return;
      if (!profile || profile.off) {
        setErr('هذا الحساب غير مفعّل. اطلب من أمين الخدمة مراجعته.');
        signOut(auth).catch(() => {});
        return;
      }
      const current = { ...profile, authId: cloudUid };
      setCloudProfile(current);
      setSession(current.username);
      setData((d) => ({ ...d, users: { ...d.users, [current.username]: current } }));
      try { sessionStorage.setItem(SKEY, current.username); } catch { /* ignore */ }
    }).catch(() => {
      if (live) setErr('تعذر قراءة حسابك من قاعدة البيانات.');
    });
    return () => { live = false; };
  }, [cloudUid]);

  useEffect(() => {
    if (!cloudEnabled || !cloudUid || !cloudProfile) return undefined;
    return watchCloudData({
      profile: cloudProfile,
      onData: (remote) => setData((d) => ({ ...d, ...remote })),
      onInitialized: setCloudInitialized,
      onError: (error) => {
        if (import.meta.env.DEV) console.error('Firestore synchronization failed:', error);
        setErr(error?.code === 'permission-denied'
          ? 'رفضت قواعد Firebase الوصول لبعض البيانات. انشر قواعد firestore.rules ثم أكمل ترحيل الخصوصية.'
          : error?.code === 'unavailable' || error?.code === 'network-request-failed'
            ? 'انقطع الاتصال بقاعدة البيانات. تحقق من الإنترنت ثم أعد المحاولة.'
            : error?.code === 'failed-precondition'
              ? 'تحتاج قاعدة Firebase إلى إعداد إضافي. افتح تفاصيل الخطأ في Console.'
              : 'تعذرت مزامنة بعض البيانات. أعد المحاولة أو راجع إعدادات Firebase.');
      },
    });
  }, [cloudUid, cloudProfile?.role, cloudProfile?.classId]);

  useEffect(() => {
    if (!localMode) return;
    try { localStorage.setItem(KEY, JSON.stringify(data)); setErr(''); }
    catch { setErr('تعذر الحفظ. مساحة المتصفح ممتلئة، احفظ نسخة احتياطية واحذف بعض الصور.'); }
  }, [data, localMode]);

  const me = session && data.users[session] && !data.users[session].off ? data.users[session] : null;
  const isAdmin = me?.role === 'admin';
  const canSrv = !!me && me.role !== 'servant';
  const canTakeAttendance = !!me;

  const run = async (fn) => {
    try { setErr(''); return await fn(); }
    catch (error) {
      setErr(error?.code === 'permission-denied'
        ? 'رفضت قواعد Firebase حفظ هذا التغيير. انشر آخر نسخة من firestore.rules ثم أعد المحاولة.'
        : error?.code === 'unavailable' || error?.code === 'network-request-failed'
          ? 'تعذر الاتصال بـ Firebase. تحقق من الإنترنت ثم أعد المحاولة.'
          : saveError);
      return null;
    }
  };

  const A = useMemo(() => ({
    addClass: (name) => run(async () => {
      const id = uid();
      if (cloudEnabled) await addCloudClass(id, name);
      setData((d) => ({ ...d, classes: { ...d.classes, [id]: { name } } }));
      return id;
    }),
    delClass: (id) => run(async () => {
      if (isFixedClassName(data.classes[id]?.name)) return false;
      if (cloudEnabled) await removeCloudClass(id);
      setData((d) => ({ ...d, classes: omit(d.classes, id) }));
      return true;
    }),
    saveUser: (un, u) => run(async () => {
      const old = data.users[un] || {};
      const patch = { ...old, ...u };
      if (cloudEnabled && old.authId) await updateCloudMember(old.authId, patch);
      setData((d) => ({ ...d, users: { ...d.users, [un]: patch } }));
    }),
    delUser: (un) => run(async () => {
      if (cloudEnabled) {
        const old = data.users[un];
        if (!old?.authId) throw new Error('Account ID is missing.');
        await deleteCloudMember(old.authId);
        setData((d) => ({ ...d, users: omit(d.users, un) }));
      } else setData((d) => ({ ...d, users: omit(d.users, un) }));
      return true;
    }),
    savePerson: (id, p) => run(async () => {
      const { addr, phone: oldPhone, birth: oldBirth, ...previous } = data.people[id] || {};
      const oldPrivate = data.privatePeople[id] || {};
      const classHistory = Array.isArray(previous.classHistory) ? previous.classHistory : [];
      const nextClassHistory = previous.classId && p.classId && previous.classId !== p.classId
        ? [...new Set([...classHistory, previous.classId])].slice(-50)
        : classHistory;
      const person = { ...previous, ...p, archived: p.archived === undefined ? previous.archived === true : p.archived === true, classHistory: nextClassHistory };
      const privateInfo = { classId: person.classId, phone: p.phone ?? oldPrivate.phone ?? oldPhone ?? '', birth: p.birth ?? oldPrivate.birth ?? oldBirth ?? '' };
      delete person.phone; delete person.birth; delete person.addr;
      if (cloudEnabled) await saveCloudPerson(id, person, privateInfo);
      setData((d) => ({ ...d,
        people: { ...d.people, [id]: person },
        privatePeople: { ...d.privatePeople, [id]: privateInfo },
      }));
    }),
    importPeople: (rows, classId) => run(async () => {
      const entries = rows.map((row) => {
        const id = uid();
        const person = { classId, name: row.name.trim(), kind: row.kind, photo: '', archived: false, classHistory: [] };
        const privateInfo = { classId, phone: row.phone.trim(), birth: row.birth || '' };
        return { id, person, privateInfo };
      });
      if (cloudEnabled) await importCloudPeople(entries);
      setData((d) => ({ ...d,
        people: { ...d.people, ...Object.fromEntries(entries.map(({ id, person }) => [id, person])) },
        privatePeople: { ...d.privatePeople, ...Object.fromEntries(entries.map(({ id, privateInfo }) => [id, privateInfo])) },
      }));
      return entries.length;
    }),
    delPerson: (id) => run(async () => {
      const classId = data.people[id]?.classId;
      if (cloudEnabled) await removeCloudPerson(id, classId);
      setData((d) => ({ ...d, people: omit(d.people, id) }));
    }),
    saveFollowup: (personId, classId, status, note, assignedTo, dueDate) => run(async () => {
      const key = `${classId}_${personId}`;
      if (cloudEnabled) await saveCloudFollowup(personId, classId, status, note, assignedTo, dueDate);
      setData((d) => ({ ...d, followups: { ...d.followups, [key]: { personId, classId, status, note: note.trim(), assignedTo, dueDate, updatedBy: cloudProfile?.authId || session, updatedAt: new Date().toISOString() } } }));
    }),
    mark: (date, cls, ids, v, tog) => run(async () => {
      const key = date + '_' + cls;
      if (data.att[key]?.closed === true && me?.role !== 'admin') throw new Error('Attendance is finalized.');
      if (cloudEnabled) {
        const record = await markCloudAttendance(date, cls, ids, v, tog, data.att[key]?.marks || {});
        setData((d) => ({ ...d, att: { ...d.att, [key]: record } }));
      } else setData((d) => {
        const old = d.att[key]?.marks || {};
        const marks = { ...old };
        ids.forEach((id) => { marks[id] = tog && old[id] === v ? '' : v; });
        const changes = ids.map((id) => ({ personId: id, from: old[id] || '', to: marks[id] }));
        const event = { id: uid(), date, classId: cls, actorUid: session, action: 'mark', changes, createdAt: new Date().toISOString() };
        return { ...d, att: { ...d.att, [key]: { date, classId: cls, marks, closed: false } }, audit: [event, ...d.audit].slice(0, 200) };
      });
    }),
    closeAttendance: (date, cls, closed) => run(async () => {
      const key = date + '_' + cls;
      if (cloudEnabled) await closeCloudAttendance(date, cls, closed);
      setData((d) => {
        const event = { id: uid(), date, classId: cls, actorUid: session, action: closed ? 'finalize' : 'reopen', changes: [], createdAt: new Date().toISOString() };
        return { ...d, att: { ...d.att, [key]: { ...d.att[key], date, classId: cls, closed: !!closed, finalized: !!closed } },
          audit: cloudEnabled ? d.audit : [event, ...d.audit].slice(0, 200) };
      });
    }),
    deleteAttendanceAuditMonth: (month) => run(async () => {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Invalid audit month.');
      if (cloudEnabled) return deleteCloudAttendanceAuditMonth(month);
      const remaining = data.audit.filter((event) => !event.date?.startsWith(`${month}-`));
      const deleted = data.audit.length - remaining.length;
      setData((d) => ({ ...d, audit: d.audit.filter((event) => !event.date?.startsWith(`${month}-`)) }));
      return deleted;
    }),
    migratePrivacy: () => run(async () => {
      const affected = cloudEnabled ? await migrateCloudPeoplePrivacy() : Object.entries(data.people).filter(([, p]) => 'addr' in p || 'phone' in p || 'birth' in p).length;
      setData((d) => {
        const privatePeople = { ...d.privatePeople };
        const people = Object.fromEntries(Object.entries(d.people).map(([id, person]) => {
          const { addr, phone, birth, ...safe } = person || {};
          if (!privatePeople[id]) privatePeople[id] = { classId: person?.classId, phone: phone || '', birth: birth || '' };
          return [id, safe];
        }));
        return { ...d, people, privatePeople };
      });
      return affected;
    }),
    migrateLegacyAttendance: () => run(async () => {
      const migrations = Object.entries(data.att).filter(([key, record]) => {
        if (!record || record.closed !== undefined || record.date === cairoToday()) return false;
        const ids = [
          ...Object.entries(data.people).filter(([, person]) => person.classId === record.classId && person.archived !== true).map(([id]) => id),
          ...Object.entries(data.users).filter(([, user]) => user.classId === record.classId && user.role !== 'admin' && !user.off).map(([id]) => id),
        ];
        return ids.length > 0 && ids.every((id) => ['p', 'a', 'e'].includes(record.marks?.[id]));
      });
      for (const [key, record] of migrations) {
        if (cloudEnabled) await closeCloudAttendance(record.date, record.classId, true);
        setData((d) => ({ ...d, att: { ...d.att, [key]: { ...d.att[key], closed: true, finalized: true } } }));
      }
      return migrations.length;
    }),
    setCfg: (patch) => run(async () => {
      if (cloudEnabled) await updateCloudConfig(patch);
      setData((d) => ({ ...d, cfg: { ...d.cfg, ...patch } }));
    }),
    importData: async (source) => {
      if (!cloudEnabled) {
        const next = normalizeImportedData(source);
        setData(next);
        return { ignoredAccounts: 0 };
      }
      return run(async () => {
        const normalized = normalizeImportedData(source);
        const { ignoredAccounts, ...next } = await importCloudBackup(normalized, cloudProfile, blank());
        setData(next);
        return { ignoredAccounts };
      });
    },
  }), [data, cloudProfile]);

  const makeUser = async ({ name, username, password, role, classId }) => run(async () => {
    if (cloudEnabled) {
      const result = await createCloudMember({ name, username, password, role, classId });
      const profile = result.profile;
      setData((d) => ({ ...d, users: { ...d.users, [username]: profile } }));
      return profile;
    }
    const salt = passwordSalt();
    const user = { name, username, role, classId: role === 'admin' ? '' : classId, salt, hash: await hash(salt, password), off: false };
    setData((d) => ({ ...d, users: { ...d.users, [username]: { ...d.users[username], ...user } } }));
    return user;
  });

  const setPassword = async (un, password) => {
    if (cloudEnabled) throw new Error('غيّر كلمة المرور من ملف الحساب نفسه.');
    const salt = passwordSalt();
    const user = { salt, hash: await hash(salt, password) };
    setData((d) => ({ ...d, users: { ...d.users, [un]: { ...d.users[un], ...user } } }));
  };

  const changePassword = async (un, oldPassword, newPassword) => {
    if (cloudEnabled) {
      if (un !== session) throw new Error('غيّر كل مستخدم كلمة مروره من ملفه الشخصي.');
      await changeCloudPassword(oldPassword, newPassword);
      return;
    }
    const user = data.users[un];
    if (!user || !(await verifyHash(user.salt, oldPassword, user.hash)).valid) throw new Error('كلمة المرور الحالية غير صحيحة.');
    await setPassword(un, newPassword);
  };

  const setupAdmin = async (form) => {
    if (cloudEnabled) {
      const result = await setupCloudAdmin({ ...form, blankData: blank() });
      setCloudUid(result.uid);
      setCloudProfile(result.profile);
      setCloudInitialized(true);
      setSession(form.username);
      setData((d) => ({ ...d, users: { ...d.users, [form.username]: result.profile } }));
      try { sessionStorage.setItem(SKEY, form.username); } catch { /* ignore */ }
      return true;
    }
    await makeUser({ ...form, role: 'admin' });
    setSession(form.username);
    try { sessionStorage.setItem(SKEY, form.username); } catch { /* ignore */ }
  };

  const login = async (username, password) => {
    const identifier = username.trim().toLowerCase();
    if (cloudEnabled) {
      const result = await loginCloud(identifier, password);
      if (!result) return false;
      const un = result.profile.username;
      setCloudUid(result.uid);
      setCloudProfile(result.profile);
      setData((d) => ({ ...d, users: { ...d.users, [un]: result.profile } }));
      setSession(un);
      try { sessionStorage.setItem(SKEY, un); } catch { /* ignore */ }
      return true;
    }
    const user = data.users[un];
    if (!user || user.off) return false;
    const verified = await verifyHash(user.salt, password, user.hash);
    if (!verified.valid) return false;
    if (verified.needsUpgrade) await setPassword(un, password);
    setSession(un);
    try { sessionStorage.setItem(SKEY, un); } catch { /* ignore */ }
    return true;
  };

  const completeMfaLogin = async (resolver, code) => {
    const result = await loginCloudWithTotp(resolver, code);
    if (!result) return false;
    const un = result.profile.username;
    setCloudUid(result.uid);
    setCloudProfile(result.profile);
    setData((d) => ({ ...d, users: { ...d.users, [un]: result.profile } }));
    setSession(un);
    try { sessionStorage.setItem(SKEY, un); } catch { /* ignore */ }
    return true;
  };

  const logout = useCallback(() => {
    setSession(null);
    setCloudProfile(null);
    setCloudUid(null);
    setData(blank());
    try { sessionStorage.removeItem(SKEY); } catch { /* ignore */ }
    if (cloudEnabled) signOut(auth).catch(() => {});
  }, []);

  return (
    <Ctx.Provider value={{
      data, me, isAdmin, canSrv, canTakeAttendance, session, err, login, logout,
      makeUser, setupAdmin, setPassword, changePassword, completeMfaLogin,
      cloudEnabled, cloudReady, cloudInitialized,
      ...A,
    }}>
      {children}
    </Ctx.Provider>
  );
}
