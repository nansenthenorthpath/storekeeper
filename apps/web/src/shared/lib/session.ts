const KEY = 'storekeeper.token';
const listeners = new Set<() => void>();

export const session = {
  token(): string | null {
    return localStorage.getItem(KEY);
  },
  set(token: string): void {
    localStorage.setItem(KEY, token);
    listeners.forEach((listener) => listener());
  },
  clear(): void {
    localStorage.removeItem(KEY);
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
