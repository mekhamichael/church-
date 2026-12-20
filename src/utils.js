export const MON = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
export const LBL = { p: 'حاضر', a: 'غائب', e: 'معتذر' };
export const ROLE = { admin: 'أمين الخدمة', leader: 'أمين فصل', servant: 'خادم' };
export const uid = () => [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');
export const fmt = (s, o) =>
  new Date(s + 'T00:00:00Z').toLocaleDateString('ar-EG', { timeZone: 'UTC', ...(o || { day: 'numeric', month: 'long' }) });
export const fmtY = (s) => fmt(s, { day: 'numeric', month: 'long', year: 'numeric' });
export const monthLabel = (m) => MON[+m.slice(5) - 1] + ' ' + m.slice(0, 4);
export const cairoToday = (date = new Date()) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const hex = (bytes) => [...new Uint8Array(bytes)].map((x) => x.toString(16).padStart(2, '0')).join('');
const PBKDF2_ITERATIONS = 310000;
export const passwordSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)));

async function pbkdf2(salt, pw, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations, hash: 'SHA-256' }, key, 256));
}

export async function hash(salt, pw) {
  return `pbkdf2$${PBKDF2_ITERATIONS}$${await pbkdf2(salt, pw, PBKDF2_ITERATIONS)}`;
}

export async function verifyHash(salt, pw, stored) {
  if (typeof stored !== 'string') return { valid: false, needsUpgrade: false };
  if (stored.startsWith('pbkdf2$')) {
    const [, roundsText, expected] = stored.split('$');
    const rounds = Number(roundsText);
    if (!Number.isInteger(rounds) || rounds < 100000 || rounds > 1000000 || !/^[0-9a-f]{64}$/i.test(expected || '')) {
      return { valid: false, needsUpgrade: false };
    }
    const actual = await pbkdf2(salt, pw, rounds);
    let diff = actual.length ^ expected.length;
    for (let i = 0; i < Math.min(actual.length, expected.length); i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
    return { valid: diff === 0, needsUpgrade: false };
  }
  const legacy = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pw)));
  let diff = legacy.length ^ stored.length;
  for (let i = 0; i < Math.min(legacy.length, stored.length); i++) diff |= legacy.charCodeAt(i) ^ stored.charCodeAt(i);
  return { valid: diff === 0, needsUpgrade: diff === 0 };
}

// تصغير الصورة إلى مربع 192px قبل حفظها
export function resizePhoto(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        const s = Math.min(im.width, im.height);
        c.width = c.height = 192;
        c.getContext('2d').drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, 192, 192);
        res(c.toDataURL('image/jpeg', 0.7));
      };
      im.onerror = rej;
      im.src = r.result;
    };
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

export function saveFile(name, data, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const validName = (name, label = 'الاسم') => {
  const value = name.trim();
  if (!value) return `اكتب ${label}.`;
  if (value.length < 2) return `${label} يجب أن يكون حرفين على الأقل.`;
  if (value.length > 80) return `${label} لا يزيد عن ٨٠ حرفًا.`;
  if (!/^[\p{L}\p{M}][\p{L}\p{M}\s.'’\-]*$/u.test(value)) return `${label} يقبل الحروف والمسافات فقط.`;
  return '';
};

export const validUsername = (username) =>
  !/^[a-z0-9_.-]{3,20}$/.test(username.trim().toLowerCase())
    ? 'اسم المستخدم من ٣ إلى ٢٠ حرفًا إنجليزيًا أو رقمًا.'
    : '';

export const validPassword = (password) =>
  !password ? 'اكتب كلمة المرور.'
    : password.length < 12 ? 'استخدم ١٢ حرفًا على الأقل لكلمة المرور.'
      : password.length > 128 ? 'كلمة المرور لا تزيد عن ١٢٨ حرفًا.'
        : '';

export const validEmail = (email) => {
  const value = email.trim();
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)
    ? ''
    : 'اكتب بريدًا إلكترونيًا صحيحًا لاستعادة الحساب.';
};

export const validUser = (name, username, password) =>
  validName(name) || validUsername(username) || validPassword(password);

export const validClassName = (name) => {
  const value = name.trim();
  if (!value) return 'اكتب اسم الفصل.';
  if (value.length < 2) return 'اسم الفصل يجب أن يكون حرفين على الأقل.';
  if (value.length > 50) return 'اسم الفصل لا يزيد عن ٥٠ حرفًا.';
  if (!/[\p{L}\p{N}]/u.test(value) || /[\u0000-\u001f]/u.test(value)) return 'اكتب اسم فصل صحيحًا.';
  return '';
};

export const validChurchName = (name) => {
  const value = name.trim();
  if (!value) return 'اكتب اسم الكنيسة أو الخدمة.';
  if (value.length < 2) return 'اسم الكنيسة يجب أن يكون حرفين على الأقل.';
  if (value.length > 100) return 'اسم الكنيسة لا يزيد عن ١٠٠ حرف.';
  if (/[\u0000-\u001f]/u.test(value)) return 'احذف الرموز غير الصالحة من اسم الكنيسة.';
  return '';
};

export const validOptionalPhone = (phone) => {
  const value = phone.trim();
  if (!value) return '';
  if (!/^\+?[0-9٠-٩۰-۹()\s-]+$/u.test(value)) return 'رقم الهاتف يقبل الأرقام والمسافات و+ والشرطات فقط.';
  const digits = value.replace(/[^0-9٠-٩۰-۹]/gu, '')
    .replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/gu, (digit) => String(digit.charCodeAt(0) - 0x06f0));
  return digits.length < 7 || digits.length > 15 ? 'رقم الهاتف يجب أن يحتوي من ٧ إلى ١٥ رقمًا.' : '';
};

export const validOptionalAddress = (address) => {
  const value = address.trim();
  if (value.length > 200) return 'العنوان لا يزيد عن ٢٠٠ حرف.';
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value)) return 'احذف الرموز غير الصالحة من العنوان.';
  return '';
};

export const validOptionalBirthDate = (birth) => {
  if (!birth) return '';
  const parsed = new Date(`${birth}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== birth) return 'اختر تاريخ ميلاد صحيحًا.';
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return birth > today ? 'تاريخ الميلاد لا يمكن أن يكون في المستقبل.' : '';
};
