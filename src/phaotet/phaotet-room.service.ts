import { Injectable } from '@nestjs/common';
import { randomInt } from 'crypto';
import {
  actor,
  deal,
  draw,
  give,
  hide,
  pickDiscard,
  playCan,
  playCards,
  PT_ERROR_VI,
  REACT_MS,
  resolve,
  viewOf,
  type ActResult as PTActResult,
  type Kind,
} from './shared/game';
import {
  botStep,
  botWantsCan,
  timeoutStep,
  type PTBotLevel,
} from './shared/bot';
import {
  ASK_SECONDS,
  PT_MAX_PLAYERS,
  PTRoomSettings,
  PTSnapshot,
  PublicRoom,
  Room,
  RoomChatMessage,
  RoomPlayer,
  TURN_OPTIONS,
} from './phaotet.types';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_CHAT = 100;
const BOT_NAMES = ['Máy Tý', 'Máy Sửu', 'Máy Dần', 'Máy Mão', 'Máy Thìn'];

export const DEFAULT_SETTINGS: PTRoomSettings = {
  isPrivate: false,
  turnSeconds: 30,
  quick: false,
};

type NewPlayer = Pick<RoomPlayer, 'userId' | 'name' | 'avatar' | 'socketId'>;
export type ActResult = { ok: true } | { ok: false; error: string };

export type ActBody = {
  kind: 'play' | 'can' | 'draw' | 'give' | 'pick' | 'hide';
  cards?: unknown;
  target?: unknown;
  named?: unknown;
  card?: unknown;
  depth?: unknown;
  seq?: unknown;
  reactId?: unknown;
};

/** Việc server tự làm tiếp theo (máy đi / hết giờ / hết thời gian can) */
export interface Plan {
  wait: number;
  run: () => boolean;
}

/**
 * PHÒNG PHÁO TẾT (bộ nhớ trong) — server có thẩm quyền: chia bài, lượt, thời gian can, đồng hồ, điểm.
 * Máy (bot) là người chơi trong phòng (userId "bot:..."), server tự đánh / Can cho máy.
 */
@Injectable()
export class PhaoTetRoomService {
  private rooms = new Map<string, Room>();
  private userRoom = new Map<string, string>();
  now: () => number = () => Date.now();
  rng: () => number = Math.random;
  /** Thời gian can (ms) — test có thể rút ngắn */
  reactMs = REACT_MS;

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
    patch: Partial<PTRoomSettings> | undefined,
    base: PTRoomSettings,
  ): PTRoomSettings {
    const p = patch ?? {};
    return {
      isPrivate:
        typeof p.isPrivate === 'boolean' ? p.isPrivate : base.isPrivate,
      turnSeconds: TURN_OPTIONS.includes(Number(p.turnSeconds))
        ? Number(p.turnSeconds)
        : base.turnSeconds,
      quick: typeof p.quick === 'boolean' ? p.quick : base.quick,
    };
  }

  create(user: NewPlayer, settings?: Partial<PTRoomSettings>): Room {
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
    for (let s = 0; s < PT_MAX_PLAYERS; s++) if (!used.has(s)) return s;
    return -1;
  }

  addPlayer(room: Room, user: NewPlayer): RoomPlayer | null {
    if (room.players.length >= PT_MAX_PLAYERS) return null;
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

  addBot(room: Room, level: PTBotLevel): RoomPlayer | null {
    if (room.players.length >= PT_MAX_PLAYERS) return null;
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

  updateSettings(room: Room, patch: Partial<PTRoomSettings>) {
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

  // ------------------------------------------------------------------ ván bài

  startGame(room: Room) {
    const ps = room.players.slice().sort((a, b) => a.seat - b.seat);
    const players = ps.map((p) => p.userId);
    const starterIdx =
      room.lastWinner !== null ? players.indexOf(room.lastWinner) : -1;
    const state = deal(
      ps.length,
      starterIdx >= 0 ? starterIdx : Math.floor(this.rng() * ps.length),
      this.rng,
    );
    room.games += 1;
    room.status = 'playing';
    for (const id of players) room.scores[id] ??= 0;
    room.match = {
      state,
      players,
      names: ps.map((p) => p.name),
      bots: ps.map((p) => p.botLevel ?? null),
      deadline: this.now() + room.settings.turnSeconds * 1000,
      reactDeadline: null,
      reactSeen: state.reactId,
      botCanner: null,
      botCanAt: 0,
      seq: 0,
    };
  }

  seatOf(room: Room, userId: string) {
    return room.match ? room.match.players.indexOf(userId) : -1;
  }

  /** Sau mỗi thay đổi: tăng seq, tính hạn mới, kết thúc ván nếu xong */
  private after(room: Room) {
    const m = room.match!;
    const s = m.state;
    m.seq += 1;
    if (s.phase === 'over') {
      m.reactDeadline = null;
      this.finish(room);
      return;
    }
    if (s.phase === 'react') {
      if (s.reactId !== m.reactSeen) {
        m.reactSeen = s.reactId;
        m.reactDeadline = this.now() + this.reactMs;
        m.botCanner = null;
        m.botCanAt = 0;
        // mỗi lần mở / kéo dài thời gian can: mỗi máy cân nhắc Can một lần
        const order = m.bots
          .map((b, i) => (b ? i : -1))
          .filter((i) => i >= 0)
          .sort(() => this.rng() - 0.5);
        for (const seat of order)
          if (botWantsCan(s, seat, m.bots[seat]!, this.rng)) {
            m.botCanner = seat;
            break;
          }
      }
      return;
    }
    m.reactDeadline = null;
    m.deadline =
      this.now() +
      (s.phase === 'ask' ? ASK_SECONDS : room.settings.turnSeconds) * 1000;
  }

  private finish(room: Room) {
    const m = room.match!;
    const w = m.state.winner;
    const winnerId = w !== null ? (m.players[w] ?? null) : null;
    if (winnerId) room.scores[winnerId] = (room.scores[winnerId] ?? 0) + 1;
    room.lastWinner =
      winnerId && !winnerId.startsWith('bot:left:') ? winnerId : null;
    room.status = 'finished';
  }

  private apply(room: Room, r: PTActResult): ActResult {
    if (!r.ok) return { ok: false, error: PT_ERROR_VI[r.error] };
    room.match!.state = r.state;
    this.after(room);
    return { ok: true };
  }

  act(room: Room, userId: string, body: ActBody): ActResult {
    const m = room.match;
    if (room.status !== 'playing' || !m)
      return { ok: false, error: 'Ván chưa bắt đầu' };
    const seat = this.seatOf(room, userId);
    if (seat < 0) return { ok: false, error: 'Bạn không ở trong ván' };
    const s = m.state;
    if (body.kind === 'can') {
      // Can chỉ áp dụng cho đúng lần mở thời gian can mà người chơi đang thấy
      if (typeof body.reactId === 'number' && body.reactId !== s.reactId)
        return { ok: false, error: 'Lá vừa bị can / đã đổi, hãy thử lại' };
      return this.apply(room, playCan(s, seat));
    }
    if (typeof body.seq === 'number' && body.seq !== m.seq)
      return { ok: false, error: 'Bàn đã thay đổi, hãy thử lại' };
    switch (body.kind) {
      case 'play': {
        const cards = Array.isArray(body.cards)
          ? body.cards.map(Number).slice(0, 5)
          : [];
        const target =
          body.target === undefined || body.target === null
            ? null
            : Number(body.target);
        const named =
          typeof body.named === 'string' ? (body.named as Kind) : null;
        return this.apply(room, playCards(s, seat, cards, { target, named }));
      }
      case 'draw':
        return this.apply(room, draw(s, seat));
      case 'give':
        return this.apply(room, give(s, seat, Number(body.card)));
      case 'pick':
        return this.apply(room, pickDiscard(s, seat, Number(body.card)));
      case 'hide':
        return this.apply(room, hide(s, seat, Number(body.depth)));
    }
    return { ok: false, error: 'Thao tác không hợp lệ' };
  }

  /**
   * Việc server tự làm tiếp: hết thời gian can (máy có thể Can trước), máy tới lượt / phải trả lời,
   * hoặc người hết giờ (tự bốc / tự đưa lá / tự giấu pháo).
   */
  plan(room: Room, botDelay: [number, number]): Plan | null {
    const m = room.match;
    if (room.status !== 'playing' || !m || m.state.phase === 'over')
      return null;
    const now = this.now();
    const delay = () =>
      botDelay[0] + this.rng() * Math.max(0, botDelay[1] - botDelay[0]);
    if (m.state.phase === 'react') {
      const end = m.reactDeadline ?? now + this.reactMs;
      if (m.botCanner !== null) {
        if (!m.botCanAt)
          m.botCanAt = Math.min(now + delay(), Math.max(now, end - 300));
        const seat = m.botCanner;
        return {
          wait: Math.max(0, m.botCanAt - now),
          run: () => {
            m.botCanner = null;
            return this.apply(room, playCan(m.state, seat)).ok;
          },
        };
      }
      return {
        wait: Math.max(0, end - now),
        run: () => this.apply(room, resolve(m.state, this.rng)).ok,
      };
    }
    const seat = actor(m.state);
    if (seat === null) return null;
    const level = m.bots[seat];
    if (level)
      return {
        wait: delay(),
        run: () => {
          const r = botStep(m.state, seat, level, this.rng);
          return !!r && this.apply(room, r).ok;
        },
      };
    return {
      wait: Math.max(0, m.deadline - now) + 50,
      run: () => {
        const r = timeoutStep(m.state, this.rng);
        return !!r && this.apply(room, r).ok;
      },
    };
  }

  /** Người rời giữa ván: máy chơi thay cho hết ván */
  replaceWithBot(room: Room, userId: string) {
    const m = room.match;
    if (!m || room.status !== 'playing') return;
    const seat = this.seatOf(room, userId);
    if (seat < 0) return;
    m.bots[seat] = 'normal';
    m.names[seat] = `${m.names[seat]} (máy đánh thay)`;
    m.players[seat] = `bot:left:${userId}`;
  }

  resetToLobby(room: Room) {
    room.status = 'lobby';
    room.match = null;
    room.players.forEach((p) => (p.ready = !!p.botLevel));
  }

  snapshotFor(room: Room, userId: string): PTSnapshot | null {
    const m = room.match;
    if (!m) return null;
    const mySeat = m.players.indexOf(userId);
    const conn = m.players.map(
      (id) => room.players.find((p) => p.userId === id)?.connected ?? false,
    );
    return {
      ...viewOf(m.state, mySeat),
      seq: m.seq,
      players: m.players,
      names: m.names,
      bots: m.bots.map((b) => !!b),
      connected: conn,
      deadline: m.deadline,
      reactDeadline: m.state.phase === 'react' ? m.reactDeadline : null,
      reactMs: this.reactMs,
      serverNow: this.now(),
      turnSeconds: room.settings.turnSeconds,
      askSeconds: ASK_SECONDS,
      scores: m.players.map((id) => room.scores[id] ?? 0),
      games: room.games,
    };
  }
}
