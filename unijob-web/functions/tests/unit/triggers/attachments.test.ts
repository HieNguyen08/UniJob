import { logger } from 'firebase-functions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/admin.js', () => ({ db: { fake: 'db' }, defaultBucket: () => ({ fake: 'bucket' }) }));
vi.mock('../../../src/handlers/attachments.js', () => ({ handleJobDeleted: vi.fn(async () => 'deleted') }));

import { handleJobDeleted } from '../../../src/handlers/attachments.js';
import { onJobDeleted } from '../../../src/triggers/attachments.js';

const event = (time: string) => ({ params: { jobId: 'j1' }, time, data: { data: () => ({ title: 'T' }) } });

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('onJobDeleted', () => {
  it('is a retried jobs/{jobId} delete trigger on the named database in asia-southeast1', () => {
    expect(onJobDeleted.__endpoint.region).toEqual(['asia-southeast1']);
    expect(onJobDeleted.__endpoint.eventTrigger).toMatchObject({
      eventType: 'google.cloud.firestore.document.v1.deleted',
      eventFilters: { database: 'kirigitejkf8095h' },
      eventFilterPathPatterns: { document: 'jobs/{jobId}' },
      retry: true,
    });
  });
  it('passes db, the default bucket and the job id to the handler', async () => {
    await onJobDeleted.run(event(new Date().toISOString()) as never);
    expect(handleJobDeleted).toHaveBeenCalledWith({ fake: 'db' }, { fake: 'bucket' }, 'j1');
  });
  it('lets a handler failure propagate so Cloud Functions retries', async () => {
    vi.mocked(handleJobDeleted).mockRejectedValueOnce(new Error('storage down'));
    await expect(onJobDeleted.run(event(new Date().toISOString()) as never)).rejects.toThrow('storage down');
  });
  it('drops events older than 24 hours with an error log and no handler call', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {});
    await expect(onJobDeleted.run(event(new Date(Date.now() - 25 * 3600_000).toISOString()) as never)).resolves.toBeUndefined();
    expect(handleJobDeleted).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith('onJobDeleted: event too old, dropped', expect.objectContaining({ jobId: 'j1' }));
  });
});
