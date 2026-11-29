/**
 * Poker online — 2 client socket.io thật + 2 máy. Kiểm tra: tạo phòng, thêm máy, vào bằng mã, sẵn sàng,
 * bắt đầu; mỗi người chỉ thấy bài tẩy mình; chơi nhiều ván liền (tự chia ván mới); rời giữa chừng -> máy thay;
 * ghép nhanh -> thêm máy cho đủ bàn.
 */
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { io, Socket } from 'socket.io-client';
import { User } from 'src/users/entities/user.entity';
import { PokerGateway } from './poker.gateway';
import { PokerRoomService } from './poker-room.service';
import type { PKSnapshot } from './poker.types';

const SECRET = 'e2e-secret';
const USERS = {
  u1: { _id: 'u1', name: 'An' },
  u2: { _id: 'u2', name: 'Bình' },
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Client {
  socket: Socket;
  snap: PKSnapshot | null = null;
  matched: string | null = null;
  auto = false;
  private busy = false;
  constructor(url: string, token: string) {
    this.socket = io(url, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
    });
    this.socket.on('pk:state', (s: PKSnapshot) => {
      this.snap = s;
      if (this.auto) void this.autoPlay();
    });
    this.socket.on(
      'pk:matched',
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
  /** Người: luôn Xem / Theo */
  async autoPlay() {
    const s = this.snap;
    if (this.busy || !s || !s.legal) return;
    this.busy = true;
    await sleep(160);
    await this.emit('pk:act', {
      action: s.legal.canCheck ? { kind: 'check' } : { kind: 'call' },
      seq: s.seq,
    });
    this.busy = false;
    void this.autoPlay();
  }
}

describe('PokerGateway (e2e)', () => {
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
        PokerGateway,
        PokerRoomService,
        { provide: JwtService, useValue: jwt },
        { provide: getModelToken(User.name), useValue: userModel },
      ],
    }).compile();
    app = mod.createNestApplication();
    app.useWebSocketAdapter(new IoAdapter(app));
    app.get(PokerGateway).botDelay = [5, 10];
    app.get(PokerRoomService).timeScale = 0.02;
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

  it('phòng 2 người + 2 máy: nhiều ván liền, chỉ thấy bài mình, rời giữa chừng -> máy thay', async () => {
    const cr = await a.emit<{ room: { code: string } }>('pk:create', {
      blinds: 0,
      buyIn: 500,
    });
    const code = cr.data!.room.code;
    expect((await a.emit('pk:bot:add', { level: 'hard' })).ok).toBe(true);
    expect((await a.emit('pk:bot:add', { level: 'easy' })).ok).toBe(true);
    expect((await b.emit('pk:join', { code })).ok).toBe(true);
    expect((await a.emit('pk:start')).error).toBe('Còn người chưa sẵn sàng');
    expect((await b.emit('pk:ready', { ready: true })).ok).toBe(true);
    a.auto = b.auto = true;
    expect((await a.emit('pk:start')).ok).toBe(true);
    await a.until(() => !!a.snap && !!b.snap);
    expect(a.snap!.n).toBe(4);
    const sa = a.snap!.mySeat;
    const sb = b.snap!.mySeat;
    expect(sa).not.toBe(sb);
    expect(a.snap!.hole[sa]).toHaveLength(2);
    expect(a.snap!.hole[sb]).toBeNull();
    expect(b.snap!.hole[sa]).toBeNull();
    expect(b.snap!.hole[sb]).toHaveLength(2);
    await a.until(() => (a.snap?.handNo ?? 0) >= 4, 40000);
    expect(a.snap!.scores.reduce((x, y) => x + y, 0)).toBe(0);
    b.auto = false;
    expect((await b.emit('pk:leave')).ok).toBe(true);
    await a.until(() => a.snap!.names.some((n) => n.includes('máy chơi thay')));
    const at = a.snap!.handNo;
    await a.until(() => a.snap!.handNo >= at + 2, 40000);
    a.auto = false;
    await a.emit('pk:leave');
  }, 90000);

  it('ghép nhanh: 2 người chờ -> sau một lúc thêm máy cho đủ 4', async () => {
    a.snap = b.snap = null;
    expect((await a.emit('pk:quick')).ok).toBe(true);
    expect((await b.emit('pk:quick')).ok).toBe(true);
    await a.until(() => !!a.matched && !!b.matched, 15000);
    expect(a.matched).toBe(b.matched);
    await a.until(() => !!a.snap);
    expect(a.snap!.n).toBe(4);
    expect(a.snap!.bots.filter(Boolean)).toHaveLength(2);
    await a.emit('pk:leave');
    await b.emit('pk:leave');
  }, 30000);
});
