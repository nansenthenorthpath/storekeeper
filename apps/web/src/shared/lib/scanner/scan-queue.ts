export interface ScanQueueOptions<T> {
  resolve: (code: string) => Promise<T | null>;
  apply: (item: T, code: string) => void;
  onUnknown: (code: string) => void;
}

export interface ScanQueue {
  push(code: string): void;
  idle(): Promise<void>;
}

export function createScanQueue<T>({ resolve, apply, onUnknown }: ScanQueueOptions<T>): ScanQueue {
  let tail: Promise<void> = Promise.resolve();
  return {
    push(raw) {
      const code = raw.trim();
      if (!code) return;
      const lookup = resolve(code).catch(() => null);
      tail = tail.then(async () => {
        const item = await lookup;
        if (item === null) onUnknown(code);
        else apply(item, code);
      });
    },
    idle: () => tail,
  };
}
