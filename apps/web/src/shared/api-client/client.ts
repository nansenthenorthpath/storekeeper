import createClient, { type Middleware } from 'openapi-fetch';
import { session } from '../lib/session';
import type { components, paths } from './schema';

export type Schemas = components['schemas'];

export interface LineProblem {
  lineId?: string;
  index?: number;
  code: string;
  message: string;
  requested?: string;
  available?: string;
  blocked?: string;
  expired?: string;
}

export interface ApiErrorDetails {
  lines?: LineProblem[];
  fields?: Array<{ field: string; problems: string[] }>;
  amount?: string;
  limit?: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: ApiErrorDetails,
  ) {
    super(message);
  }
}

const auth: Middleware = {
  onRequest({ request }) {
    const token = session.token();
    if (token) request.headers.set('Authorization', `Bearer ${token}`);
    return request;
  },
  onResponse({ request, response }) {
    if (response.status === 401 && !request.url.endsWith('/api/auth/login')) session.expire();
    return response;
  },
};

export const api = createClient<paths>({ baseUrl: '' });
api.use(auth);

export async function call<T>(request: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result: { data?: T; error?: unknown; response: Response };
  try {
    result = await request;
  } catch {
    throw new ApiError(0, 'NETWORK', 'No connection to the server');
  }
  if (!result.response.ok) {
    const body = (result.error ?? {}) as { code?: string; message?: string; details?: ApiError['details'] };
    throw new ApiError(result.response.status, body.code ?? 'HTTP_ERROR', body.message ?? result.response.statusText, body.details);
  }
  return result.data as T;
}
