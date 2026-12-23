/** Draft of the create-job form, kept in this browser only: a job written to Firestore is public at once. */
const key = (uid: string) => `unijob:job-draft:${uid}`;

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Throws when the browser refuses storage (private mode, quota); the caller tells the user. */
export function saveJobDraft<T extends object>(uid: string, form: T, storage: DraftStorage = localStorage): void {
  storage.setItem(key(uid), JSON.stringify(form));
}

/** The saved draft over `defaults`; unknown keys and values of another type are ignored. Null when there is none. */
export function loadJobDraft<T extends object>(uid: string, defaults: T, storage: DraftStorage = localStorage): T | null {
  try {
    const raw: unknown = JSON.parse(storage.getItem(key(uid)) ?? 'null');
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const saved = raw as Record<string, unknown>;
    const out = { ...defaults } as Record<string, unknown>;
    for (const [k, v] of Object.entries(defaults)) if (typeof saved[k] === typeof v) out[k] = saved[k];
    return out as T;
  } catch {
    return null; // unreadable draft = no draft
  }
}

export function clearJobDraft(uid: string, storage: DraftStorage = localStorage): void {
  try {
    storage.removeItem(key(uid));
  } catch {
    // storage unavailable: nothing was saved either
  }
}
