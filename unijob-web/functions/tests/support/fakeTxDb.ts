import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';

type Data = Record<string, unknown>;

/**
 * In-memory db with `collection(c).doc(id).get()` and `runTransaction` (get / set), one transaction at
 * a time. Writes are applied only when the callback resolves. `docs` is the live store, keyed `${c}/${id}`.
 * Real contention (concurrent transactions, retries) is covered by the emulator tests.
 */
export function fakeTxDb(seed: Record<string, Data> = {}): { db: Firestore; docs: Record<string, Data> } {
  const docs: Record<string, Data> = { ...seed };
  type Ref = { id: string; path: string; get: () => Promise<unknown> };
  const read = (path: string, id: string) => {
    const data = docs[path];
    return Promise.resolve({ id, exists: data !== undefined, data: () => data, get: (field: string) => data?.[field] });
  };
  const resolved = (data: Data): Data =>
    Object.fromEntries(
      Object.entries(data).map(([k, v]) => [k, v instanceof FieldValue && v.isEqual(FieldValue.serverTimestamp()) ? Timestamp.now() : v]),
    );
  let queue: Promise<unknown> = Promise.resolve();
  const db = {
    collection: (c: string) => ({
      doc: (id: string): Ref => ({ id, path: `${c}/${id}`, get: () => read(`${c}/${id}`, id) }),
    }),
    runTransaction: (fn: (tx: unknown) => Promise<unknown>) => {
      const run = queue.then(async () => {
        const writes: [string, Data][] = [];
        const result = await fn({
          get: (ref: Ref) => {
            if (writes.length > 0) throw new Error('Firestore transactions require all reads before all writes');
            return ref.get();
          },
          set: (ref: Ref, data: Data) => void writes.push([ref.path, resolved(data)]),
        });
        for (const [path, data] of writes) docs[path] = data;
        return result;
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
  return { db: db as unknown as Firestore, docs };
}
