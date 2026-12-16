import type { AccessScope } from '../access-scope';

export const ACCESS_SCOPE_RESOLVER = Symbol('ACCESS_SCOPE_RESOLVER');

export interface AccessScopeResolver {
  resolve(userId: string): Promise<AccessScope | null>;
}
