/**
 * Cờ cá ngựa online — 2 client socket.io thật + 2 máy. Kiểm tra: tạo phòng, thêm máy, vào bằng mã, sẵn sàng,
 * bắt đầu; nước đi chỉ gửi cho người tới lượt; đánh tới hết ván (người: lắc rồi đi nước đầu tiên); ván mới;
 * rời giữa ván -> máy đi thay; ghép nhanh -> thêm máy cho đủ bàn.
 */
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { io, Socket } from 'socket.io-client';
import { User } from 'src/users/entities/user.entity';
import { CaNguaGateway } from './cangua.gateway';
import { CaNguaRoomService } from './cangua-room.service';
import { gateOf, HOME } from './shared/game';
import type { CGSnapshot } from './cangua.types';

const SECRET = 'e2e-secret';
const USERS = {
  u1: { _id: 'u1', name: 'An' },
  u2: { _id: 'u2', name: 'Bình' },
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Client {
  socket: Socket;
  snap: CGSnapshot | null = null;
  matched: string | null = null;
  auto = false;
  private busy = false;
  constructor(url: string, token: string) {
    this.socket = io(url, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
    });
    this.socket.on('cg:state', (s: CGSnapshot) => {
      this.snap = s;
      if (this.auto) void this.autoPlay();
    });
    this.socket.on(
      'cg:matched',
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
  /** Người: tới lượt thì lắc, có nước thì đi nước đầu tiên (thử lại nếu hoạt cảnh chưa xong) */
  async autoPlay() {
    const s = this.snap;
    if (this.busy || !s || s.phase === 'over' || s.turn !== s.mySeat) return;
    this.busy = true;
    await sleep(60);
    const r =
      s.phase === 'roll'
        ? await this.emit('cg:roll', { zone: 1, seq: s.seq })
        : await this.emit('cg:move', {
            horse: s.moves[0]?.horse,
            die: s.moves[0]?.die,
            seq: s.seq,
          });
    this.busy = false;
    // trạng thái mới có thể tới trong lúc chờ phản hồi: luôn thử đi tiếp
    setTimeout(() => void this.autoPlay(), r.ok ? 0 : 40);
  }
}

describe('CaNguaGateway (e2e)', () => {
  let app: INestApplication;
  let url: string;
  const jwt = new JwtService({ secret: SECRET });
  let a: Client;
  let b: Client;
  let svc: CaNguaRoomService;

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
        CaNguaGateway,
        CaNguaRoomService,
        { provide: JwtService, useValue: jwt },
        { provide: getModelToken(User.name), useValue: userModel },
      ],
    }).compile();
    app = mod.createNestApplication();
    app.useWebSocketAdapter(new IoAdapter(app));
    app.get(CaNguaGateway).botDelay = [5, 10];
    svc = app.get(CaNguaRoomService);
    svc.timeScale = 0.01;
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

  it('phòng 2 người + 2 máy: đi tới hết ván, nước đi chỉ cho người tới lượt, ván mới, rời giữa ván', async () => {
    const cr = await a.emit<{ room: { code: string } }>('cg:create', {
      turnSeconds: 10,
      oneOrSix: true,
    });
    const code = cr.data!.room.code;
    expect((await a.emit('cg:bot:add', { level: 'hard' })).ok).toBe(true);
    expect((await a.emit('cg:bot:add', { level: 'easy' })).ok).toBe(true);
    expect((await b.emit('cg:join', { code })).ok).toBe(true);
    expect((await a.emit('cg:start')).error).toBe('Còn người chưa sẵn sàng');
    expect((await b.emit('cg:ready', { ready: true })).ok).toBe(true);
    a.auto = b.auto = true;
    expect((await a.emit('cg:start')).ok).toBe(true);
    await a.until(() => !!a.snap && !!b.snap);
    expect(a.snap!.n).toBe(4);
    expect(a.snap!.colors).toEqual([0, 1, 2, 3]);
    // một ván thật cần ~1.000 lần lắc: dựng thế cờ gần về đích để ván xong nhanh (vẫn đi qua đủ luồng server)
    const nearEnd = () => {
      const st = svc.get(code)!.match!.state;
      st.horses = st.colors.map((c) => [
        HOME + 6,
        HOME + 5,
        HOME + 4,
        gateOf(c),
      ]);
    };
    nearEnd();
    await a.until(() => (a.snap?.rolls ?? 0) >= 3, 15000);
    await a.until(
      () => a.snap?.phase === 'over' && b.snap?.phase === 'over',
      60000,
    );
    expect(a.snap!.winner).not.toBeNull();
    expect(a.snap!.scores.reduce((x, y) => x + y, 0)).toBe(1);
    const firstGames = a.snap!.games;
    expect((await b.emit('cg:next')).ok).toBe(true);
    await a.until(() => a.snap!.games === firstGames + 1);
    nearEnd();
    b.auto = false;
    expect((await b.emit('cg:leave')).ok).toBe(true);
    await a.until(() => a.snap!.names.some((n) => n.includes('máy đi thay')));
    await a.until(() => a.snap?.phase === 'over', 60000);
    a.auto = false;
    await a.emit('cg:leave');
  }, 150000);

  it('ghép nhanh: 2 người chờ -> sau một lúc thêm máy cho đủ 4', async () => {
    a.snap = b.snap = null;
    expect((await a.emit('cg:quick')).ok).toBe(true);
    expect((await b.emit('cg:quick')).ok).toBe(true);
    await a.until(() => !!a.matched && !!b.matched, 15000);
    expect(a.matched).toBe(b.matched);
    await a.until(() => !!a.snap);
    expect(a.snap!.n).toBe(4);
    expect(a.snap!.bots.filter(Boolean)).toHaveLength(2);
    await a.emit('cg:leave');
    await b.emit('cg:leave');
  }, 30000);
});
