const KEY = 'unijob:chunk-reload-at';
const COOLDOWN_MS = 60_000;

/**
 * After a deploy, an open tab asks for page chunks that no longer exist. Reloading fetches the new index.html.
 * At most one reload a minute, so a chunk that is really missing ends in the error page, not in a loop.
 */
export function shouldReloadForChunk(storage: Pick<Storage, 'getItem' | 'setItem'>, now = Date.now()): boolean {
  try {
    if (now - Number(storage.getItem(KEY) ?? 0) < COOLDOWN_MS) return false;
    storage.setItem(KEY, String(now));
    return true;
  } catch {
    return false; // without storage a loop could not be detected
  }
}
