/**
 * Game nhóm online (khung party) — client socket.io thật:
 * Nối Chữ Bom: tạo phòng, vào bằng mã, sẵn sàng, bắt đầu, người cầm bom gõ từ (người khác thấy "đang gõ"),
 * bom chuyền đi; Đấu Trí: trả lời, không lộ đáp án trước khi công bố; ghép nhanh; mất kết nối.
 */
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { io, Socket } from 'socket.io-client';
import { User } from 'src/users/entities/user.entity';
import { continuations } from './engines/noichu';
import { DauTriGateway, KeLacGateway, NoiChuGateway } from './party.games';
import type { PartyStateMsg } from './party.types';

const SECRET = 'e2e-secret';
const USERS = {
  u1: { _id: 'u1', name: 'An' },
  u2: { _id: 'u2', name: 'Bình' },
  u3: { _id: 'u3', name: 'Châu' },
  u4: { _id: 'u4', name: 'Dũng' },
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Client {
  socket: Socket;
  state: Record<string, PartyStateMsg | null> = {};
  fx: { from: string; data: unknown }[] = [];
  matched: string | null = null;
  rooms: { status: string }[] = [];
  constructor(url: string, token: string) {
    this.socket = io(url, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
    });
    for (const p of ['nb', 'dt', 'kl']) {
      this.socket.on(`${p}:state`, (s: PartyStateMsg) => (this.state[p] = s));
      this.socket.on(
        `${p}:matched`,
        ({ code }: { code: string }) => (this.matched = code),
      );
      this.socket.on(`${p}:room`, (r: { status: string }) =>
        this.rooms.push(r),
      );
    }
    this.socket.on('nb:fx', (f: { from: string; data: unknown }) =>
      this.fx.push(f),
    );
  }
  view<T>(p: string) {
    return (this.state[p]?.view ?? null) as T | null;
  }
  emit<T = unknown>(ev: string, body?: unknown) {
    return this.socket.timeout(4000).emitWithAck(ev, body) as Promise<{
      ok: boolean;
      error?: string;
      data?: T;
    }>;
  }
  async until(fn: () => boolean, ms = 8000) {
    const t0 = Date.now();
    while (!fn()) {
      if (Date.now() - t0 > ms) throw new Error('hết thời gian chờ');
      await sleep(20);
    }
  }
}

describe('Party gateways (e2e)', () => {
  let app: INestApplication;
  let url: string;
  const jwt = new JwtService({ secret: SECRET });
  let a: Client;
  let b: Client;
  let nb: InstanceType<typeof NoiChuGateway>;

  beforeAll(async () => {
    const userModel = {
      findById: (id: string) => ({
        select: () => ({
          lean: () => Promise.resolve(USERS[id as keyof typeof USERS] ?? null),
        }),
      }),
    };
    const mod = await Test.createTestingModule({
      providers: [
        NoiChuGateway,
        DauTriGateway,
        KeLacGateway,
        { provide: JwtService, useValue: jwt },
        { provide: getModelToken(User.name), useValue: userModel },
      ],
    }).compile();
    app = mod.createNestApplication();
    app.useWebSocketAdapter(new IoAdapter(app));
    await app.listen(0);
    url = `http://127.0.0.1:${(app.getHttpServer() as { address(): AddressInfo }).address().port}`;
    nb = mod.get(NoiChuGateway);
  });
  afterAll(async () => {
    await app.close();
  });
  const client = (id: keyof typeof USERS) =>
    new Client(url, jwt.sign({ sub: id }, { secret: SECRET }));
  beforeEach(() => {
    a = client('u1');
    b = client('u2');
  });
  afterEach(() => {
    a.socket.disconnect();
    b.socket.disconnect();
  });

  it('chưa đăng nhập thì bị từ chối', async () => {
    const anon = new Client(url, '');
    const r = await anon.emit('nb:list');
    expect(r.ok).toBe(false);
    anon.socket.disconnect();
  });

  it('Nối Chữ Bom: tạo phòng → vào bằng mã → bắt đầu → gõ đúng thì bom chuyền đi', async () => {
    const c = await a.emit<{
      room: { code: string; settings: { lives: number } };
    }>('nb:create', { lives: 2, turnSeconds: 16 });
    expect(c.ok).toBe(true);
    const code = c.data!.room.code;
    expect(c.data!.room.settings.lives).toBe(2);
    expect((await b.emit('nb:join', { code })).ok).toBe(true);
    expect((await a.emit('nb:start')).ok).toBe(false); // b chưa sẵn sàng
    await b.emit('nb:ready', { ready: true });
    expect((await a.emit('nb:start')).ok).toBe(true);

    // rút ngắn phần mở màn cho test
    const room = nb.rooms.get(code)!;
    room.match!.phaseUntil = Date.now();
    nb.rooms.tick(room);
    (nb as unknown as { afterChange(r: unknown): void }).afterChange(room);

    type V = { phase: string; holder: string; word: string; isHolder: boolean };
    await a.until(() => a.view<V>('nb')?.phase === 'play');
    const v = a.view<V>('nb')!;
    const holder = v.holder === 'u1' ? a : b;
    const other = holder === a ? b : a;
    expect(other.view<V>('nb')!.isHolder).toBe(false);

    // người khác thấy đang gõ
    await holder.emit('nb:act', { type: 'type', payload: { text: 'mì' } });
    await other.until(() => other.fx.length > 0);
    expect((other.fx[0].data as { text: string }).text).toBe('mì');

    // gõ sai thì báo lỗi riêng, gõ đúng thì bom sang người kia
    const bad = await holder.emit('nb:act', {
      type: 'submit',
      payload: { text: 'xyz abc' },
    });
    expect(bad.ok).toBe(false);
    const word = continuations(v.word.split(' ')[1], new Set([v.word]))[0];
    const good = await holder.emit('nb:act', {
      type: 'submit',
      payload: { text: word },
    });
    expect(good.ok).toBe(true);
    await other.until(() => other.view<V>('nb')?.isHolder === true);
    expect(other.view<V>('nb')!.word).toBe(word);
  });

  it('Đấu Trí: đáp án chỉ lộ khi công bố; cả hai trả lời thì công bố ngay', async () => {
    const c = await a.emit<{ room: { code: string } }>('dt:create', {
      count: 10,
      seconds: 20,
    });
    const code = c.data!.room.code;
    await b.emit('dt:join', { code });
    await b.emit('dt:ready', { ready: true });
    await a.emit('dt:start');
    type V = {
      phase: string;
      correct: number | null;
      question: { options: string[] } | null;
    };
    await a.until(() => a.view<V>('dt')?.phase === 'question', 6000);
    expect(a.view<V>('dt')!.correct).toBeNull();
    expect(a.view<V>('dt')!.question!.options).toHaveLength(4);
    expect(
      (await a.emit('dt:act', { type: 'answer', payload: { index: 0 } })).ok,
    ).toBe(true);
    expect(
      (await a.emit('dt:act', { type: 'answer', payload: { index: 1 } })).ok,
    ).toBe(false);
    await b.emit('dt:act', { type: 'answer', payload: { index: 1 } });
    await a.until(() => a.view<V>('dt')?.phase === 'reveal');
    expect(typeof a.view<V>('dt')!.correct).toBe('number');
  });

  it('Ai Là Kẻ Lạc cần ít nhất 3 người', async () => {
    const c = await a.emit<{ room: { code: string } }>('kl:create', {});
    await b.emit('kl:join', { code: c.data!.room.code });
    await b.emit('kl:ready', { ready: true });
    const r = await a.emit('kl:start');
    expect(r.ok).toBe(false);
    expect(r.error).toContain('3');
  });

  it('ghép nhanh: 2 người chờ đủ lâu thì vào chung một bàn đang chơi', async () => {
    await a.emit('dt:quick');
    await b.emit('dt:quick');
    await a.until(() => !!a.matched && !!b.matched, 12000);
    expect(a.matched).toBe(b.matched);
  }, 15000);

  it('chat trong phòng tới mọi người', async () => {
    const c = await a.emit<{ room: { code: string } }>('kl:create', {});
    await b.emit('kl:join', { code: c.data!.room.code });
    const got: string[] = [];
    b.socket.on('kl:chat', (m: { text: string }) => got.push(m.text));
    await a.emit('kl:chat', { text: 'xin chào' });
    await b.until(() => got.includes('xin chào'));
  });
});
