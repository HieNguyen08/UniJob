import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { DATABASE_ID } from './config.js';
import { makeAuthIdentityOf, makeAuthNameOf, type AuthIdentityOf, type AuthNameOf } from './lib/authName.js';

export { DATABASE_ID, REGION } from './config.js';

/** The one Admin app. Reused if already initialised (module reloads, tests). */
export const app: App = getApps()[0] ?? initializeApp();
/** Admin Firestore bound to the named database. Bypasses security rules: validate inputs first. */
export const db: Firestore = getFirestore(app, DATABASE_ID);
/** The project's default Storage bucket (from FIREBASE_CONFIG). Lazy: throws when none is configured. */
export const defaultBucket = () => getStorage(app).bucket();
/** Sender names for notifications, read from Firebase Auth (see lib/authName.ts). */
export const authNameOf: AuthNameOf = makeAuthNameOf(getAuth(app));
/** Name and photo for users/{uid}, read from Firebase Auth. Throws on a temporary failure (see lib/authName.ts). */
export const authIdentityOf: AuthIdentityOf = makeAuthIdentityOf(getAuth(app));
