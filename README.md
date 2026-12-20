# نظام حضور مدارس الأحد

تطبيق ويب لإدارة الفصول والأسماء وتسجيل حضور الجمعة وتقارير المتابعة. يستخدم Firebase Authentication وCloud Firestore عند ضبط إعداداته، ويوقف نسخة الإنتاج برسالة واضحة إذا لم تتوفر إعدادات Firebase.

## التشغيل المحلي

```bash
npm install
npm run dev
```

انسخ `.env.example` إلى `.env.local` وأضف إعدادات Firebase قبل استخدام المزامنة. اقرأ [دليل إعداد Firebase والنشر](FIREBASE_SETUP.md).

## التحقق

```bash
npm run build
npm run test:rules
```

اختبارات القواعد تستخدم Firebase Emulator Suite وتتطلب Java مثبتًا.

## النشر

ارفع ملفات المصدر وملفات الإعداد فقط. لا ترفع `.env.local` أو النسخ الاحتياطية أو `node_modules` أو `dist`. أضف قيم `VITE_FIREBASE_*` إلى Environment Variables في Vercel، وانشر Firestore rules من Firebase CLI أو Firebase Console حسب [دليل الإعداد](FIREBASE_SETUP.md).
