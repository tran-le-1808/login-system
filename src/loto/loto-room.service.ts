import { Injectable } from '@nestjs/common';
import { randomInt } from 'crypto';
import {
  botReactDelay,
  callNext,
  close,
  CLOSE_MS,
  deal,
  findLine,
  kinh,
  LT_ERROR_VI,
  LT_SPEEDS,
  viewOf,
  type ActResult as LTActResult,
  type LTBotLevel,
} from './shared/game';
import { annotateVoice, nextCallDelay, VOICE_GAP_MS } from './shared/pace';
import {
  BET_OPTIONS,
  LT_MAX_ROOM,
  LTRoomSettings,
  LTSnapshot,
  PublicRoom,
  Room,
  RoomChatMessage,
  RoomPlayer,
} from './loto.types';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_CHAT = 100;
const BOT_NAMES = [
  'Cô Ba',
  'Chú Tư',
  'Dì Năm',
  'Anh Sáu',
  'Chị Bảy',
  'Bác Tám',
  'Út Chín',
  'Ông Mười',
];
/** Chờ trước khi rao số đầu tiên */
export const FIRST_CALL_MS = 2500;

export const DEFAULT_SETTINGS: LTRoomSettings = {
  isPrivate: false,
  quick: false,
  speed: 'normal',
  tickets: 2,
  bet: 10,
};

type NewPlayer = Pick<RoomPlayer, 'userId' | 'name' | 'avatar' | 'socketId'>;
export type ActResult = { ok: true } | { ok: false; error: string };

/** Việc server tự làm tiếp theo (rao số / máy kinh / chốt sổ) */
export interface Plan {
  wait: number;
  run: () => boolean;
}

/**
 * PHÒNG LÔ TÔ (bộ nhớ trong) — server có thẩm quyền: chia tờ, rao số theo nhịp, kiểm tra kinh, chốt sổ, chia hũ.
 * Máy (bot) là người chơi trong phòng (userId "bot:..."), server tự kinh cho máy khi đủ hàng.
 */
@Injectable()
export class LotoRoomService {
  private rooms = new Map<string, Room>();
  private userRoom = new Map<string, string>();
  now: () => number = () => Date.now();
  rng: () => number = Math.random;
  /** Hệ số nhịp rao (test có thể rút ngắn) */
  timeScale = 1;

  normalizeCode(code: unknown): string {
    return typeof code === 'string'
      ? code.trim().toUpperCase().slice(0, 6)
      : '';
  }
  get(code: string) {
    return this.rooms.get(code);
  }
  getRoomOfUser(userId: string) {
    const code = this.userRoom.get(userId);
    return code ? this.rooms.get(code) : undefined;
  }
  findPlayer(room: Room, userId: string) {
    return room.players.find((p) => p.userId === userId);
  }

  private newCode(): string {
    for (;;) {
      let c = '';
      for (let i = 0; i < 6; i++)
        c += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!this.rooms.has(c)) return c;
    }
  }

  sanitizeSettings(
    patch: Partial<LTRoomSettings> | undefined,
    base: LTRoomSettings,
  ): LTRoomSettings {
    const p = patch ?? {};
    return {
      isPrivate:
        typeof p.isPrivate === 'boolean' ? p.isPrivate : base.isPrivate,
      quick: typeof p.quick === 'boolean' ? p.quick : base.quick,
      speed:
        typeof p.speed === 'string' && p.speed in LT_SPEEDS
          ? p.speed
          : base.speed,
      tickets: [1, 2, 3].includes(Number(p.tickets))
        ? Number(p.tickets)
        : base.tickets,
      bet: BET_OPTIONS.includes(Number(p.bet)) ? Number(p.bet) : base.bet,
    };
  }

  create(user: NewPlayer, settings?: Partial<LTRoomSettings>): Room {
    const room: Room = {
      code: this.newCode(),
      hostId: user.userId,
      status: 'lobby',
      settings: this.sanitizeSettings(settings, DEFAULT_SETTINGS),
      players: [],
      chat: [],
      match: null,
      scores: {},
      games: 0,
      createdAt: this.now(),
    };
    this.rooms.set(room.code, room);
    this.addPlayer(room, user);
    return room;
  }

  private freeSeat(room: Room): number {
    const used = new Set(room.players.map((p) => p.seat));
    for (let s = 0; s < LT_MAX_ROOM; s++) if (!used.has(s)) return s;
    return -1;
  }

  addPlayer(room: Room, user: NewPlayer): RoomPlayer | null {
    if (room.players.length >= LT_MAX_ROOM) return null;
    const p: RoomPlayer = {
      ...user,
      seat: this.freeSeat(room),
      ready: false,
      connected: true,
      joinedAt: this.now(),
      botLevel: null,
    };
    room.players.push(p);
    room.players.sort((a, b) => a.seat - b.seat);
    this.userRoom.set(user.userId, room.code);
    return p;
  }

  addBot(room: Room, level: LTBotLevel): RoomPlayer | null {
    if (room.players.length >= LT_MAX_ROOM) return null;
    const used = new Set(room.players.map((p) => p.name));
    const p: RoomPlayer = {
      userId: `bot:${room.code}:${randomInt(1e9)}`,
      name: BOT_NAMES.find((n) => !used.has(n)) ?? 'Máy',
      seat: this.freeSeat(room),
      ready: true,
      connected: true,
      socketId: null,
      joinedAt: this.now(),
      botLevel: level,
    };
    room.players.push(p);
    room.players.sort((a, b) => a.seat - b.seat);
    return p;
  }

  /** Xoá người khỏi phòng; trả về true nếu phòng bị xoá (không còn người thật) */
  removeUser(room: Room, userId: string): boolean {
    room.players = room.players.filter((p) => p.userId !== userId);
    if (this.userRoom.get(userId) === room.code) this.userRoom.delete(userId);
    if (!room.players.some((p) => !p.botLevel)) {
      for (const p of room.players) this.userRoom.delete(p.userId);
      this.rooms.delete(room.code);
      return true;
    }
    if (room.hostId === userId) this.transferHost(room);
    room.players.forEach((p) => (p.ready = !!p.botLevel));
    return false;
  }

  transferHost(room: Room) {
    const next =
      room.players.find(
        (p) => !p.botLevel && p.userId !== room.hostId && p.connected,
      ) ?? room.players.find((p) => !p.botLevel && p.userId !== room.hostId);
    if (next) room.hostId = next.userId;
    return next;
  }

  updateSettings(room: Room, patch: Partial<LTRoomSettings>) {
    room.settings = this.sanitizeSettings(
      { ...patch, quick: room.settings.quick },
      room.settings,
    );
    room.players.forEach((p) => (p.ready = !!p.botLevel));
  }

  addChat(
    room: Room,
    msg: Omit<RoomChatMessage, 'id' | 'createdAt'>,
  ): RoomChatMessage {
    const m: RoomChatMessage = {
      ...msg,
      id: `${this.now()}-${randomInt(1e9)}`,
      createdAt: this.now(),
    };
    room.chat.push(m);
    if (room.chat.length > MAX_CHAT)
      room.chat.splice(0, room.chat.length - MAX_CHAT);
    return m;
  }

  toPublic(room: Room): PublicRoom {
    return {
      code: room.code,
      hostId: room.hostId,
      status: room.status,
      settings: room.settings,
      players: room.players.map(({ socketId: _s, ...p }) => {
        void _s;
        return p;
      }),
      createdAt: room.createdAt,
    };
  }

  listPublic(): PublicRoom[] {
    return [...this.rooms.values()]
      .filter((r) => !r.settings.isPrivate && !r.settings.quick)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50)
      .map((r) => this.toPublic(r));
  }

  // ------------------------------------------------------------------ ván lô tô

  callMs(room: Room) {
    return LT_SPEEDS[room.settings.speed].ms * this.timeScale;
  }

  startGame(room: Room) {
    const ps = room.players.slice().sort((a, b) => a.seat - b.seat);
    const state = deal(
      ps.map(() => room.settings.tickets),
      room.settings.bet,
      this.rng,
    );
    room.games += 1;
    room.status = 'playing';
    for (const p of ps) room.scores[p.userId] ??= 0;
    room.match = {
      state,
      players: ps.map((p) => p.userId),
      names: ps.map((p) => p.name),
      bots: ps.map((p) => p.botLevel ?? null),
      nextCallAt: this.now() + FIRST_CALL_MS * this.timeScale,
      closeAt: null,
      botKinhAt: {},
      seq: 0,
    };
  }

  seatOf(room: Room, userId: string) {
    return room.match ? room.match.players.indexOf(userId) : -1;
  }

  /** Sau mỗi thay đổi: tăng seq, hẹn máy kinh, mở chốt sổ, chia xu khi xong */
  private after(room: Room) {
    const m = room.match!;
    const s = m.state;
    m.seq += 1;
    if (s.phase === 'over') {
      m.closeAt = null;
      m.botKinhAt = {};
      if (s.payouts)
        m.players.forEach(
          (id, i) => (room.scores[id] = (room.scores[id] ?? 0) + s.payouts![i]),
        );
      room.status = 'finished';
      return;
    }
    if (s.phase === 'closing' && m.closeAt === null)
      m.closeAt = this.now() + CLOSE_MS * this.timeScale;
    m.bots.forEach((level, seat) => {
      if (!level || m.botKinhAt[seat] !== undefined) return;
      if (s.winners.some((w) => w.seat === seat) || !findLine(s, seat)) return;
      m.botKinhAt[seat] =
        this.now() + botReactDelay(level, this.rng) * this.timeScale;
    });
  }

  /** Áp dụng thay đổi; gắn câu đọc cho sự kiện mới. `spoken` = thời gian đọc thêm (ms, đã nhân timeScale) */
  private apply(room: Room, r: LTActResult): ActResult & { spoken: number } {
    const m = room.match!;
    let spoken = 0;
    if (r.state) {
      spoken =
        annotateVoice(
          r.state,
          m.state.evId,
          LT_SPEEDS[room.settings.speed].ms,
          this.rng,
        ) * this.timeScale;
      m.state = r.state;
      this.after(room);
    }
    return r.ok
      ? { ok: true, spoken }
      : { ok: false, error: LT_ERROR_VI[r.error], spoken };
  }

  /** Câu kinh / kinh sai đọc nối sau câu đang rao: lùi số kế lại cho đọc xong */
  private applyAndWait(room: Room, r: LTActResult): ActResult {
    const res = this.apply(room, r);
    const m = room.match;
    if (res.spoken > 0 && m && m.state.phase === 'playing')
      m.nextCallAt += res.spoken + VOICE_GAP_MS * this.timeScale;
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  }

  /** Người chơi hô "Kinh!" (sai thì bị phạt, vẫn báo cho cả phòng) */
  kinh(room: Room, userId: string): ActResult {
    const m = room.match;
    if (room.status !== 'playing' || !m)
      return { ok: false, error: 'Ván chưa bắt đầu' };
    const seat = this.seatOf(room, userId);
    if (seat < 0) return { ok: false, error: 'Bạn không ở trong ván' };
    return this.applyAndWait(room, kinh(m.state, seat));
  }

  /** Việc kế tiếp sớm nhất: rao số, máy kinh, hoặc chốt sổ */
  plan(room: Room): Plan | null {
    const m = room.match;
    if (room.status !== 'playing' || !m || m.state.phase === 'over')
      return null;
    const now = this.now();
    const jobs: { at: number; run: () => boolean }[] = [];
    if (m.state.phase === 'playing')
      jobs.push({
        at: m.nextCallAt,
        run: () => {
          // chờ người rao đọc xong câu của số này (và câu "có người chờ") mới bốc số kế
          const res = this.apply(room, callNext(m.state));
          m.nextCallAt =
            this.now() +
            nextCallDelay(
              LT_SPEEDS[room.settings.speed].ms,
              res.spoken / this.timeScale,
            ) *
              this.timeScale;
          return res.ok;
        },
      });
    if (m.state.phase === 'closing' && m.closeAt !== null)
      jobs.push({
        at: m.closeAt,
        run: () => this.apply(room, close(m.state)).ok,
      });
    for (const [k, at] of Object.entries(m.botKinhAt)) {
      const seat = Number(k);
      jobs.push({
        at,
        run: () => {
          delete m.botKinhAt[seat];
          if (!findLine(m.state, seat)) return true;
          this.applyAndWait(room, kinh(m.state, seat));
          return true;
        },
      });
    }
    if (!jobs.length) return null;
    const job = jobs.sort((a, b) => a.at - b.at)[0];
    return { wait: Math.max(0, job.at - now), run: job.run };
  }

  /** Người rời giữa ván: máy dò thay cho hết ván */
  replaceWithBot(room: Room, userId: string) {
    const m = room.match;
    if (!m || room.status !== 'playing') return;
    const seat = this.seatOf(room, userId);
    if (seat < 0) return;
    m.bots[seat] = 'normal';
    m.names[seat] = `${m.names[seat]} (máy dò thay)`;
    m.players[seat] = `bot:left:${userId}`;
    this.after(room);
  }

  resetToLobby(room: Room) {
    room.status = 'lobby';
    room.match = null;
    room.players.forEach((p) => (p.ready = !!p.botLevel));
  }

  snapshotFor(room: Room, userId: string): LTSnapshot | null {
    const m = room.match;
    if (!m) return null;
    const conn = m.players.map(
      (id) => room.players.find((p) => p.userId === id)?.connected ?? false,
    );
    return {
      ...viewOf(m.state, m.players.indexOf(userId)),
      seq: m.seq,
      players: m.players,
      names: m.names,
      bots: m.bots.map((b) => !!b),
      connected: conn,
      scores: m.players.map((id) => room.scores[id] ?? 0),
      games: room.games,
      nextCallAt: m.state.phase === 'playing' ? m.nextCallAt : null,
      callMs: m.state.called.length
        ? this.callMs(room)
        : FIRST_CALL_MS * this.timeScale,
      closeAt: m.state.phase === 'closing' ? m.closeAt : null,
      serverNow: this.now(),
    };
  }
}
