import { isDocId } from './jobs.js';

/**
 * Storage prefix of one job's attachments, or null when the id is not a usable document id. The trailing
 * '/' keeps job 'a' from matching job 'ab'; an empty id or one with a '/' would address other paths.
 */
export function attachmentsPrefix(jobId: unknown): string | null {
  return isDocId(jobId) ? `jobs/${jobId}/attachments/` : null;
}
