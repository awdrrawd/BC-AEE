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

/**
 * For format sniffing ("is this JSON? is this base64?"): a failed parse is the expected answer and
 * stays silent, while anything else (a TypeError from our own code, for example) is still reported.
 * Expected: SyntaxError (JSON.parse) and DOMException InvalidCharacterError (atob).
 */
export function ignoreParseError(label: string, error: unknown): void {
  if (error instanceof SyntaxError) return;
  if (typeof DOMException !== 'undefined' && error instanceof DOMException && error.name === 'InvalidCharacterError') return;
  reportOnce(label, error);
}

/**
 * For calls that are known to fail in one specific, harmless way (releasePointerCapture on a pointer
 * that is already gone throws InvalidStateError, toDataURL on a tainted canvas throws SecurityError).
 * Exactly those names stay silent; every other error is reported with its stack.
 */
export function ignoreExpected(label: string, error: unknown, expectedNames: readonly string[]): void {
  const name = typeof error === 'object' && error !== null ? (error as {name?: unknown}).name : undefined;
  if (typeof name === 'string' && expectedNames.includes(name)) return;
  reportOnce(label, error);
}

/** Test hook: forget what has been reported. */
export function resetReportedErrors(): void {
  seen.clear();
}
