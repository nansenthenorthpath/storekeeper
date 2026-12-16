import type { AccessScope } from '../access-scope';

export type RoomAuthorizer = (scope: AccessScope, id: string) => Promise<boolean>;

export abstract class Realtime {
  abstract registerRoom(prefix: string, authorizer: RoomAuthorizer): void;
  abstract changed(room: string): void;
}
