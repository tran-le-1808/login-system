/**
 * Lô tô online — 2 client socket.io thật + 3 máy. Kiểm tra: tạo phòng, thêm máy, vào bằng mã, sẵn sàng,
 * bắt đầu; mỗi người chỉ thấy tờ mình; server rao số; người tự kinh khi đủ hàng; kinh sai bị phạt;
 * ván mới; rời giữa ván -> máy dò thay; ghép nhanh -> thêm máy.
 */
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { io, Socket } from 'socket.io-client';
import { User } from 'src/users/entities/user.entity';
import { LotoGateway } from './loto.gateway';
import { LotoRoomService } from './loto-room.service';
import type { LTSnapshot } from './loto.types';
import { completeRows } from './shared/game';

const SECRET = 'e2e-secret';
const USERS = {
  u1: { _id: 'u1', name: 'An' },
  u2: { _id: 'u2', name: 'Bình' },
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Client {
  socket: Socket;
  snap: LTSnapshot | null = null;
  matched: string | null = null;
  auto = false;
  private sent = -1;
  constructor(url: string, token: string) {
    this.socket = io(url, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
    });
    this.socket.on('lt:state', (s: LTSnapshot) => {
      this.snap = s;
      if (this.auto) void this.autoKinh();
    });
    this.socket.on(
      'lt:matched',
      ({ code }: { code: string }) => (this.matched = code),
    );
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
  /** Đủ hàng thì kinh (mỗi số rao chỉ thử một lần) */
  async autoKinh() {
    const s = this.snap;
    if (!s || s.phase === 'over' || s.mySeat < 0) return;
    if (s.winners.some((w) => w.seat === s.mySeat)) return;
    if (this.sent === s.called.length) return;
    const set = new Set(s.called);
    if (!s.tickets.some((t) => completeRows(t, set).length)) return;
    this.sent = s.called.length;
    await this.emit('lt:kinh');
  }
}

describe('LotoGateway (e2e)', () => {
  let app: INestApplication;
  let url: string;
  const jwt = new JwtService({ secret: SECRET });
  let a: Client;
  let b: Client;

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
        LotoGateway,
        LotoRoomService,
        { provide: JwtService, useValue: jwt },
        { provide: getModelToken(User.name), useValue: userModel },
      ],
    }).compile();
    app = mod.createNestApplication();
    app.useWebSocketAdapter(new IoAdapter(app));
    app.get(LotoRoomService).timeScale = 0.02;
    await app.listen(0);
    url = `http://127.0.0.1:${(app.getHttpServer() as { address(): AddressInfo }).address().port}`;
    a = new Client(url, await jwt.signAsync({ sub: 'u1' }));
    b = new Client(url, await jwt.signAsync({ sub: 'u2' }));
    await Promise.all([a, b].map((c) => c.until(() => c.socket.connected)));
  });

  afterAll(async () => {
    a.socket.close();
    b.socket.close();
    await app.close();
  });

  it('phòng 2 người + 3 máy: rao tới hết ván, chỉ thấy tờ mình, kinh sai bị phạt, ván mới, rời giữa ván', async () => {
    const cr = await a.emit<{ room: { code: string } }>('lt:create', {
      tickets: 2,
      bet: 10,
      speed: 'fast',
    });
    const code = cr.data!.room.code;
    for (const level of ['slow', 'normal', 'fast'])
      expect((await a.emit('lt:bot:add', { level })).ok).toBe(true);
    expect((await b.emit('lt:join', { code })).ok).toBe(true);
    expect((await a.emit('lt:start')).error).toBe('Còn người chưa sẵn sàng');
    expect((await b.emit('lt:ready', { ready: true })).ok).toBe(true);
    expect((await a.emit('lt:start')).ok).toBe(true);
    await a.until(() => !!a.snap && !!b.snap);
    expect(a.snap!.n).toBe(5);
    expect(a.snap!.tickets).toHaveLength(2);
    expect(a.snap!.tickets).not.toEqual(b.snap!.tickets);
    // kinh sai ngay đầu ván
    const wrong = await b.emit('lt:kinh');
    expect(wrong.ok).toBe(false);
    await b.until(() => (b.snap?.blockedFor ?? 0) > 0);
    a.auto = b.auto = true;
    await a.until(
      () => a.snap?.phase === 'over' && b.snap?.phase === 'over',
      30000,
    );
    expect(a.snap!.winners.length).toBeGreaterThan(0);
    expect(a.snap!.called.length).toBeGreaterThan(4);
    expect(a.snap!.scores.reduce((x, y) => x + y, 0)).toBe(0);
    const firstGames = a.snap!.games;
    expect((await b.emit('lt:next')).ok).toBe(true);
    await a.until(() => a.snap!.games === firstGames + 1);
    b.auto = false;
    expect((await b.emit('lt:leave')).ok).toBe(true);
    await a.until(() => a.snap!.names.some((n) => n.includes('máy dò thay')));
    await a.until(() => a.snap?.phase === 'over', 30000);
    a.auto = false;
    await a.emit('lt:leave');
  }, 90000);

  it('ghép nhanh: 2 người chờ -> sau một lúc thêm máy cho đủ 5', async () => {
    a.snap = b.snap = null;
    expect((await a.emit('lt:quick')).ok).toBe(true);
    expect((await b.emit('lt:quick')).ok).toBe(true);
    await a.until(() => !!a.matched && !!b.matched, 15000);
    expect(a.matched).toBe(b.matched);
    await a.until(() => !!a.snap);
    expect(a.snap!.n).toBe(5);
    expect(a.snap!.bots.filter(Boolean)).toHaveLength(3);
    await a.emit('lt:leave');
    await b.emit('lt:leave');
  }, 30000);
});
