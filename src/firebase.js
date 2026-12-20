import { initializeApp, getApp, getApps } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const cloudEnabled = Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);
export const cloudConfigurationMissing = import.meta.env.PROD && !cloudEnabled;

const app = cloudEnabled
  ? (getApps().some((x) => x.name === '[DEFAULT]') ? getApp() : initializeApp(config))
  : null;

const appCheckSiteKey = import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY || '';
export const appCheck = app && appCheckSiteKey
  ? initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey), isTokenAutoRefreshEnabled: true })
  : null;
const appCheckApps = new Set(appCheck ? [app.name] : []);

export const auth = app ? getAuth(app) : null;
export const db = app ? getFirestore(app) : null;

export function authEmail(username) {
  return `${username.trim().toLowerCase()}@users.sunday-school.invalid`;
}

export function getSecondaryAuth() {
  if (!app) throw new Error('Firebase is not configured.');
  const name = 'sunday-school-account-creator';
  const existing = getApps().some((x) => x.name === name);
  const secondary = existing ? getApp(name) : initializeApp(config, name);
  if (appCheckSiteKey && !appCheckApps.has(name)) {
    initializeAppCheck(secondary, { provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey), isTokenAutoRefreshEnabled: true });
    appCheckApps.add(name);
  }
  return getAuth(secondary);
}
