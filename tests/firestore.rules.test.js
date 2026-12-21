import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';

const projectId = 'demo-sunday-school-security';
const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
let env;

before(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { rules } });
});

after(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const member = (username, role, classId) => ({ username, name: username, role, classId, birth: '', photo: '', off: false });
    await setDoc(doc(db, 'members/admin'), member('admin', 'admin', ''));
    await setDoc(doc(db, 'members/leader-a'), member('leader-a', 'leader', 'class-a'));
    await setDoc(doc(db, 'members/servant-a'), member('servant-a', 'servant', 'class-a'));
    await setDoc(doc(db, 'members/leader-b'), member('leader-b', 'leader', 'class-b'));
    await setDoc(doc(db, 'people/child-a'), { classId: 'class-a', name: 'Child A', kind: 'm', photo: '' });
    await setDoc(doc(db, 'privatePeople/child-a'), { classId: 'class-a', phone: '01000000000', birth: '2015-01-01' });
    await setDoc(doc(db, 'attendance/2026-12-18_class-a'), {
      date: '2026-12-18', classId: 'class-a', marks: { 'child-a': 'p' }, closed: false,
    });
    await setDoc(doc(db, 'attendance/2026-12-11_class-a'), {
      date: '2026-12-11', classId: 'class-a', marks: { 'child-a': 'a' }, closed: true,
    });
  });
});

test('a class leader can mark attendance for their class', async () => {
  const db = env.authenticatedContext('leader-a').firestore();
  await assertSucceeds(setDoc(doc(db, 'attendance/2026-12-25_class-a'), {
    date: '2026-12-25', classId: 'class-a', marks: { 'child-a': 'p' }, closed: false,
  }));
});

test('a class leader cannot create an already finalized attendance record', async () => {
  const db = env.authenticatedContext('leader-a').firestore();
  await assertFails(setDoc(doc(db, 'attendance/2026-12-25_class-a'), {
    date: '2026-12-25', classId: 'class-a', marks: { 'child-a': 'p' }, closed: true,
  }));
});

test('a servant can mark attendance for their class but cannot finalize or delete accounts', async () => {
  const db = env.authenticatedContext('servant-a').firestore();
  await assertSucceeds(setDoc(doc(db, 'attendance/2026-12-25_class-a'), {
    date: '2026-12-25', classId: 'class-a', marks: { 'child-a': 'a' }, closed: false,
  }));
  await assertSucceeds(updateDoc(doc(db, 'attendance/2026-12-18_class-a'), { marks: { 'child-a': 'a' } }));
  await assertFails(updateDoc(doc(db, 'attendance/2026-12-18_class-a'), { closed: true }));
  await assertFails(deleteDoc(doc(db, 'members/servant-a')));
});

test('a leader cannot write another class or an unsupported mark', async () => {
  const db = env.authenticatedContext('leader-a').firestore();
  await assertFails(setDoc(doc(db, 'attendance/2026-12-25_class-b'), {
    date: '2026-12-25', classId: 'class-b', marks: { 'child-a': 'p' }, closed: false,
  }));
  await assertFails(setDoc(doc(db, 'attendance/2026-12-25_class-a'), {
    date: '2026-12-25', classId: 'class-a', marks: { 'child-a': 'maybe' }, closed: false,
  }));
});

test('only an admin can reopen a finalized attendance record', async () => {
  const leader = env.authenticatedContext('leader-a').firestore();
  const admin = env.authenticatedContext('admin').firestore();
  await assertFails(updateDoc(doc(leader, 'attendance/2026-12-11_class-a'), { closed: false }));
  await assertSucceeds(updateDoc(doc(admin, 'attendance/2026-12-11_class-a'), { closed: false }));
});

test('a leader can save a bounded follow-up note for their class', async () => {
  const db = env.authenticatedContext('leader-a').firestore();
  await assertSucceeds(setDoc(doc(db, 'absenceFollowups/class-a_child-a'), {
    personId: 'child-a', classId: 'class-a', status: 'contacted', note: 'تم التواصل', assignedTo: 'leader-a', dueDate: '2026-12-25',
    updatedBy: 'leader-a', updatedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(db, 'absenceFollowups/class-a_child-a'), {
    personId: 'child-a', classId: 'class-a', status: 'contacted', note: 'x'.repeat(241), assignedTo: 'leader-a', dueDate: '',
    updatedBy: 'leader-a', updatedAt: serverTimestamp(),
  }));
});

test('a leader can append audit events but cannot edit them', async () => {
  const db = env.authenticatedContext('leader-a').firestore();
  const event = doc(db, 'attendanceAudit/event-1');
  await assertSucceeds(setDoc(event, {
    date: '2026-12-18', classId: 'class-a', actorUid: 'leader-a', action: 'mark',
    changes: [{ personId: 'child-a', from: 'p', to: 'a' }], createdAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(event, { action: 'reopen' }));
});

test('person documents reject address fields', async () => {
  const db = env.authenticatedContext('leader-a').firestore();
  await assertFails(setDoc(doc(db, 'people/child-b'), {
    classId: 'class-a', name: 'Child B', kind: 'm', photo: '', addr: 'not allowed',
  }));
});

test('servants cannot read the separate phone and birth records', async () => {
  const servant = env.authenticatedContext('servant-a').firestore();
  const leader = env.authenticatedContext('leader-a').firestore();
  await assertFails(updateDoc(doc(servant, 'privatePeople/child-a'), { phone: '01000000001' }));
  await assertFails(getDoc(doc(servant, 'privatePeople/child-a')));
  await assertSucceeds(getDoc(doc(leader, 'privatePeople/child-a')));
  await assertFails(updateDoc(doc(leader, 'privatePeople/child-a'), { birth: 'not-a-date' }));
});

test('legacy public records with private fields are visible only to admins', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'people/legacy-child'), {
      classId: 'class-a', name: 'Legacy Child', kind: 'm', photo: '', phone: '01000000000', birth: '2015-01-01', addr: 'old',
    });
  });
  const leader = env.authenticatedContext('leader-a').firestore();
  const admin = env.authenticatedContext('admin').firestore();
  await assertFails(getDoc(doc(leader, 'people/legacy-child')));
  await assertSucceeds(getDoc(doc(admin, 'people/legacy-child')));
});
