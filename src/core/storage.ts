// The only module that touches localStorage. Every caller gets the same behaviour:
//  - storage that is missing, blocked or full never throws; reads fall back, writes report false;
//  - JSON that is malformed or has the wrong shape is treated as absent, with a one-time warning;
//  - a failed write warns once per key, so lost persistence is visible without flooding the console.
// Keys are never renamed here: existing users' data lives under them.
import {reportOnce} from '@/core/reportError';

export const STORAGE_KEYS = {
  settings: 'liko-aee-settings',
  recentColors: 'liko-aee-recent-colors',
  debug: 'liko-aee-debug',
  // Legacy keys, only read to migrate data into IndexedDB and then removed.
  wardrobeBackground: 'liko-aee-wardrobe-bg',
  localWardrobePrefix: 'liko-aee-wardrobe-local:',
  onlineBackupPrefix: 'liko-aee-wardrobe-backup:',
  // Raw copy of a stored value that could not be read (see readJson). Never removed automatically.
  corruptBackupPrefix: 'liko-aee-corrupt:',
} as const;

// A damaged value is replaced by the default and the next write overwrites it, so keep one raw copy
// first. The first copy wins (later damage must not push out the evidence), it is capped in size so
// it cannot fill the quota, and it is only ever deleted by the player or by removeKey().
const MAX_CORRUPT_BACKUP_CHARS = 200_000;

const warnedKeys = new Set<string>();

// Even reading the property can throw (sandboxed iframes, blocked cookies), so every access goes through here.
function area(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function warnWriteFailure(key: string, error: unknown) {
  if (warnedKeys.has(key)) return;
  warnedKeys.add(key);
  console.warn(`🐈‍⬛ [AEE] Could not save "${key}" to localStorage; it will not persist after a reload.`, error);
}

export function readText(key: string): string | null {
  try {
    return area()?.getItem(key) ?? null;
  } catch (error) {
    reportOnce(`Could not read "${key}" from localStorage`, error);
    return null;
  }
}

export function writeText(key: string, value: string): boolean {
  try {
    const storage = area();
    if (!storage) throw new Error('localStorage is unavailable');
    storage.setItem(key, value);
    return true;
  } catch (error) {
    warnWriteFailure(key, error);
    return false;
  }
}

export function removeKey(key: string): boolean {
  try {
    const storage = area();
    if (!storage) return false;
    storage.removeItem(key);
    return true;
  } catch (error) {
    reportOnce(`Could not remove "${key}" from localStorage`, error);
    return false;
  }
}

/** Keeps the first raw copy of an unreadable value; returns the backup key, or null when none exists. */
function backupUnreadable(key: string, raw: string): string | null {
  const backupKey = STORAGE_KEYS.corruptBackupPrefix + key;
  if (readText(backupKey) !== null) return backupKey;
  if (raw.length > MAX_CORRUPT_BACKUP_CHARS) return null;
  return writeText(backupKey, raw) ? backupKey : null;
}

function reportUnreadable(key: string, problem: string, raw: string, error?: unknown): void {
  const backupKey = backupUnreadable(key, raw);
  const kept = backupKey ? ` (raw copy kept under "${backupKey}")` : '';
  reportOnce(`Stored "${key}" ${problem}; using the default${kept}`, error);
}

/**
 * Parsed JSON, or `fallback` when the key is absent, unparsable or rejected by `isValid`.
 * An unparsable or wrongly shaped value is backed up once (see `backupUnreadable`) before the
 * default replaces it.
 */
export function readJson<T>(key: string, fallback: T, isValid?: (value: unknown) => boolean): T {
  const raw = readText(key);
  if (raw == null) return fallback;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isValid || isValid(parsed)) return parsed as T;
    reportUnreadable(key, 'has an unexpected shape', raw);
    return fallback;
  } catch (error) {
    reportUnreadable(key, 'is not valid JSON', raw, error);
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): boolean {
  let text: string;
  try {
    text = JSON.stringify(value);
  } catch (error) {
    warnWriteFailure(key, error);
    return false;
  }
  return writeText(key, text);
}
