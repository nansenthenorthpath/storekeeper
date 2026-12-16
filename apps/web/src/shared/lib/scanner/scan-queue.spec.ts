import { createScanQueue } from './scan-queue';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('createScanQueue', () => {
  it('applies ten rapid scans in order, each exactly once, even when lookups finish out of order', async () => {
    const applied: string[] = [];
    const queue = createScanQueue<string>({
      resolve: async (code) => {
        await sleep(Number(code) % 2 === 0 ? 15 : 1);
        return `product-${code}`;
      },
      apply: (product) => applied.push(product),
      onUnknown: () => undefined,
    });
    const codes = Array.from({ length: 10 }, (_, i) => String(i));
    codes.forEach((code) => queue.push(code));
    await queue.idle();
    expect(applied).toEqual(codes.map((code) => `product-${code}`));
  });

  it('reports an unknown code and keeps processing the next ones', async () => {
    const applied: string[] = [];
    const unknown: string[] = [];
    const queue = createScanQueue<string>({
      resolve: async (code) => (code === 'bad' ? null : code),
      apply: (product) => applied.push(product),
      onUnknown: (code) => unknown.push(code),
    });
    ['a', 'bad', 'b'].forEach((code) => queue.push(code));
    await queue.idle();
    expect(applied).toEqual(['a', 'b']);
    expect(unknown).toEqual(['bad']);
  });

  it('ignores blank input', async () => {
    const applied: string[] = [];
    const queue = createScanQueue<string>({ resolve: async (c) => c, apply: (p) => applied.push(p), onUnknown: () => undefined });
    queue.push('   ');
    await queue.idle();
    expect(applied).toEqual([]);
  });

  it('treats a failed lookup like an unknown code without stopping the queue', async () => {
    const applied: string[] = [];
    const unknown: string[] = [];
    const queue = createScanQueue<string>({
      resolve: async (code) => {
        if (code === 'boom') throw new Error('network');
        return code;
      },
      apply: (p) => applied.push(p),
      onUnknown: (code) => unknown.push(code),
    });
    ['boom', 'ok'].forEach((code) => queue.push(code));
    await queue.idle();
    expect(applied).toEqual(['ok']);
    expect(unknown).toEqual(['boom']);
  });
});
