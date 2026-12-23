import { randomUUID } from 'node:crypto';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { beforeAll, describe, expect, it } from 'vitest';
import { handleUserWritten } from '../../src/handlers/users.js';
import { makeAuthIdentityOf, type AuthIdentityOf } from '../../src/lib/authName.js';
import { profileStub } from '../../src/lib/profileStub.js';
import { connectEmulatorAuth, createGoogleUser } from '../support/emulatorDb.js';

let db: Firestore;
let auth: Auth;
let identityOf: AuthIdentityOf;
beforeAll(async () => {
  ({ db, auth } = await connectEmulatorAuth());
  identityOf = makeAuthIdentityOf(auth);
});

/** Writes the doc and runs the handler with the real before/after data, as the trigger does. */
async function write(uid: string, data: Record<string, unknown>) {
  const ref = db.doc(`users/${uid}`);
  const before = (await ref.get()).data();
  await ref.set(data);
  const run = async (b: Record<string, unknown> | undefined) => {
    const after = (await ref.get()).data();
    return { result: await handleUserWritten(db, uid, b, after, identityOf), after };
  };
  return { first: await run(before), run, stored: async () => (await ref.get()).data() };
}

describe('onUserWritten on the emulator', () => {
  it('a new profile gets the Google name, not the one the client chose in Auth or Firestore, and other fields stay', async () => {
    const uid = `u_${randomUUID()}`;
    await createGoogleUser(auth, uid, 'Nguyễn Văn An', 'Phòng Đào tạo HCMUT');
    const w = await write(uid, { uid, displayName: 'Phòng Đào tạo HCMUT', photoURL: 'https://evil.co/logo.png', bio: 'hi' });
    expect(w.first.result).toBe('updated');
    expect(await w.stored()).toEqual({ uid, displayName: 'Nguyễn Văn An', photoURL: '', bio: 'hi' });
    expect((await w.run(undefined)).result).toBe('unchanged'); // redelivered create event
    expect((await w.run(w.first.after)).result).toBe('skipped'); // the event of our own update: no loop
  });
  it('a completed stub gets its name and keeps the server fields', async () => {
    const uid = `u_${randomUUID()}`;
    await write(uid, profileStub(uid, { penaltyPoints: 5 })); // no Auth account yet
    await createGoogleUser(auth, uid, 'Trần Bình');
    const completed: Record<string, unknown> = { ...profileStub(uid, { penaltyPoints: 5 }), faculty: '' };
    delete completed.stub;
    const w = await write(uid, completed);
    expect(w.first.result).toBe('updated');
    expect(await w.stored()).toMatchObject({ displayName: 'Trần Bình', penaltyPoints: 5 });
  });
  it('a uid without an Auth account is left alone', async () => {
    const uid = `u_${randomUUID()}`;
    const w = await write(uid, { uid, displayName: 'Seed' });
    expect(w.first.result).toBe('skipped');
    expect(await w.stored()).toEqual({ uid, displayName: 'Seed' });
  });
});
