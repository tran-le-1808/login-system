/**
 * Gọi thoại / video: trạng thái cuộc gọi (đơn vị) + 3 socket.io client thật qua CallGateway
 * (đổ chuông, nghe máy, chuyển tín hiệu, bật tắt mic, cúp máy, cuộc gọi nhỡ, nhật ký cuộc gọi).
 */
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { io, Socket } from 'socket.io-client';
import { User } from 'src/users/entities/user.entity';
import { Conversation } from 'src/chat/entities/conversation.entity';
import { ChatService } from 'src/chat/chat.service';
import { CallGateway } from './call.gateway';
import { CallService, formatDuration } from './call.service';
import type { PublicCall } from './call.types';

describe('CallService', () => {
  const who = (id: string) => ({ userId: id, name: id, socketId: `s-${id}` });
  it('gọi 1-1: người kia nghe thì bắt đầu tính giờ; một bên cúp là kết thúc', () => {
    const svc = new CallService();
    let t = 1000;
    svc.now = () => t;
    const c = svc.create({
      conversationId: 'c1',
      isGroup: false,
      kind: 'video',
      caller: who('a'),
      invited: ['a', 'b'],
    });
    expect(c.invited).toEqual(['b']);
    expect(c.connectedAt).toBeNull();
    expect(svc.ofConversation('c1')).toBe(c);
    t = 3000;
    const r = svc.join(c, who('b'));
    expect(r.ok && r.peers.map((p) => p.userId)).toEqual(['a']);
    expect(c.connectedAt).toBe(3000);
    expect(c.members.every((m) => m.cam)).toBe(true);
    t = 3000 + 125_000;
    expect(svc.duration(c)).toBe(125);
    expect(svc.leave(c, 'b')).toBe(true);
    expect(svc.ofConversation('c1')).toBeUndefined();
  });
  it('gọi nhóm: còn người là còn cuộc gọi; mọi người từ chối thì kết thúc', () => {
    const svc = new CallService();
    const c = svc.create({
      conversationId: 'g',
      isGroup: true,
      kind: 'audio',
      caller: who('a'),
      invited: ['a', 'b', 'c'],
    });
    expect(svc.decline(c, 'b')).toBe(false);
    expect(svc.decline(c, 'c')).toBe(true);
    expect(c.ended).toBe(true);
    const d = svc.create({
      conversationId: 'g',
      isGroup: true,
      kind: 'audio',
      caller: who('a'),
      invited: ['a', 'b', 'c'],
    });
    svc.join(d, who('b'));
    expect(svc.leave(d, 'a')).toBe(false);
    expect(d.members.map((m) => m.userId)).toEqual(['b']);
    expect(svc.leave(d, 'b')).toBe(true);
  });
  it('bật tắt mic / camera; định dạng thời lượng', () => {
    const svc = new CallService();
    const c = svc.create({
      conversationId: 'x',
      isGroup: false,
      kind: 'audio',
      caller: who('a'),
      invited: ['b'],
    });
    expect(svc.setMedia(c, 'a', { mic: false, cam: 'x' })).toBe(true);
    expect(c.members[0].mic).toBe(false);
    expect(c.members[0].cam).toBe(false);
    expect(svc.setMedia(c, 'zz', { mic: true })).toBe(false);
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3725)).toBe('1:02:05');
  });
});

const SECRET = 'e2e-secret';
const USERS: Record<string, { _id: string; name: string }> = {
  u1: { _id: 'u1', name: 'An' },
  u2: { _id: 'u2', name: 'Bình' },
  u3: { _id: 'u3', name: 'Châu' },
};
const CONVS: Record<
  string,
  {
    _id: string;
    participants: string[];
    isGroup: boolean;
    participantsSettings: unknown[];
  }
> = {
  aaaaaaaaaaaaaaaaaaaaaaaa: {
    _id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    participants: ['u1', 'u2'],
    isGroup: false,
    participantsSettings: [],
  },
  bbbbbbbbbbbbbbbbbbbbbbbb: {
    _id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
    participants: ['u1', 'u2', 'u3'],
    isGroup: true,
    participantsSettings: [],
  },
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Client {
  socket: Socket;
  events: { ev: string; data: unknown }[] = [];
  constructor(url: string, token: string) {
    this.socket = io(url, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
    });
    this.socket.onAny((ev: string, data: unknown) =>
      this.events.push({ ev, data }),
    );
  }
  emit<T = unknown>(ev: string, body?: unknown) {
    return this.socket.timeout(4000).emitWithAck(ev, body) as Promise<{
      ok: boolean;
      error?: string;
      data?: T;
    }>;
  }
  got(ev: string) {
    return this.events.filter((e) => e.ev === ev);
  }
  async until(fn: () => boolean, ms = 4000) {
    const t0 = Date.now();
    while (!fn()) {
      if (Date.now() - t0 > ms) throw new Error('hết thời gian chờ');
      await sleep(15);
    }
  }
}

describe('CallGateway (e2e)', () => {
  let app: INestApplication;
  let url: string;
  const jwt = new JwtService({ secret: SECRET });
  const logs: { text: string; type: string }[] = [];
  const clients: Client[] = [];
  const client = async (id: string) => {
    const c = new Client(url, jwt.sign({ sub: id }, { secret: SECRET }));
    clients.push(c);
    expect((await c.emit('call:hello')).ok).toBe(true);
    return c;
  };

  beforeAll(async () => {
    const lean = <T>(v: T) => ({
      select: () => ({ lean: () => Promise.resolve(v) }),
    });
    const mod = await Test.createTestingModule({
      providers: [
        CallGateway,
        CallService,
        { provide: JwtService, useValue: jwt },
        {
          provide: getModelToken(User.name),
          useValue: { findById: (id: string) => lean(USERS[id] ?? null) },
        },
        {
          provide: getModelToken(Conversation.name),
          useValue: { findById: (id: string) => lean(CONVS[id] ?? null) },
        },
        {
          provide: ChatService,
          useValue: {
            sendMessage: (m: { text: string; type: string }) => (
              logs.push(m),
              Promise.resolve(m)
            ),
          },
        },
      ],
    }).compile();
    app = mod.createNestApplication();
    app.useWebSocketAdapter(new IoAdapter(app));
    await app.listen(0);
    url = `http://127.0.0.1:${(app.getHttpServer() as { address(): AddressInfo }).address().port}`;
  });
  afterEach(() => {
    clients.splice(0).forEach((c) => c.socket.disconnect());
    logs.length = 0;
  });
  afterAll(async () => {
    await app.close();
  });

  it('chưa đăng nhập / không thuộc hội thoại thì không gọi được', async () => {
    const anon = new Client(url, '');
    clients.push(anon);
    expect(
      (
        await anon.emit('call:start', {
          conversationId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
        })
      ).ok,
    ).toBe(false);
    const c3 = await client('u3');
    const r = await c3.emit('call:start', {
      conversationId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      kind: 'audio',
    });
    expect(r.ok).toBe(false);
  });

  it('gọi video 1-1: đổ chuông → nghe máy → chuyển tín hiệu → tắt mic → cúp máy → nhật ký có thời lượng', async () => {
    const a = await client('u1');
    const b = await client('u2');
    const r = await a.emit<{
      call: PublicCall;
      peers: string[];
      iceServers: unknown[];
    }>('call:start', {
      conversationId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      kind: 'video',
    });
    expect(r.ok).toBe(true);
    expect(r.data!.iceServers.length).toBeGreaterThan(0);
    await b.until(() => b.got('call:incoming').length > 0);
    const inc = b.got('call:incoming')[0].data as PublicCall;
    expect(inc.kind).toBe('video');
    expect(inc.callerName).toBe('An');
    const acc = await b.emit<{ peers: string[] }>('call:accept', {
      callId: inc.id,
    });
    expect(acc.data!.peers).toEqual(['u1']);
    await a.until(() => a.got('call:peer-joined').length > 0);
    // tín hiệu chỉ tới đúng người trong cuộc gọi
    expect(
      (
        await b.emit('call:signal', {
          callId: inc.id,
          to: 'u1',
          data: { sdp: 'offer' },
        })
      ).ok,
    ).toBe(true);
    await a.until(() => a.got('call:signal').length > 0);
    expect(a.got('call:signal')[0].data).toEqual({
      callId: inc.id,
      from: 'u2',
      data: { sdp: 'offer' },
    });
    expect(
      (await b.emit('call:signal', { callId: inc.id, to: 'u3', data: {} })).ok,
    ).toBe(false);
    await b.emit('call:media', { callId: inc.id, mic: false });
    await a.until(() =>
      a
        .got('call:update')
        .some((e) =>
          (e.data as PublicCall).members.some(
            (m) => m.userId === 'u2' && !m.mic,
          ),
        ),
    );
    await a.emit('call:leave', { callId: inc.id });
    await b.until(() => b.got('call:ended').length > 0);
    await b.until(() => logs.length > 0);
    expect(logs[0].type).toBe('CALL');
    expect(logs[0].text).toMatch(/Cuộc gọi video · 0:0\d/);
  });

  it('từ chối cuộc gọi 1-1: kết thúc ngay, nhật ký "bị từ chối"', async () => {
    const a = await client('u1');
    const b = await client('u2');
    await a.emit('call:start', {
      conversationId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      kind: 'audio',
    });
    await b.until(() => b.got('call:incoming').length > 0);
    const inc = b.got('call:incoming')[0].data as PublicCall;
    await b.emit('call:decline', { callId: inc.id });
    await a.until(() => a.got('call:ended').length > 0);
    await a.until(() => logs.length > 0);
    expect(logs[0].text).toContain('bị từ chối');
  });

  it('gọi nhóm: người thứ ba vào sau nhận danh sách người đang trong cuộc gọi; đang bận thì không gọi cuộc khác', async () => {
    const a = await client('u1');
    const b = await client('u2');
    const c = await client('u3');
    const s = await a.emit<{ call: PublicCall }>('call:start', {
      conversationId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
      kind: 'audio',
    });
    const id = s.data!.call.id;
    await b.until(() => b.got('call:incoming').length > 0);
    await c.until(() => c.got('call:incoming').length > 0);
    await b.emit('call:accept', { callId: id });
    const jc = await c.emit<{ peers: string[] }>('call:accept', { callId: id });
    expect(jc.data!.peers.sort()).toEqual(['u1', 'u2']);
    // a đang trong cuộc gọi nhóm -> không bắt đầu cuộc gọi 1-1 khác
    const other = await a.emit('call:start', {
      conversationId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      kind: 'audio',
    });
    expect(other.ok).toBe(false);
    // a rời: nhóm vẫn còn b, c
    await a.emit('call:leave', { callId: id });
    await b.until(() => b.got('call:peer-left').length > 0);
    expect(b.got('call:ended')).toHaveLength(0);
    await b.emit('call:leave', { callId: id });
    await c.emit('call:leave', { callId: id });
    await c.until(() => c.got('call:ended').length > 0);
  });
});
