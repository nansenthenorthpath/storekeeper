const KEY = 'storekeeper.token';
const EXPIRED = 'storekeeper.session-expired';
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export const session = {
  token(): string | null {
    return localStorage.getItem(KEY);
  },
  set(token: string): void {
    sessionStorage.removeItem(EXPIRED);
    localStorage.setItem(KEY, token);
    notify();
  },
  clear(): void {
    localStorage.removeItem(KEY);
    notify();
  },
  expire(): void {
    if (!localStorage.getItem(KEY)) return;
    sessionStorage.setItem(EXPIRED, '1');
    localStorage.removeItem(KEY);
    notify();
  },
  hasExpired(): boolean {
    return sessionStorage.getItem(EXPIRED) !== null;
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function returnPath(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from;
  if (typeof from !== 'string' || !/^\/(?![/\\])/.test(from) || from.startsWith('/login')) return '/';
  return from;
}
