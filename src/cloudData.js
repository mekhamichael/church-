import {
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  getMultiFactorResolver,
  multiFactor,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  TotpMultiFactorGenerator,
  updatePassword,
  verifyBeforeUpdateEmail,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, cloudEnabled, db, getSecondaryAuth, authEmail } from './firebase.js';

const mainRef = () => doc(db, 'school', 'main');
const memberRef = (id) => doc(db, 'members', id);
const cleanUser = (u) => {
  const { hash, salt, ...safe } = u || {};
  return safe;
};

export { cloudEnabled, onAuthStateChanged, signOut };

export async function getSetupStatus() {
  if (!cloudEnabled) return false;
  const snap = await getDoc(doc(db, 'meta', 'status'));
  return snap.exists() && snap.data().initialized === true;
}

export async function getCloudMember(id) {
  const snap = await getDoc(memberRef(id));
  return snap.exists() ? { ...snap.data(), authId: snap.id } : null;
}

export async function loginCloud(identifier, password) {
  const value = identifier.trim();
  const email = value.includes('@') ? value.toLowerCase() : authEmail(value);
  let credential;
  try {
    credential = await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    if (error?.code === 'auth/multi-factor-auth-required') error.mfaResolver = getMultiFactorResolver(auth, error);
    throw error;
  }
  return finishCloudLogin(credential);
}

async function finishCloudLogin(credential) {
  if (!credential.user.email?.endsWith('.invalid') && !credential.user.emailVerified) {
    await sendEmailVerification(credential.user).catch(() => {});
    await signOut(auth);
    const error = new Error('Email verification required.');
    error.code = 'auth/email-not-verified';
    throw error;
  }
  const profile = await getCloudMember(credential.user.uid);
  if (!profile || profile.off) {
    await signOut(auth);
    return null;
  }
  return { uid: credential.user.uid, profile };
}

export async function loginCloudWithTotp(resolver, code) {
  const hint = resolver.hints.find((factor) => factor.factorId === TotpMultiFactorGenerator.FACTOR_ID);
  if (!hint) throw new Error('No TOTP factor is enrolled for this account.');
  const assertion = TotpMultiFactorGenerator.assertionForSignIn(hint.uid, code.trim());
  return finishCloudLogin(await resolver.resolveSignIn(assertion));
}

export async function startCloudTotpEnrollment() {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in before enrolling an MFA factor.');
  const secret = await TotpMultiFactorGenerator.generateSecret(await multiFactor(user).getSession());
  return { secret, key: secret.secretKey, account: user.email || user.uid };
}

export async function reauthenticateCloudUser(password) {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('Sign in before continuing.');
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
}

export async function finishCloudTotpEnrollment(secret, code) {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in before enrolling an MFA factor.');
  const assertion = TotpMultiFactorGenerator.assertionForEnrollment(secret, code.trim());
  await multiFactor(user).enroll(assertion, 'Authenticator app');
}

export async function removeCloudTotpFactor(uid) {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in before removing an MFA factor.');
  await multiFactor(user).unenroll(uid);
}

export function cloudTotpFactors() {
  return auth?.currentUser ? multiFactor(auth.currentUser).enrolledFactors.filter((factor) => factor.factorId === TotpMultiFactorGenerator.FACTOR_ID) : [];
}

export async function requestCloudPasswordReset(email) {
  await sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

export async function requestCloudEmailChange(email) {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in before changing the recovery email.');
  await verifyBeforeUpdateEmail(user, email.trim().toLowerCase());
}

export async function setupCloudAdmin({ name, username, email, password, blankData }) {
  const credential = await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  const profile = {
    username,
    name,
    role: 'admin',
    classId: '',
    birth: '',
    photo: '',
    off: false,
  };

  try {
    const batch = writeBatch(db);
    batch.set(memberRef(credential.user.uid), profile);
    batch.set(mainRef(), {
      classes: {},
      cfg: blankData.cfg,
      createdBy: credential.user.uid,
    });
    batch.set(doc(db, 'meta', 'status'), { initialized: true });
    await batch.commit();
  } catch (error) {
    try { await deleteDoc(memberRef(credential.user.uid)); } catch { /* keep original error */ }
    try { await deleteUser(credential.user); } catch { /* account cleanup may require a retry */ }
    throw error;
  }

  try { await sendEmailVerification(credential.user); }
  catch (cause) {
    await signOut(auth);
    const error = new Error('Could not send the administrator verification email.');
    error.code = 'auth/email-verification-send-failed';
    error.cause = cause;
    throw error;
  }
  await signOut(auth);
  return { uid: credential.user.uid, profile: { ...profile, authId: credential.user.uid }, verificationSent: true };
}

export async function createCloudMember({ name, username, email, password, role, classId }) {
  const secondaryAuth = getSecondaryAuth();
  let credential;
  try {
    credential = await createUserWithEmailAndPassword(secondaryAuth, email.trim().toLowerCase(), password);
    const profile = {
      username,
      name,
      role,
      classId: role === 'admin' ? '' : classId,
      birth: '',
      photo: '',
      off: false,
    };
    await setDoc(memberRef(credential.user.uid), profile);
    let verificationSent = true;
    try { await sendEmailVerification(credential.user); } catch { verificationSent = false; }
    return { profile: { ...profile, authId: credential.user.uid }, verificationSent };
  } catch (error) {
    if (credential?.user) {
      try { await deleteUser(credential.user); } catch { /* account cleanup may require a retry */ }
    }
    throw error;
  } finally {
    await signOut(secondaryAuth).catch(() => {});
  }
}

export async function updateCloudMember(id, patch) {
  const update = cleanUser(patch);
  delete update.authId;
  await updateDoc(memberRef(id), update);
}

export async function addCloudClass(id, name) {
  await updateDoc(mainRef(), new FieldPath('classes', id), { name });
}

export async function removeCloudClass(id) {
  await updateDoc(mainRef(), new FieldPath('classes', id), deleteField());
}

export async function saveCloudPerson(id, person, privateInfo) {
  const publicPerson = {
    classId: person.classId, name: person.name, kind: person.kind, photo: person.photo || '',
    archived: person.archived === true,
    classHistory: Array.isArray(person.classHistory) ? [...new Set(person.classHistory.filter((classId) => typeof classId === 'string'))].slice(-50) : [],
  };
  const privatePerson = { classId: person.classId, phone: privateInfo.phone || '', birth: privateInfo.birth || '' };
  const batch = writeBatch(db);
  batch.set(doc(db, 'people', id), publicPerson);
  batch.set(doc(db, 'privatePeople', id), privatePerson);
  await batch.commit();
}

export async function importCloudPeople(entries) {
  for (let i = 0; i < entries.length; i += 200) {
    const batch = writeBatch(db);
    entries.slice(i, i + 200).forEach(({ id, person, privateInfo }) => {
      batch.set(doc(db, 'people', id), {
        classId: person.classId, name: person.name, kind: person.kind, photo: '', archived: false, classHistory: [],
      });
      batch.set(doc(db, 'privatePeople', id), {
        classId: privateInfo.classId, phone: privateInfo.phone || '', birth: privateInfo.birth || '',
      });
    });
    await batch.commit();
  }
}

export async function removeCloudPerson(id, classId) {
  await deleteDoc(doc(db, 'people', id));
  await deleteDoc(doc(db, 'privatePeople', id)).catch(() => {});
  if (classId) await deleteDoc(doc(db, 'absenceFollowups', `${classId}_${id}`));
}

export async function saveCloudFollowup(personId, classId, status, note, assignedTo, dueDate) {
  await setDoc(doc(db, 'absenceFollowups', `${classId}_${personId}`), {
    personId, classId, status, note: note.trim(), assignedTo: assignedTo || '', dueDate: dueDate || '',
    updatedBy: auth.currentUser.uid, updatedAt: serverTimestamp(),
  });
}

export async function markCloudAttendance(date, classId, ids, value, toggle, currentMarks) {
  const recordRef = doc(db, 'attendance', `${date}_${classId}`);
  const auditRef = doc(collection(db, 'attendanceAudit'));
  return runTransaction(db, async (transaction) => {
    const snap = await transaction.get(recordRef);
    if (snap.exists() && snap.data().closed === true) throw new Error('Attendance is finalized.');
    const marks = { ...(snap.exists() ? snap.data().marks || {} : currentMarks || {}) };
    ids.forEach((id) => { marks[id] = toggle && marks[id] === value ? '' : value; });
    const changes = ids.map((id) => ({ personId: id, from: (snap.exists() ? snap.data().marks?.[id] : currentMarks?.[id]) || '', to: marks[id] }));
    const record = { date, classId, marks, closed: false };
    transaction.set(recordRef, record);
    transaction.set(auditRef, { date, classId, actorUid: auth.currentUser.uid, action: 'mark', changes, createdAt: serverTimestamp() });
    return record;
  });
}

export async function closeCloudAttendance(date, classId, closed) {
  const recordRef = doc(db, 'attendance', `${date}_${classId}`);
  const auditRef = doc(collection(db, 'attendanceAudit'));
  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(recordRef);
    if (!snap.exists()) throw new Error('Create the attendance record before finalizing it.');
    if ((snap.data().closed === true) === !!closed) return;
    transaction.update(recordRef, { closed: !!closed });
    transaction.set(auditRef, {
      date, classId, actorUid: auth.currentUser.uid,
      action: closed ? 'finalize' : 'reopen', changes: [], createdAt: serverTimestamp(),
    });
  });
}

export async function migrateCloudPeoplePrivacy() {
  const snap = await getDocs(collection(db, 'people'));
  const docs = snap.docs.filter((item) => {
    const person = item.data();
    return Object.prototype.hasOwnProperty.call(person, 'addr') ||
      Object.prototype.hasOwnProperty.call(person, 'phone') ||
      Object.prototype.hasOwnProperty.call(person, 'birth');
  });
  for (let i = 0; i < docs.length; i += 200) {
    const batch = writeBatch(db);
    docs.slice(i, i + 200).forEach((item) => {
      const person = item.data();
      batch.set(doc(db, 'privatePeople', item.id), { classId: person.classId, phone: person.phone || '', birth: person.birth || '' });
      batch.set(item.ref, {
        classId: person.classId, name: person.name, kind: person.kind, photo: person.photo || '',
        archived: person.archived === true,
        classHistory: Array.isArray(person.classHistory) ? [...new Set(person.classHistory.filter((classId) => typeof classId === 'string'))].slice(-50) : [],
      });
    });
    await batch.commit();
  }
  return docs.length;
}

export async function updateCloudConfig(patch) {
  const entries = Object.entries(patch);
  if (!entries.length) return;
  await updateDoc(mainRef(), ...entries.flatMap(([key, value]) => [new FieldPath('cfg', key), value]));
}

export function watchCloudData({ profile, onData, onInitialized, onError }) {
  let main = { classes: {}, cfg: {} };
  let users = {};
  let people = {};
  let att = {};
  let audit = [];
  let followups = {};
  let privatePeople = {};
  let mainSeen = false;
  const emit = () => onData({ ...main, users, people, privatePeople, att, audit, followups });
  const memberCollection = collection(db, 'members');
  const peopleCollection = collection(db, 'people');
  const attendanceCollection = collection(db, 'attendance');
  const scoped = profile.role !== 'admin';
  const memberQuery = scoped ? query(memberCollection, where('classId', '==', profile.classId || '')) : memberCollection;
  const peopleQuery = scoped ? query(peopleCollection, where('classId', '==', profile.classId || '')) : peopleCollection;
  const attendanceQuery = scoped ? query(attendanceCollection, where('classId', '==', profile.classId || '')) : attendanceCollection;

  const stops = [
    onSnapshot(memberRef(profile.authId), (snap) => {
      const current = snap.exists() ? snap.data() : null;
      if (!current || current.off === true || current.role !== profile.role || current.classId !== profile.classId) {
        signOut(auth).catch(() => {});
      }
    }, onError),
    onSnapshot(mainRef(), (snap) => {
      mainSeen = snap.exists();
      main = snap.exists() ? { classes: {}, cfg: {}, ...snap.data() } : { classes: {}, cfg: {} };
      onInitialized(mainSeen);
      emit();
    }, onError),
    onSnapshot(memberQuery, (snap) => {
      users = Object.fromEntries(snap.docs.map((item) => {
        const user = item.data();
        return [user.username, { ...user, authId: item.id }];
      }));
      emit();
    }, onError),
    onSnapshot(peopleQuery, (snap) => {
      people = Object.fromEntries(snap.docs.map((item) => [item.id, item.data()]));
      emit();
    }, onError),
    onSnapshot(attendanceQuery, (snap) => {
      att = Object.fromEntries(snap.docs.map((item) => {
        const record = item.data();
        return [`${record.date}_${record.classId}`, record];
      }));
      emit();
    }, onError),
  ];

  if (profile.role === 'admin') {
    stops.push(onSnapshot(query(collection(db, 'attendanceAudit'), orderBy('createdAt', 'desc'), limit(200)), (snap) => {
      audit = snap.docs.map((item) => ({ id: item.id, ...item.data() }));
      emit();
    }, onError));
  }

  if (profile.role !== 'servant') {
    const privateCollection = collection(db, 'privatePeople');
    const privateQuery = scoped ? query(privateCollection, where('classId', '==', profile.classId || '')) : privateCollection;
    stops.push(onSnapshot(privateQuery, (snap) => {
      privatePeople = Object.fromEntries(snap.docs.map((item) => [item.id, item.data()]));
      emit();
    }, onError));
    const followupCollection = collection(db, 'absenceFollowups');
    const followupQuery = scoped ? query(followupCollection, where('classId', '==', profile.classId || '')) : followupCollection;
    stops.push(onSnapshot(followupQuery, (snap) => {
      followups = Object.fromEntries(snap.docs.map((item) => [item.id, item.data()]));
      emit();
    }, onError));
  }

  return () => stops.forEach((stop) => stop());
}

export async function changeCloudPassword(oldPassword, newPassword) {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('سجّل الدخول مرة أخرى ثم حاول تغيير كلمة المرور.');
  const credential = EmailAuthProvider.credential(user.email, oldPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

async function deleteInBatches(collectionName) {
  const snap = await getDocs(collection(db, collectionName));
  for (let i = 0; i < snap.docs.length; i += 450) {
    const batch = writeBatch(db);
    snap.docs.slice(i, i + 450).forEach((item) => batch.delete(item.ref));
    await batch.commit();
  }
}

async function setInBatches(collectionName, entries) {
  for (let i = 0; i < entries.length; i += 450) {
    const batch = writeBatch(db);
    entries.slice(i, i + 450).forEach(([id, value]) => batch.set(doc(db, collectionName, id), value));
    await batch.commit();
  }
}

export async function importCloudBackup(source, currentProfile, blankData) {
  const raw = { ...blankData, ...source, cfg: { ...blankData.cfg, ...source.cfg } };
  const classes = Object.fromEntries(Object.entries(raw.classes || {}).map(([id, item]) => [id, { name: item.name }]));
  const privatePeople = {};
  const people = Object.fromEntries(Object.entries(raw.people || {}).map(([id, person]) => {
    const details = raw.privatePeople?.[id] || person || {};
    privatePeople[id] = { classId: person.classId, phone: details.phone || '', birth: details.birth || '' };
    return [id, {
      classId: person.classId, name: person.name, kind: person.kind, photo: person.photo || '',
      archived: person.archived === true,
      classHistory: Array.isArray(person.classHistory) ? [...new Set(person.classHistory.filter((classId) => typeof classId === 'string'))].slice(-50) : [],
    }];
  }));
  const att = Object.fromEntries(Object.entries(raw.att || {}).map(([id, record]) => [id, {
    date: record.date, classId: record.classId, marks: { ...(record.marks || {}) }, closed: record.closed === true,
  }]));
  const incoming = {
    ...blankData,
    ...raw,
    classes,
    people,
    privatePeople,
    att,
    cfg: {
      start: raw.cfg?.start || blankData.cfg.start,
      off: Array.isArray(raw.cfg?.off) ? raw.cfg.off : [],
      org: typeof raw.cfg?.org === 'string' ? raw.cfg.org : blankData.cfg.org,
    },
  };
  const sourceUsers = incoming.users || {};

  await deleteInBatches('people');
  await deleteInBatches('privatePeople');
  await deleteInBatches('attendance');
  await deleteInBatches('absenceFollowups');
  const followups = Object.fromEntries(Object.entries(incoming.followups || {}).map(([id, followup]) => [id, {
    personId: followup.personId,
    classId: followup.classId,
    status: followup.status,
    note: String(followup.note || '').slice(0, 240),
    assignedTo: String(followup.assignedTo || '').slice(0, 20),
    dueDate: String(followup.dueDate || ''),
    updatedBy: currentProfile.authId,
    updatedAt: serverTimestamp(),
  }]));
  await setInBatches('people', Object.entries(people));
  await setInBatches('privatePeople', Object.entries(privatePeople));
  await setInBatches('attendance', Object.entries(incoming.att || {}));
  await setInBatches('absenceFollowups', Object.entries(followups));
  await setDoc(mainRef(), { classes: incoming.classes || {}, cfg: incoming.cfg });
  await setDoc(doc(db, 'meta', 'status'), { initialized: true });

  const ignoredAccounts = Object.keys(sourceUsers).filter((username) => username !== currentProfile.username).length;
  return {
    ...incoming,
    people,
    privatePeople,
    followups: Object.fromEntries(Object.entries(followups).map(([id, item]) => [id, { ...item, updatedAt: new Date().toISOString() }])),
    audit: [],
    users: { [currentProfile.username]: { ...currentProfile } },
    ignoredAccounts,
  };
}
