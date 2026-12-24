import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store.jsx';
import { Avatar, Empty } from '../ui.jsx';
import { sortedClasses, className } from '../logic.js';
import { fmtY, ROLE, resizePhoto, uid, validName, validOptionalBirthDate, validOptionalPhone } from '../utils.js';

function detectCsvDelimiter(text) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (let i = 0; i < text.length && text[i] !== '\n' && text[i] !== '\r'; i++) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') { i++; continue; }
    if (char === '"') { quoted = !quoted; continue; }
    if (!quoted && Object.prototype.hasOwnProperty.call(counts, char)) counts[char]++;
  }
  const [delimiter, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return count ? delimiter : ',';
}

function parseCsv(text) {
  const input = text.replace(/^\uFEFF/, '');
  const delimiter = detectCsvDelimiter(input);
  const rows = [];
  let row = [], value = '', quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { value += '"'; i++; }
      else if (char === '"') quoted = false;
      else value += char;
    } else if (char === '"' && value === '') quoted = true;
    else if (char === delimiter) { row.push(value.trim()); value = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i++;
      row.push(value.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = []; value = '';
    } else value += char;
  }
  if (quoted) throw new Error('تأكد أن كل علامة اقتباس في الملف مغلقة.');
  row.push(value.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

const normalizedName = (value) => value.trim().toLocaleLowerCase('ar').replace(/\s+/g, ' ');
const csvHeader = (value) => value.trim().toLocaleLowerCase('ar').replace(/[\s_-]+/g, '');
const headerAliases = {
  name: ['name', 'student', 'person', 'الاسم', 'اسم المخدوم', 'اسم الطالب'],
  phone: ['phone', 'mobile', 'telephone', 'موبايلوليالامر', 'الهاتف', 'رقمالهاتف', 'الموبايل'],
  birth: ['birth', 'birthdate', 'dob', 'تاريخالميلاد', 'الميلاد'],
  kind: ['kind', 'type', 'category', 'النوع', 'الفئة'],
};

function readPeopleCsv(text, data, classId) {
  const matrix = parseCsv(text);
  if (matrix.length < 2) throw new Error('الملف يحتاج صف عناوين وصفًا واحدًا على الأقل.');
  const headers = matrix[0].map(csvHeader);
  const indexes = Object.fromEntries(Object.entries(headerAliases).map(([key, aliases]) => [key, headers.findIndex((header) => aliases.some((alias) => csvHeader(alias) === header))]));
  if (indexes.name < 0) throw new Error('أضف عمودًا باسم «الاسم» أو «name» في أول صف.');
  const body = matrix.slice(1).filter((cells) => cells.some(Boolean));
  if (body.length > 200) throw new Error('الاستيراد الواحد يقبل حتى ٢٠٠ اسم. قسّم الملف إلى ملفات أصغر.');
  const seen = new Set(Object.values(data.people).filter((person) => person.classId === classId).map((person) => normalizedName(person.name || '')));
  return body.map((cells, index) => {
    const cell = (key) => indexes[key] < 0 ? '' : cells[indexes[key]] || '';
    const name = cell('name');
    const phone = cell('phone');
    const birth = cell('birth');
    const rawKind = cell('kind').trim().toLowerCase();
    const kind = ['s', 'servant', 'خادم'].includes(rawKind) ? 's' : 'm';
    let error = validName(name) || validOptionalPhone(phone) || validOptionalBirthDate(birth);
    if (!error && rawKind && !['s', 'servant', 'خادم', 'm', 'member', 'مخدوم'].includes(rawKind)) error = 'نوع غير معروف؛ اكتب مخدوم أو خادم.';
    const duplicateKey = normalizedName(name);
    if (!error && seen.has(duplicateKey)) error = 'اسم مكرر في الفصل أو في الملف';
    if (!error) seen.add(duplicateKey);
    return { line: index + 2, name, phone, birth, kind, error };
  });
}

export default function People({ params, open }) {
  const { data, me, isAdmin, canSrv, savePerson, importPeople, cloudEnabled } = useApp();
  const classes = sortedClasses(data);
  const [cls0, setCls] = useState(params.cls || '');
  const cls = isAdmin ? (data.classes[cls0] ? cls0 : classes[0]) : me.classId;
  const [edit, setEdit] = useState(params.edit || '');
  const editFormRef = useRef(null);
  const e = data.people[edit] || {};
  const privateE = data.privatePeople[edit] || {};
  const [f, setF] = useState({ name: e.name || '', phone: privateE.phone || '', birth: privateE.birth || '', kind: e.kind === 's' ? 's' : 'm', classId: e.classId || cls || '' });
  const [photo, setPhoto] = useState(undefined);
  const [msg, setMsg] = useState('');
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [showArchived, setShowArchived] = useState(false);
  const [csvPreview, setCsvPreview] = useState(null);
  const [csvMessage, setCsvMessage] = useState('');
  const set = (k) => (ev) => { setF({ ...f, [k]: ev.target.value }); setMsg(''); };

  useEffect(() => {
    if (!edit) return undefined;
    const frame = requestAnimationFrame(() => editFormRef.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    }));
    return () => cancelAnimationFrame(frame);
  }, [edit]);

  const ids = useMemo(() => Object.keys(data.people).filter((id) => {
    const person = data.people[id];
    return person.classId === cls && (showArchived || person.archived !== true) &&
      (kindFilter === 'all' || (kindFilter === 's' ? person.kind === 's' : person.kind !== 's')) &&
      (person.name || '').toLocaleLowerCase('ar').includes(search.trim().toLocaleLowerCase('ar'));
  }).sort((a, b) => data.people[a].name.localeCompare(data.people[b].name, 'ar')), [data.people, cls, search, showArchived, kindFilter]);
  const staff = useMemo(() => Object.entries(data.users)
    .filter(([, user]) => (kindFilter === 'all' || kindFilter === 's') && user.role !== 'admin' && !user.off && user.classId === cls &&
      (user.name || '').toLocaleLowerCase('ar').includes(search.trim().toLocaleLowerCase('ar')))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'ar')),
  [data.users, cls, search, kindFilter]);

  const startEdit = (id) => {
    const person = data.people[id] || {};
    setEdit(id); setPhoto(undefined); setMsg('');
    const privateData = data.privatePeople[id] || {};
    setF({ name: person.name || '', phone: privateData.phone || person.phone || '', birth: privateData.birth || person.birth || '', kind: person.kind === 's' ? 's' : 'm', classId: person.classId || cls || '' });
  };

  const save = async () => {
    const error = validName(f.name) || validOptionalBirthDate(f.birth) || validOptionalPhone(f.phone);
    if (error) return setMsg(error);
    const targetClass = isAdmin ? f.classId : (edit ? data.people[edit].classId : cls);
    const nameKey = normalizedName(f.name);
    if (Object.entries(data.people).some(([id, person]) => id !== edit && person.classId === targetClass && normalizedName(person.name || '') === nameKey)) {
      return setMsg('يوجد اسم مطابق في هذا الفصل. ابحث عنه أو راجع الأسماء المؤرشفة.');
    }
    const id = edit || uid();
    const result = await savePerson(id, {
      classId: targetClass,
      name: f.name.trim(), phone: f.phone.trim(), birth: f.birth, kind: f.kind,
      archived: edit ? data.people[id].archived === true : false,
      photo: photo !== undefined ? photo : e.photo || '',
    });
    if (cloudEnabled && result === null) return;
    const successMessage = edit ? 'تم حفظ بيانات الاسم.' : 'تمت إضافة الاسم.';
    startEdit('');
    setMsg(successMessage);
  };

  const toggleArchive = async (id) => {
    const person = data.people[id];
    const next = person.archived !== true;
    if (!window.confirm(next
      ? `أرشفة ${person.name}؟ سيختفي من الحضور الجديد وتبقى سجلاته محفوظة.`
      : `إعادة ${person.name} إلى القائمة النشطة؟`)) return;
    const result = await savePerson(id, { ...person, classId: person.classId, archived: next });
    if (cloudEnabled && result === null) return setMsg('تعذرت الأرشفة؛ تحقق من اتصال Firebase وقواعد الصلاحيات.');
    setMsg(next ? 'تمت الأرشفة مع الحفاظ على سجل الحضور.' : 'تمت إعادة الاسم إلى القائمة النشطة.');
  };

  const chooseCsv = async (event) => {
    const file = event.target.files?.[0];
    setCsvMessage(''); setCsvPreview(null);
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setCsvMessage('حجم ملف CSV أكبر من ٥ ميجابايت.'); event.target.value = ''; return; }
    try {
      const rows = readPeopleCsv(await file.text(), data, cls);
      setCsvPreview({ filename: file.name, rows });
    } catch (error) {
      setCsvMessage(error?.message || 'تعذر قراءة الملف.');
    }
    event.target.value = '';
  };

  const commitCsv = async () => {
    const rows = csvPreview?.rows.filter((row) => !row.error) || [];
    if (!rows.length) return setCsvMessage('لا توجد صفوف صالحة للاستيراد.');
    const result = await importPeople(rows, cls);
    if (result === null) return setCsvMessage('تعذر الاستيراد. تحقق من اتصال Firebase وصلاحية إدارة الفصل.');
    setCsvMessage(`تم استيراد ${result} اسمًا إلى فصل ${className(data, cls)}.`);
    setCsvPreview(null);
  };

  if (!data.classes[cls]) return <Empty>{isAdmin ? 'أضف الفصول أولًا من «الإدارة».' : 'حسابك غير مرتبط بفصل.'}</Empty>;
  const goodRows = csvPreview?.rows.filter((row) => !row.error).length || 0;

  return (
    <>
      {isAdmin && <div className="card"><label>الفصل</label>
        <select value={cls} onChange={(event) => { setCls(event.target.value); setSearch(''); setCsvPreview(null); startEdit(''); }}>
          {classes.map((classId) => <option key={classId} value={classId}>{className(data, classId)}</option>)}
        </select></div>}
      {canSrv && <div ref={edit ? editFormRef : null} key={`${cls}-${edit || 'new'}`} className="card interaction-transition people-edit-form">
        <h2>{edit ? 'تعديل بيانات' : 'إضافة اسم'}</h2>
        {msg && <p className="note validation-message" role="status">{msg}</p>}
        <div className="row">
          <div style={{ flex: '0 0 auto' }}>
            <Avatar p={photo !== undefined ? photo : e.photo} n={f.name} l />
            <label className="g" style={{ display: 'block', marginTop: 6, cursor: 'pointer', textAlign: 'center' }}>
              اختيار صورة<input type="file" accept="image/*" hidden onChange={async (event) => event.target.files[0] && setPhoto(await resizePhoto(event.target.files[0]))} />
            </label>
          </div>
          <div><label>الاسم</label><input value={f.name} onChange={set('name')} minLength={2} maxLength={80} required /></div>
          <div><label>تاريخ الميلاد (اختياري)</label><input type="date" value={f.birth} onChange={set('birth')} /></div>
          <div><label>النوع</label><select value={f.kind} onChange={set('kind')}><option value="m">مخدوم</option><option value="s">خادم (بدون حساب دخول)</option></select></div>
          <div><label>موبايل ولي الأمر (اختياري)</label><input inputMode="tel" value={f.phone} onChange={set('phone')} maxLength={20} /></div>
          {isAdmin && <div><label>الفصل الحالي</label><select value={f.classId || cls} onChange={set('classId')}>{classes.map((classId) => <option key={classId} value={classId}>{className(data, classId)}</option>)}</select>
            {edit && f.classId !== e.classId && <small className="note">سيُنقل الاسم، ويظل سجل الحضور السابق ظاهرًا للأمين.</small>}
          </div>}
          <button className="b" onClick={save}>{edit ? 'حفظ' : 'إضافة'}</button>
          {edit && <button className="g" onClick={() => startEdit('')}>إلغاء</button>}
        </div>
      </div>}
      <div className="card interaction-transition">
        <div className="people-toolbar">
          <div><h2>أسماء فصل {className(data, cls)} <span className="cnt">({ids.length + staff.length})</span></h2><p className="note">تظهر أسماء المخدومين والخدام المرتبطين بالفصل. الأسماء المؤرشفة لا تدخل في كشوف الحضور الجديدة، وسجلها محفوظ.</p></div>
          <div className="people-tools">
            <div className="people-search"><label htmlFor="people-search">بحث بالاسم</label><input id="people-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="اكتب اسمًا للبحث" /></div>
            <div className="people-kind-filter"><label htmlFor="people-kind-filter">الفئة</label><select id="people-kind-filter" value={kindFilter} onChange={(event) => setKindFilter(event.target.value)}>
              <option value="all">الكل</option><option value="s">الخدام</option><option value="m">المخدومون</option>
            </select></div>
          </div>
        </div>
        {canSrv && <label className="archived-toggle"><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} /> إظهار المؤرشفين</label>}
        <div className="people-grid">
          {ids.map((id) => {
            const person = data.people[id];
            return <article className={`people-person ${person.archived ? 'archived-person' : ''}`} key={id}>
              <div className="people-person-main">
                <Avatar p={person.photo} n={person.name} />
                <div className="people-person-info">
                  <strong>{person.name}{person.kind === 's' && <small> (خادم)</small>}</strong>
                  {person.archived && <small className="archive-label">مؤرشف</small>}
                  {canSrv && <small dir="auto">{data.privatePeople[id]?.phone || 'لم يتم الرصد'}</small>}
                  {canSrv && <small>🎂 {data.privatePeople[id]?.birth ? fmtY(data.privatePeople[id].birth) : 'لم يتم الرصد'}</small>}
                </div>
              </div>
              <div className="people-person-actions people-student-actions">
                <div className={`people-person-action-row ${canSrv ? '' : 'single'}`}>
                  {(person.kind !== 's' || canSrv) && <button className="g" onClick={() => open('file', id)}>الملف</button>}
                  {canSrv && <button className="g" onClick={() => toggleArchive(id)}>{person.archived ? 'استعادة' : 'أرشفة'}</button>}
                </div>
                {canSrv && <div className="people-person-action-row single">
                  <button className="g" onClick={() => startEdit(id)}>تعديل</button>
                </div>}
              </div>
            </article>;
          })}
        </div>
        {staff.length > 0 && <>
          <h3 className="sec">الخدام ({staff.length})</h3>
          <div className="people-grid people-staff-grid">
            {staff.map(([username, user]) => <article className="people-person" key={`account-${username}`}>
              <div className="people-person-main">
                <Avatar p={user.photo} n={user.name} />
                <div className="people-person-info"><strong>{user.name}</strong><small>{ROLE[user.role]}</small></div>
              </div>
              <div className="people-person-actions">
                <button type="button" className="g" onClick={() => open('file', username)}>الملف</button>
              </div>
            </article>)}
          </div>
        </>}
        {!ids.length && !staff.length && <div className="note">{search ? 'لا توجد أسماء مطابقة للبحث والفلتر.' : kindFilter === 's' ? 'لا يوجد خدام مطابقون للفلتر في هذا الفصل.' : kindFilter === 'm' ? 'لا يوجد مخدومون مطابقون للفلتر في هذا الفصل.' : showArchived ? 'لا توجد أسماء في هذا العرض.' : 'لا توجد أسماء نشطة في الفصل.'}</div>}
      </div>
      {canSrv && <>
        <div className="card">
          <h2>استيراد أسماء من CSV</h2>
          <p className="note">اختر الفصل أولًا، ثم ملف CSV بعناوين أعمدة مثل: الاسم، موبايل ولي الأمر، تاريخ الميلاد، النوع. يراجع النظام التكرار والتواريخ قبل الإضافة، بحد أقصى ٢٠٠ اسم في الملف.</p>
          <label className="g csv-picker">اختيار ملف CSV<input type="file" accept=".csv,text/csv" hidden onChange={chooseCsv} /></label>
          {csvMessage && <p className="note validation-message" role="status">{csvMessage}</p>}
          {csvPreview && <div className="csv-preview">
            <h3>معاينة {csvPreview.filename}</h3>
            <p className="note">الصالح للاستيراد: {goodRows} · سيتجاوز النظام الصفوف المكررة أو غير الصالحة.</p>
            <div className="tw"><table><thead><tr><th>الصف</th><th>الاسم</th><th>الفئة</th><th>الحالة</th></tr></thead>
              <tbody>{csvPreview.rows.map((row) => <tr key={row.line}><td>{row.line}</td><td className="n">{row.name || '—'}</td><td>{row.kind === 's' ? 'خادم' : 'مخدوم'}</td><td className={row.error ? 'csv-invalid' : 'csv-valid'}>{row.error || 'جاهز'}</td></tr>)}</tbody></table></div>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="b" type="button" disabled={!goodRows} onClick={commitCsv}>استيراد {goodRows} اسمًا</button>
              <button className="g" type="button" onClick={() => setCsvPreview(null)}>إلغاء المعاينة</button>
            </div>
          </div>}
        </div>
      </>}
      {!canSrv && <p className="note">إضافة وتعديل الأسماء من صلاحية أمين الفصل.</p>}
    </>
  );
}
