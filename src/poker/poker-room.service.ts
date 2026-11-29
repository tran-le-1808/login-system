import { Injectable } from '@nestjs/common';
import { randomInt } from 'crypto';
import {
  act,
  canDeal,
  nextButton,
  PK_ERROR_VI,
  startHand,
  viewOf,
  type ActResult as PKActResult,
  type PKAction,
} from './shared/game';
import { botAction, type PKBotLevel } from './shared/bot';
import {
  BLIND_LEVELS,
  BUYIN_OPTIONS,
  NEXT_HAND_MS,
  PK_MAX_ROOM,
  PKRoomSettings,
  PKSnapshot,
  PublicRoom,
  Room,
  RoomChatMessage,
  RoomPlayer,
  TURN_OPTIONS,
} from './poker.types';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_CHAT = 100;
const BOT_NAMES = [
  'Máy Rồng',
  'Máy Hổ',
  'Máy Báo',
  'Máy Ưng',
  'Máy Sói',
  'Máy Gấu',
];

export const DEFAULT_SETTINGS: PKRoomSettings = {
  isPrivate: false,
  quick: false,
  turnSeconds: 20,
  blinds: 1,
  buyIn: 1000,
};

type NewPlayer = Pick<RoomPlayer, 'userId' | 'name' | 'avatar' | 'socketId'>;
export type ActResult = { ok: true } | { ok: false; error: string };

/** Việc server tự làm tiếp theo (máy đi / người hết giờ / chia ván mới) */
export interface Plan {
  wait: number;
  run: () => boolean;
  /** Ghế được mua thêm chip khi chia ván mới (để báo) */
  rebuys?: number[];
}

/**
 * PHÒNG POKER (bộ nhớ trong) — server có thẩm quyền: chia bài, lượt, luật cược, pot phụ, đồng hồ, lãi / lỗ.
 * Các ván nối tiếp nhau trong cùng phòng (xoay nút chia); ai hết chip thì tự mua thêm.
 * Máy (bot) là người chơi trong phòng (userId "bot:..."), server tự đánh cho máy.
 */
@Injectable()
export class PokerRoomService {
  private rooms = new Map<string, Room>();
  private userRoom = new Map<string, string>();
  now: () => number = () => Date.now();
  rng: () => number = Math.random;
  /** Hệ số nghỉ giữa hai ván (test có thể rút ngắn) */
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
    patch: Partial<PKRoomSettings> | undefined,
    base: PKRoomSettings,
  ): PKRoomSettings {
    const p = patch ?? {};
    return {
      isPrivate:
        typeof p.isPrivate === 'boolean' ? p.isPrivate : base.isPrivate,
      turnSeconds: TURN_OPTIONS.includes(Number(p.turnSeconds))
        ? Number(p.turnSeconds)
        : base.turnSeconds,
      quick: typeof p.quick === 'boolean' ? p.quick : base.quick,
      blinds:
        Number.isInteger(Number(p.blinds)) && BLIND_LEVELS[Number(p.blinds)]
          ? Number(p.blinds)
          : base.blinds,
      buyIn: BUYIN_OPTIONS.includes(Number(p.buyIn))
        ? Number(p.buyIn)
        : base.buyIn,
    };
  }

  create(user: NewPlayer, settings?: Partial<PKRoomSettings>): Room {
    const room: Room = {
      code: this.newCode(),
      hostId: user.userId,
      status: 'lobby',
      settings: this.sanitizeSettings(settings, DEFAULT_SETTINGS),
      players: [],
      chat: [],
      match: null,
      games: 0,
      createdAt: this.now(),
    };
    this.rooms.set(room.code, room);
    this.addPlayer(room, user);
    return room;
  }

  private freeSeat(room: Room): number {
    const used = new Set(room.players.map((p) => p.seat));
    for (let s = 0; s < PK_MAX_ROOM; s++) if (!used.has(s)) return s;
    return -1;
  }

  addPlayer(room: Room, user: NewPlayer): RoomPlayer | null {
    if (room.players.length >= PK_MAX_ROOM) return null;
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

  addBot(room: Room, level: PKBotLevel): RoomPlayer | null {
    if (room.players.length >= PK_MAX_ROOM) return null;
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

  updateSettings(room: Room, patch: Partial<PKRoomSettings>) {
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

  // ------------------------------------------------------------------ bàn poker

  private blinds(room: Room) {
    return BLIND_LEVELS[room.settings.blinds] ?? BLIND_LEVELS[1];
  }

  startGame(room: Room) {
    const ps = room.players.slice().sort((a, b) => a.seat - b.seat);
    const buyIn = room.settings.buyIn;
    const stacks = ps.map(() => buyIn);
    room.games += 1;
    room.status = 'playing';
    room.match = {
      state: startHand(
        stacks,
        Math.floor(this.rng() * ps.length),
        this.blinds(room),
        1,
        this.rng,
      ),
      players: ps.map((p) => p.userId),
      names: ps.map((p) => p.name),
      bots: ps.map((p) => p.botLevel ?? null),
      buyIns: stacks.slice(),
      deadline: this.now() + room.settings.turnSeconds * 1000,
      nextHandAt: null,
      seq: 0,
    };
  }

  seatOf(room: Room, userId: string) {
    return room.match ? room.match.players.indexOf(userId) : -1;
  }

  private after(room: Room) {
    const m = room.match!;
    m.seq += 1;
    if (m.state.done) {
      m.nextHandAt = this.now() + NEXT_HAND_MS * this.timeScale;
      room.status = 'finished';
    } else {
      m.nextHandAt = null;
      room.status = 'playing';
      m.deadline = this.now() + room.settings.turnSeconds * 1000;
    }
  }

  private apply(room: Room, r: PKActResult): ActResult {
    if (!r.ok) return { ok: false, error: PK_ERROR_VI[r.error] };
    room.match!.state = r.state;
    this.after(room);
    return { ok: true };
  }

  act(
    room: Room,
    userId: string,
    body: { action?: unknown; seq?: unknown },
  ): ActResult {
    const m = room.match;
    if (!m) return { ok: false, error: 'Ván chưa bắt đầu' };
    const seat = this.seatOf(room, userId);
    if (seat < 0) return { ok: false, error: 'Bạn không ở trong bàn' };
    if (typeof body.seq === 'number' && body.seq !== m.seq)
      return { ok: false, error: 'Bàn đã thay đổi, hãy thử lại' };
    const a = (body.action ?? {}) as { kind?: unknown; to?: unknown };
    const kind = a.kind;
    if (
      kind !== 'fold' &&
      kind !== 'check' &&
      kind !== 'call' &&
      kind !== 'raise'
    )
      return { ok: false, error: 'Thao tác không hợp lệ' };
    const action: PKAction =
      kind === 'raise' ? { kind, to: Number(a.to) } : { kind };
    return this.apply(room, act(m.state, seat, action));
  }

  /** Chia ván mới: xoay nút, ai hết chip thì mua thêm */
  private newHand(room: Room): number[] {
    const m = room.match!;
    const stacks = m.state.stacks.slice();
    const rebuys: number[] = [];
    stacks.forEach((x, i) => {
      if (x === 0) {
        stacks[i] = room.settings.buyIn;
        m.buyIns[i] += room.settings.buyIn;
        rebuys.push(i);
      }
    });
    if (!canDeal(stacks)) return rebuys;
    m.state = startHand(
      stacks,
      nextButton(stacks, m.state.dealer),
      this.blinds(room),
      m.state.handNo + 1,
      this.rng,
    );
    this.after(room);
    return rebuys;
  }

  /** Việc kế tiếp: chia ván mới, máy hành động, hoặc người hết giờ (Xem nếu được, không thì Bỏ bài) */
  plan(room: Room, botDelay: [number, number]): Plan | null {
    const m = room.match;
    if (!m || room.status === 'lobby') return null;
    const now = this.now();
    if (m.state.done) {
      const plan: Plan = {
        wait: Math.max(0, (m.nextHandAt ?? now) - now),
        run: () => {
          plan.rebuys = this.newHand(room);
          return true;
        },
      };
      return plan;
    }
    const seat = m.state.toAct;
    if (seat < 0) return null;
    const level = m.bots[seat];
    if (level)
      return {
        wait: botDelay[0] + this.rng() * Math.max(0, botDelay[1] - botDelay[0]),
        run: () => {
          const r = act(
            m.state,
            seat,
            botAction(m.state, seat, level, this.rng),
          );
          return (
            r.ok
              ? this.apply(room, r)
              : this.apply(room, act(m.state, seat, { kind: 'fold' }))
          ).ok;
        },
      };
    return {
      wait: Math.max(0, m.deadline - now) + 50,
      run: () => {
        const check = act(m.state, seat, { kind: 'check' });
        return this.apply(
          room,
          check.ok ? check : act(m.state, seat, { kind: 'fold' }),
        ).ok;
      },
    };
  }

  /** Người rời giữa chừng: máy chơi thay */
  replaceWithBot(room: Room, userId: string) {
    const m = room.match;
    if (!m || room.status === 'lobby') return;
    const seat = this.seatOf(room, userId);
    if (seat < 0) return;
    m.bots[seat] = 'normal';
    m.names[seat] = `${m.names[seat]} (máy chơi thay)`;
    m.players[seat] = `bot:left:${userId}`;
  }

  resetToLobby(room: Room) {
    room.status = 'lobby';
    room.match = null;
    room.players.forEach((p) => (p.ready = !!p.botLevel));
  }

  snapshotFor(room: Room, userId: string): PKSnapshot | null {
    const m = room.match;
    if (!m) return null;
    const s = m.state;
    const conn = m.players.map(
      (id) => room.players.find((p) => p.userId === id)?.connected ?? false,
    );
    return {
      ...viewOf(s, m.players.indexOf(userId)),
      seq: m.seq,
      players: m.players,
      names: m.names,
      bots: m.bots.map((b) => !!b),
      connected: conn,
      scores: s.stacks.map(
        (x, i) => x + (s.done ? 0 : s.contrib[i]) - m.buyIns[i],
      ),
      deadline: m.deadline,
      nextHandAt: m.nextHandAt,
      serverNow: this.now(),
      turnSeconds: room.settings.turnSeconds,
    };
  }
}
