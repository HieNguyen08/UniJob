import { logger } from 'firebase-functions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/admin.js', () => ({ db: { fake: 'db' }, authIdentityOf: 'identityOf' }));
vi.mock('../../../src/handlers/users.js', () => ({ handleUserWritten: vi.fn(async () => 'updated') }));

import { handleUserWritten } from '../../../src/handlers/users.js';
import { onUserWritten } from '../../../src/triggers/users.js';

const event = (time: string) => ({ params: { userId: 'u1' }, time, data: { before: { data: () => undefined }, after: { data: () => ({ uid: 'u1' }) } } });

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('onUserWritten', () => {
  it('is a retried users/{userId} write trigger on the named database in asia-southeast1', () => {
    expect(onUserWritten.__endpoint.region).toEqual(['asia-southeast1']);
    expect(onUserWritten.__endpoint.eventTrigger).toMatchObject({
      eventType: 'google.cloud.firestore.document.v1.written',
      eventFilters: { database: 'kirigitejkf8095h' },
      eventFilterPathPatterns: { document: 'users/{userId}' },
      retry: true,
    });
  });
  it('passes db, uid, before, after and the identity reader; failures propagate for a retry', async () => {
    await onUserWritten.run(event(new Date().toISOString()) as never);
    expect(handleUserWritten).toHaveBeenCalledWith({ fake: 'db' }, 'u1', undefined, { uid: 'u1' }, 'identityOf');
    vi.mocked(handleUserWritten).mockRejectedValueOnce(new Error('auth down'));
    await expect(onUserWritten.run(event(new Date().toISOString()) as never)).rejects.toThrow('auth down');
  });
  it('drops events older than 24 hours', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {});
    await onUserWritten.run(event(new Date(Date.now() - 25 * 3600_000).toISOString()) as never);
    expect(handleUserWritten).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
  });
});
