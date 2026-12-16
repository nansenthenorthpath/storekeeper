import { io, Socket } from 'socket.io-client';
import { AddressInfo } from 'node:net';
import { bearer, ok, startApp, TestContext, World, world } from './helpers';

let ctx: TestContext;
let w: World;
let id: string;
const sockets: Socket[] = [];
beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});
beforeEach(async () => {
  w = await world(ctx);
  id = (await ok(ctx.http.post('/api/inventories').set(bearer(w.managerToken)).send({ warehouseId: w.warehouseId }))).id;
});
afterEach(() => {
  sockets.splice(0).forEach((s) => s.disconnect());
});

function connect(token: string): Socket {
  const { port } = ctx.app.getHttpServer().address() as AddressInfo;
  const socket = io(`http://127.0.0.1:${port}`, { auth: { token }, transports: ['websocket'], reconnection: false });
  sockets.push(socket);
  return socket;
}
const join = (socket: Socket, room: string) => new Promise<boolean>((resolve) => socket.emit('join', room, resolve));

describe('live inventory progress', () => {
  it('refuses a connection without a valid token', async () => {
    const socket = connect('nope');
    const message = await new Promise<string>((resolve) => socket.once('connect_error', (e) => resolve(e.message)));
    expect(message).toBe('UNAUTHORIZED');
  });

  it('tells a manager in the room that a cell was claimed, with ids only', async () => {
    const socket = connect(w.managerToken);
    expect(await join(socket, `inventory:${id}`)).toBe(true);
    const event = new Promise<unknown>((resolve) => socket.once('changed', resolve));
    await ok(ctx.http.post(`/api/inventories/${id}/cells/${w.cellId}/claim`).set(bearer(w.keeperToken)), 200);
    expect(await event).toEqual({ room: `inventory:${id}` });
  });

  it('does not let a storekeeper of another warehouse join', async () => {
    const other = await world(ctx);
    expect(await join(connect(other.keeperToken), `inventory:${id}`)).toBe(false);
  });

  it('does not let anyone join a room it does not know', async () => {
    expect(await join(connect(w.managerToken), 'secrets:1')).toBe(false);
  });
});
