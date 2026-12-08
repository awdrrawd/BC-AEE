// Reports an error that the caller deliberately does not rethrow (for example a BC refresh that may
// fail while the game is changing screens). Swallowing is fine; swallowing silently is not: an
// AEE bug (TypeError, bad state) would look exactly like a harmless transient failure.
//
// Each call site passes a static `label`. At most MAX_DISTINCT_PER_LABEL distinct messages are
// printed per label, so a per-frame hook that keeps failing cannot flood the console.
// The full error object is passed to console.warn so the stack stays available.
const MAX_DISTINCT_PER_LABEL = 3;
const seen = new Map<string, Set<string>>();

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

export function reportOnce(label: string, error?: unknown): void {
  const message = describe(error);
  let messages = seen.get(label);
  if (!messages) {
    messages = new Set();
    seen.set(label, messages);
  }
  if (messages.has(message) || messages.size >= MAX_DISTINCT_PER_LABEL) return;
  messages.add(message);
  const last = messages.size === MAX_DISTINCT_PER_LABEL;
  const note = last ? ' (suppressed; further errors from this site are hidden)' : ' (suppressed)';
  if (error === undefined) console.warn(`🐈‍⬛ [AEE] ${label}${note}`);
  else console.warn(`🐈‍⬛ [AEE] ${label}${note}:`, error);
}

/** Test hook: forget what has been reported. */
export function resetReportedErrors(): void {
  seen.clear();
}
