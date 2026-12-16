import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { ApiError } from '../../../shared/api-client/client';
import { createDocument, DocumentType, DocumentView, updateDocument } from '../api';
import { DraftBody, draftProblem, FormValues, fromDocument, toDraftBody } from '../model/document-form';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';

interface Ref {
  id: string;
  version: number;
}

interface SaverOptions<B, R extends Ref> {
  initial: (Ref & { body: B }) | null;
  create: (body: B) => Promise<R>;
  update: (id: string, body: B, version: number) => Promise<R>;
  delay: number;
  retryDelay: number;
}

const CONFLICT_CODES = new Set(['STALE_VERSION', 'NOT_A_DRAFT']);
const isConflict = (error: unknown) => error instanceof ApiError && error.status === 409 && CONFLICT_CODES.has(error.code);
const isRejection = (error: unknown) => error instanceof ApiError && error.status >= 400 && error.status < 500;

export function createDraftSaver<B, R extends Ref>(options: SaverOptions<B, R>) {
  let ref: Ref | null = options.initial ? { id: options.initial.id, version: options.initial.version } : null;
  let savedKey: string | null = options.initial ? JSON.stringify(options.initial.body) : null;
  let rejectedKey: string | null = null;
  let wanted: B | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;
  let held = false;
  let conflict: unknown = null;
  let lastError: unknown = null;
  let state: SaveState = 'idle';
  const listeners = new Set<() => void>();

  const set = (next: SaveState) => {
    if (state === next) return;
    state = next;
    listeners.forEach((listener) => listener());
  };

  const needs = (body: B) => {
    if (held || conflict) return false;
    const key = JSON.stringify(body);
    return key !== savedKey && key !== rejectedKey;
  };

  const schedule = (ms: number) => {
    clearTimeout(timer);
    if (wanted !== null && !running && needs(wanted)) timer = setTimeout(tick, ms);
  };

  const send = (body: B): Promise<Ref> => {
    set('saving');
    const key = JSON.stringify(body);
    const request = ref ? options.update(ref.id, body, ref.version) : options.create(body);
    const result = request.then(
      (saved) => {
        ref = { id: saved.id, version: saved.version };
        savedKey = key;
        rejectedKey = null;
        lastError = null;
        set('saved');
        return ref;
      },
      (error: unknown) => {
        lastError = error;
        if (isConflict(error)) conflict = error;
        else if (isRejection(error)) rejectedKey = key;
        set(conflict ? 'conflict' : 'error');
        throw error;
      },
    );
    running = result.then(
      () => {
        running = null;
        schedule(options.delay);
      },
      (error: unknown) => {
        running = null;
        schedule(isRejection(error) ? options.delay : options.retryDelay);
      },
    );
    return result;
  };

  function tick() {
    if (wanted === null || running || !needs(wanted)) return;
    send(wanted).catch(() => undefined);
  }

  const settle = async () => {
    while (running) await running;
    clearTimeout(timer);
  };

  const flush = async (body: B, { verify = false } = {}): Promise<Ref> => {
    wanted = body;
    clearTimeout(timer);
    await settle();
    if (conflict) throw conflict;
    if (ref && !verify && JSON.stringify(body) === savedKey) return ref;
    return send(body);
  };

  const resume = () => {
    held = false;
    schedule(options.delay);
  };

  return {
    state: () => state,
    error: () => lastError,
    ref: () => ref,
    isDirty: (body: B) => JSON.stringify(body) !== savedKey,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    offer: (body: B | null) => {
      wanted = body;
      clearTimeout(timer);
      if (body === null) return;
      if (state === 'error' && JSON.stringify(body) === savedKey) set('saved');
      schedule(options.delay);
    },
    flush,
    exclusive: async <T>(body: B, action: (ref: Ref) => Promise<T>): Promise<T> => {
      held = true;
      try {
        return await action(await flush(body, { verify: true }));
      } finally {
        resume();
      }
    },
    stop: async () => {
      held = true;
      await settle();
    },
    resume,
    cancel: () => clearTimeout(timer),
  };
}

interface DraftAutosaveOptions {
  form: UseFormReturn<FormValues>;
  type: DocumentType;
  document?: DocumentView;
  enabled: boolean;
  warehouseId: string;
  targetId: string;
  onSaved: (document: DocumentView, created: boolean) => void;
}

export function useDraftAutosave(options: DraftAutosaveOptions) {
  const latest = useRef(options);
  latest.current = options;
  const [problem, setProblem] = useState<string | null>(null);
  const [saver] = useState(() => {
    const report = (created: boolean) => (document: DocumentView) => {
      latest.current.onSaved(document, created);
      return document;
    };
    const { document, type } = options;
    return createDraftSaver<DraftBody, DocumentView>({
      initial: document ? { id: document.id, version: document.version, body: toDraftBody(fromDocument(document), type) } : null,
      create: (body) =>
        createDocument({
          ...body,
          type: type as 'RECEIPT' | 'SHIPMENT' | 'CELL_MOVE' | 'TRANSFER' | 'WRITE_OFF',
          warehouseId: latest.current.warehouseId,
          targetWarehouseId: type === 'TRANSFER' ? latest.current.targetId : undefined,
        }).then(report(true)),
      update: (id, body, version) => updateDocument(id, { ...body, version }).then(report(false)),
      delay: 800,
      retryDelay: 5000,
    });
  });
  const state = useSyncExternalStore(saver.subscribe, saver.state);
  const { form, type, enabled, warehouseId, targetId } = options;

  useEffect(() => {
    if (!enabled) return;
    const check = () => {
      const values = form.getValues();
      const found = draftProblem(values, type);
      const exists = saver.ref() !== null;
      const ready = exists || (values.lines.length > 0 && Boolean(warehouseId) && (type !== 'TRANSFER' || Boolean(targetId)));
      setProblem(found && (exists || values.lines.length > 0) ? found : null);
      saver.offer(ready && !found ? toDraftBody(values, type) : null);
    };
    check();
    const subscription = form.watch(check);
    return () => {
      subscription.unsubscribe();
      saver.cancel();
    };
  }, [form, type, enabled, warehouseId, targetId, saver]);

  const hasUnsaved = () => {
    const values = form.getValues();
    if (saver.ref()) return saver.state() === 'saving' || saver.isDirty(toDraftBody(values, type));
    return values.lines.length > 0 || Boolean(values.comment || values.reason);
  };

  return { saver, state, problem, hasUnsaved };
}

export function saveStatusText(state: SaveState, problem: string | null, error: unknown): string {
  if (state === 'conflict') return 'Not saved';
  if (state === 'saving') return 'Saving…';
  if (problem) return `Not saved yet: ${problem}`;
  if (state === 'error') return isRejection(error) ? `Not saved: ${(error as ApiError).message}` : 'Not saved: no connection, retrying';
  return state === 'saved' ? 'Saved' : '';
}
