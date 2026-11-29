import { Injectable } from '@nestjs/common';
import { randomInt } from 'crypto';
import {
  CG_ERROR_VI,
  move,
  newGame,
  roll,
  type ActResult as CGActResult,
} from './shared/game';
import { botMove, type CGBotLevel } from './shared/bot';
import { animWaitMs } from './shared/pace';
import {
  CG_MAX_ROOM,
  CGRoomSettings,
  CGSnapshot,
  PublicRoom,
  Room,
  RoomChatMessage,
  RoomPlayer,
  TURN_OPTIONS,
} from './cangua.types';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_CHAT = 100;
const BOT_NAMES = ['Máy Xích Thố', 'Máy Ô Truy', 'Máy Bạch Mã', 'Máy Đích Lư'];

export const DEFAULT_SETTINGS: CGRoomSettings = {
  isPrivate: false,
  turnSeconds: 15,
  quick: false,
  oneOrSix: true,
};

type NewPlayer = Pick<RoomPlayer, 'userId' | 'name' | 'avatar' | 'socketId'>;
export type ActResult = { ok: true } | { ok: false; error: string };

/** Việc server tự làm tiếp theo (máy lắc / đi, người hết giờ) */
export interface Plan {
  wait: number;
  run: () => boolean;
}

/**
 * PHÒNG CỜ CÁ NGỰA (bộ nhớ trong) — server có thẩm quyền: xúc xắc, luật đi / đá / lên chuồng, đồng hồ, điểm.
 * Server chờ màn hình vẽ xong hoạt cảnh (xúc xắc lăn, ngựa nhảy) rồi mới cho máy đi và mới bắt đầu tính giờ.
 * Máy (bot) là người chơi trong phòng (userId "bot:..."), server tự đi cho máy.
 */
@Injectable()
export class CaNguaRoomService {
  private rooms = new Map<string, Room>();
  private userRoom = new Map<string, string>();
  now: () => number = () => Date.now();
  rng: () => number = Math.random;
  /** Hệ số thời gian hoạt cảnh (test có thể rút ngắn) */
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
    patch: Partial<CGRoomSettings> | undefined,
    base: CGRoomSettings,
  ): CGRoomSettings {
    const p = patch ?? {};
    return {
      isPrivate:
        typeof p.isPrivate === 'boolean' ? p.isPrivate : base.isPrivate,
      turnSeconds: TURN_OPTIONS.includes(Number(p.turnSeconds))
        ? Number(p.turnSeconds)
        : base.turnSeconds,
      quick: typeof p.quick === 'boolean' ? p.quick : base.quick,
      oneOrSix: typeof p.oneOrSix === 'boolean' ? p.oneOrSix : base.oneOrSix,
    };
  }

  create(user: NewPlayer, settings?: Partial<CGRoomSettings>): Room {
    const room: Room = {
      code: this.newCode(),
      hostId: user.userId,
      status: 'lobby',
      settings: this.sanitizeSettings(settings, DEFAULT_SETTINGS),
      players: [],
      chat: [],
      match: null,
      scores: {},
      lastWinner: null,
      games: 0,
      createdAt: this.now(),
    };
    this.rooms.set(room.code, room);
    this.addPlayer(room, user);
    return room;
  }

  private freeSeat(room: Room): number {
    const used = new Set(room.players.map((p) => p.seat));
    for (let s = 0; s < CG_MAX_ROOM; s++) if (!used.has(s)) return s;
    return -1;
  }

  addPlayer(room: Room, user: NewPlayer): RoomPlayer | null {
    if (room.players.length >= CG_MAX_ROOM) return null;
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

  addBot(room: Room, level: CGBotLevel): RoomPlayer | null {
    if (room.players.length >= CG_MAX_ROOM) return null;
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

  updateSettings(room: Room, patch: Partial<CGRoomSettings>) {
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

  // ------------------------------------------------------------------ ván cờ

  startGame(room: Room) {
    const ps = room.players.slice().sort((a, b) => a.seat - b.seat);
    const players = ps.map((p) => p.userId);
    const starterIdx =
      room.lastWinner !== null ? players.indexOf(room.lastWinner) : -1;
    const state = newGame(
      ps.length,
      { oneOrSix: room.settings.oneOrSix },
      starterIdx >= 0 ? starterIdx : Math.floor(this.rng() * ps.length),
    );
    room.games += 1;
    room.status = 'playing';
    for (const id of players) room.scores[id] ??= 0;
    const now = this.now();
    room.match = {
      state,
      players,
      names: ps.map((p) => p.name),
      bots: ps.map((p) => p.botLevel ?? null),
      readyAt: now,
      deadline: now + room.settings.turnSeconds * 1000,
      seq: 0,
    };
  }

  seatOf(room: Room, userId: string) {
    return room.match ? room.match.players.indexOf(userId) : -1;
  }

  private apply(room: Room, r: CGActResult): ActResult {
    if (!r.ok) return { ok: false, error: CG_ERROR_VI[r.error] };
    const m = room.match!;
    const now = this.now();
    m.readyAt =
      Math.max(now, m.readyAt) +
      animWaitMs(r.state, m.state.evId) * this.timeScale;
    m.state = r.state;
    m.seq += 1;
    m.deadline = m.readyAt + room.settings.turnSeconds * 1000;
    if (r.state.phase === 'over') {
      const w = r.state.winner;
      const id = w !== null ? m.players[w] : null;
      if (id) room.scores[id] = (room.scores[id] ?? 0) + 1;
      room.lastWinner = id && !id.startsWith('bot:left:') ? id : null;
      room.status = 'finished';
    }
    return { ok: true };
  }

  act(
    room: Room,
    userId: string,
    body: {
      kind: 'roll' | 'move';
      horse?: unknown;
      die?: unknown;
      zone?: unknown;
      seq?: unknown;
    },
  ): ActResult {
    const m = room.match;
    if (room.status !== 'playing' || !m)
      return { ok: false, error: 'Ván chưa bắt đầu' };
    const seat = this.seatOf(room, userId);
    if (seat < 0) return { ok: false, error: 'Bạn không ở trong ván' };
    if (typeof body.seq === 'number' && body.seq !== m.seq)
      return { ok: false, error: 'Bàn đã thay đổi, hãy thử lại' };
    if (this.now() < m.readyAt - 200)
      return { ok: false, error: 'Chờ chút — hoạt cảnh chưa xong' };
    if (body.kind === 'roll') {
      const z = Number(body.zone);
      const zone = Number.isInteger(z) && z >= 0 && z <= 3 ? z : null;
      return this.apply(room, roll(m.state, seat, this.rng, zone));
    }
    const die = body.die === undefined ? undefined : Number(body.die);
    return this.apply(room, move(m.state, seat, Number(body.horse), die));
  }

  /** Máy lắc / đi sau khi hoạt cảnh xong; người hết giờ: tự lắc / tự chọn nước (như máy mức Vừa) */
  plan(room: Room, botDelay: [number, number]): Plan | null {
    const m = room.match;
    if (room.status !== 'playing' || !m || m.state.phase === 'over')
      return null;
    const now = this.now();
    const seat = m.state.turn;
    const level: CGBotLevel = m.bots[seat] ?? 'normal';
    const step = () => {
      const s = m.state;
      if (s.phase === 'roll')
        return this.apply(
          room,
          roll(s, seat, this.rng, Math.floor(this.rng() * 4)),
        ).ok;
      const mv = botMove(s, seat, level, this.rng);
      return this.apply(room, move(s, seat, mv.horse, mv.die)).ok;
    };
    if (m.bots[seat]) {
      const think =
        botDelay[0] + this.rng() * Math.max(0, botDelay[1] - botDelay[0]);
      return { wait: Math.max(0, m.readyAt - now) + think, run: step };
    }
    return { wait: Math.max(0, m.deadline - now) + 50, run: step };
  }

  /** Người rời giữa ván: máy đi thay cho hết ván */
  replaceWithBot(room: Room, userId: string) {
    const m = room.match;
    if (!m || room.status !== 'playing') return;
    const seat = this.seatOf(room, userId);
    if (seat < 0) return;
    m.bots[seat] = 'normal';
    m.names[seat] = `${m.names[seat]} (máy đi thay)`;
    m.players[seat] = `bot:left:${userId}`;
  }

  resetToLobby(room: Room) {
    room.status = 'lobby';
    room.match = null;
    room.players.forEach((p) => (p.ready = !!p.botLevel));
  }

  snapshotFor(room: Room, userId: string): CGSnapshot | null {
    const m = room.match;
    if (!m) return null;
    const s = m.state;
    const mySeat = m.players.indexOf(userId);
    return {
      n: s.n,
      colors: s.colors,
      horses: s.horses,
      turn: s.turn,
      phase: s.phase,
      dice: s.dice,
      left: s.left,
      rolls: s.rolls,
      winner: s.winner,
      events: s.events.slice(-30),
      settings: s.settings,
      seq: m.seq,
      mySeat,
      moves: mySeat >= 0 && s.turn === mySeat ? s.moves : [],
      players: m.players,
      names: m.names,
      bots: m.bots.map((b) => !!b),
      connected: m.players.map(
        (id) => room.players.find((p) => p.userId === id)?.connected ?? false,
      ),
      scores: m.players.map((id) => room.scores[id] ?? 0),
      games: room.games,
      deadline: m.deadline,
      serverNow: this.now(),
      turnSeconds: room.settings.turnSeconds,
    };
  }
}
