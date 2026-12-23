import { describe, expect, it } from 'vitest';
import { notificationPath } from '@/lib/notificationPath';

describe('notificationPath', () => {
  it('opens the acceptance page when the worker asks the poster to confirm', () => {
    expect(notificationPath({ type: 'completion_requested', jobId: 'j1' })).toBe('/my-jobs/acceptance?jobId=j1');
  });
  it('opens the job for other types and nothing without a job', () => {
    expect(notificationPath({ type: 'application_accepted', jobId: 'j1' })).toBe('/jobs/j1');
    expect(notificationPath({ type: 'job_cancelled' })).toBeNull();
  });
});
