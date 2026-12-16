import { ApiError } from '../../../shared/api-client/client';
import { createDraftSaver } from './use-draft-autosave';

type Body = { text: string };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function setup(existing = true) {
  const calls: Array<{ kind: 'create' | 'update'; text: string; version?: number; reply: ReturnType<typeof deferred<{ id: string; version: number }>> }> = [];
  const saver = createDraftSaver<Body, { id: string; version: number }>({
    initial: existing ? { id: 'd1', version: 1, body: { text: 'a' } } : null,
    create: (body) => {
      const reply = deferred<{ id: string; version: number }>();
      calls.push({ kind: 'create', text: body.text, reply });
      return reply.promise;
    },
    update: (_id, body, version) => {
      const reply = deferred<{ id: string; version: number }>();
      calls.push({ kind: 'update', text: body.text, version, reply });
      return reply.promise;
    },
    delay: 800,
    retryDelay: 5000,
  });
  const answer = async (index: number, version: number) => {
    calls[index]!.reply.resolve({ id: 'd1', version });
    await vi.advanceTimersByTimeAsync(0);
  };
  const fail = async (index: number, error: unknown) => {
    calls[index]!.reply.reject(error);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { saver, calls, answer, fail };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('createDraftSaver', () => {
  it('saves once, after the changes settle', async () => {
    const { saver, calls } = setup();
    saver.offer({ text: 'ab' });
    await vi.advanceTimersByTimeAsync(500);
    saver.offer({ text: 'abc' });
    await vi.advanceTimersByTimeAsync(799);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.map((c) => [c.kind, c.text, c.version])).toEqual([['update', 'abc', 1]]);
  });

  it('does nothing when the content is what the server already has', async () => {
    const { saver, calls } = setup();
    saver.offer({ text: 'ab' });
    saver.offer({ text: 'a' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(0);
    expect(saver.isDirty({ text: 'a' })).toBe(false);
  });

  it('keeps one request in flight and sends the latest content next, with the new version', async () => {
    const { saver, calls, answer } = setup();
    saver.offer({ text: 'b' });
    await vi.advanceTimersByTimeAsync(800);
    saver.offer({ text: 'c' });
    saver.offer({ text: 'd' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);
    await answer(0, 2);
    await vi.advanceTimersByTimeAsync(800);
    expect(calls.map((c) => [c.text, c.version])).toEqual([['b', 1], ['d', 2]]);
  });

  it('cancels a scheduled save when the content stops being saveable', async () => {
    const { saver, calls } = setup();
    saver.offer({ text: 'b' });
    saver.offer(null);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(0);
  });

  it('flush saves at once and returns the new version', async () => {
    const { saver, calls, answer } = setup();
    saver.offer({ text: 'b' });
    const flushed = saver.flush({ text: 'b' });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    await answer(0, 2);
    await expect(flushed).resolves.toEqual({ id: 'd1', version: 2 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);
  });

  it('flush waits for the running autosave and does not race it', async () => {
    const { saver, calls, answer } = setup();
    saver.offer({ text: 'b' });
    await vi.advanceTimersByTimeAsync(800);
    const flushed = saver.flush({ text: 'c' });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    await answer(0, 2);
    expect(calls.map((c) => [c.text, c.version])).toEqual([['b', 1], ['c', 2]]);
    await answer(1, 3);
    await expect(flushed).resolves.toEqual({ id: 'd1', version: 3 });
  });

  it('flush makes no request when everything is saved', async () => {
    const { saver, calls } = setup();
    await expect(saver.flush({ text: 'a' })).resolves.toEqual({ id: 'd1', version: 1 });
    expect(calls).toHaveLength(0);
  });

  it('creates a new document once, then updates it', async () => {
    const { saver, calls, answer } = setup(false);
    saver.offer({ text: 'b' });
    await vi.advanceTimersByTimeAsync(800);
    saver.offer({ text: 'c' });
    await answer(0, 0);
    await vi.advanceTimersByTimeAsync(800);
    expect(calls.map((c) => [c.kind, c.text, c.version])).toEqual([['create', 'b', undefined], ['update', 'c', 0]]);
  });

  it('flush creates a document that does not exist yet, even with nothing offered', async () => {
    const { saver, calls, answer } = setup(false);
    const flushed = saver.flush({ text: '' });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.map((c) => c.kind)).toEqual(['create']);
    await answer(0, 0);
    await expect(flushed).resolves.toEqual({ id: 'd1', version: 0 });
  });

  it.each(['STALE_VERSION', 'NOT_A_DRAFT'])('stops for good on %s', async (code) => {
    const { saver, calls, fail } = setup();
    saver.offer({ text: 'b' });
    await vi.advanceTimersByTimeAsync(800);
    await fail(0, new ApiError(409, code, 'changed'));
    expect(saver.state()).toBe('conflict');
    saver.offer({ text: 'c' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(1);
    await expect(saver.flush({ text: 'c' })).rejects.toMatchObject({ code });
  });

  it('retries by itself after a network failure', async () => {
    const { saver, calls, fail, answer } = setup();
    saver.offer({ text: 'b' });
    await vi.advanceTimersByTimeAsync(800);
    await fail(0, new TypeError('Failed to fetch'));
    expect(saver.state()).toBe('error');
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(2);
    await answer(1, 2);
    expect(saver.state()).toBe('saved');
  });

  it('does not repeat a request the server rejected as invalid until the content changes', async () => {
    const { saver, calls, fail } = setup();
    saver.offer({ text: 'b' });
    await vi.advanceTimersByTimeAsync(800);
    await fail(0, new ApiError(400, 'VALIDATION_FAILED', 'bad'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(1);
    saver.offer({ text: 'c' });
    await vi.advanceTimersByTimeAsync(800);
    expect(calls).toHaveLength(2);
  });

  it('notifies subscribers as the state changes', async () => {
    const { saver, answer } = setup();
    const seen: string[] = [];
    saver.subscribe(() => seen.push(saver.state()));
    saver.offer({ text: 'b' });
    await vi.advanceTimersByTimeAsync(800);
    await answer(0, 2);
    expect(seen).toEqual(['saving', 'saved']);
  });

  it('holds autosave while an action runs on the flushed version', async () => {
    const { saver, calls, answer } = setup();
    const action = deferred<void>();
    const seen: number[] = [];
    const done = saver.exclusive({ text: 'b' }, (ref) => {
      seen.push(ref.version);
      return action.promise;
    });
    await vi.advanceTimersByTimeAsync(0);
    await answer(0, 2);
    saver.offer({ text: 'c' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(seen).toEqual([2]);
    expect(calls).toHaveLength(1);
    action.resolve();
    await done;
    await vi.advanceTimersByTimeAsync(800);
    expect(calls.map((c) => [c.text, c.version])).toEqual([['b', 1], ['c', 2]]);
  });

  it('checks the version with the server before an action, even with nothing to save', async () => {
    const { saver, calls, fail } = setup();
    const action = vi.fn();
    const done = saver.exclusive({ text: 'a' }, action).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.map((c) => [c.kind, c.text, c.version])).toEqual([['update', 'a', 1]]);
    await fail(0, new ApiError(409, 'STALE_VERSION', 'changed'));
    await expect(done).resolves.toMatchObject({ code: 'STALE_VERSION' });
    expect(action).not.toHaveBeenCalled();
  });

  it('sends nothing after being stopped', async () => {
    const { saver, calls } = setup();
    saver.offer({ text: 'b' });
    await saver.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(0);
  });
});
