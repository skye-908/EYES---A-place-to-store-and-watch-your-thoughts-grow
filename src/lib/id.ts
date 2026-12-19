/** Sortable-enough random ids (time prefix + randomness), safe offline. */
export function newId(prefix = ''): string {
  const time = Date.now().toString(36);
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const rand = Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 12);
  return `${prefix}${time}${rand}`;
}

/** Monotonic clock: never returns the same or a smaller value twice in a session. */
let last = 0;
export function now(): number {
  const t = Date.now();
  last = t > last ? t : last + 1;
  return last;
}
