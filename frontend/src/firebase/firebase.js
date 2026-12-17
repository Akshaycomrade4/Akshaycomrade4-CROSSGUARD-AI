import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

const firebaseEnvMap = {
  apiKey: { key: 'VITE_FIREBASE_API_KEY', value: import.meta.env.VITE_FIREBASE_API_KEY },
  authDomain: { key: 'VITE_FIREBASE_AUTH_DOMAIN', value: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN },
  projectId: { key: 'VITE_FIREBASE_PROJECT_ID', value: import.meta.env.VITE_FIREBASE_PROJECT_ID },
  storageBucket: {
    key: 'VITE_FIREBASE_STORAGE_BUCKET',
    value: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  },
  messagingSenderId: {
    key: 'VITE_FIREBASE_MESSAGING_SENDER_ID',
    value: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  },
  appId: { key: 'VITE_FIREBASE_APP_ID', value: import.meta.env.VITE_FIREBASE_APP_ID },
};

export const missingFirebaseKeys = Object.values(firebaseEnvMap)
  .filter((entry) => !entry.value || String(entry.value).trim() === '')
  .map((entry) => entry.key);

export const isFirebaseConfigured = missingFirebaseKeys.length === 0;

let firebaseApp = null;
let firebaseAuth = null;

if (isFirebaseConfigured) {
  const firebaseConfig = {
    apiKey: firebaseEnvMap.apiKey.value,
    authDomain: firebaseEnvMap.authDomain.value,
    projectId: firebaseEnvMap.projectId.value,
    storageBucket: firebaseEnvMap.storageBucket.value,
    messagingSenderId: firebaseEnvMap.messagingSenderId.value,
    appId: firebaseEnvMap.appId.value,
  };

  firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  firebaseAuth = getAuth(firebaseApp);
}

export { firebaseApp, firebaseAuth };
