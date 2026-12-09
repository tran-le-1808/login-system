import { randomInt } from 'crypto';
import type {
  BaseState,
  EngineCtx,
  EngineResult,
  PartyEngine,
  PartyRoom,
  PublicRoom,
  RoomChatMessage,
  RoomPlayer,
} from './party.types';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_CHAT = 150;

type NewPlayer = Pick<RoomPlayer, 'userId' | 'name' | 'avatar' | 'socketId'>;

/**
 * Phòng chơi nhóm trong bộ nhớ (dùng chung cho mọi game party).
 * Luật chơi nằm hết trong `engine`; lớp này chỉ lo người chơi, chủ phòng, cài đặt, chat, vòng đời ván.
 */
export class PartyRoomService<S extends BaseState, St extends object> {
  private rooms = new Map<string, PartyRoom<S, St>>();
  private userRoom = new Map<string, string>();
  now: () => number = () => Date.now();
  rng: () => number = Math.random;

  constructor(readonly engine: PartyEngine<S, St>) {}

  normalizeCode(code: unknown): string {
    return typeof code === 'string'
      ? code.trim().toUpperCase().slice(0, 6)
      : '';
  }
  get(code: string) {
    return this.rooms.get(code);
  }
  all() {
    return [...this.rooms.values()];
  }
  getRoomOfUser(userId: string) {
    const code = this.userRoom.get(userId);
    return code ? this.rooms.get(code) : undefined;
  }
  findPlayer(room: PartyRoom<S, St>, userId: string) {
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
    patch: Record<string, unknown> | undefined,
    base: St & { isPrivate: boolean; quick: boolean },
  ): St & { isPrivate: boolean; quick: boolean } {
    const p = patch ?? {};
    return {
      ...this.engine.sanitize(p, base),
      isPrivate:
        typeof p.isPrivate === 'boolean' ? p.isPrivate : base.isPrivate,
      quick: typeof p.quick === 'boolean' ? p.quick : base.quick,
    };
  }

  ctx(room: PartyRoom<S, St>): EngineCtx {
    return {
      now: this.now(),
      rng: this.rng,
      connected: new Set(
        room.players.filter((p) => p.connected).map((p) => p.userId),
      ),
    };
  }

  create(
    user: NewPlayer,
    settings?: Record<string, unknown>,
  ): PartyRoom<S, St> {
    const room: PartyRoom<S, St> = {
      code: this.newCode(),
      hostId: user.userId,
      status: 'lobby',
      settings: this.sanitizeSettings(settings, {
        ...this.engine.defaults,
        isPrivate: false,
        quick: false,
      }),
      players: [],
      chat: [],
      match: null,
      voice: {},
      games: 0,
      createdAt: this.now(),
    };
    this.rooms.set(room.code, room);
    this.addPlayer(room, user);
    return room;
  }

  addPlayer(room: PartyRoom<S, St>, user: NewPlayer): RoomPlayer | null {
    if (room.players.length >= this.engine.maxPlayers) return null;
    const used = new Set(room.players.map((p) => p.seat));
    let seat = 0;
    while (used.has(seat)) seat++;
    const p: RoomPlayer = {
      ...user,
      seat,
      ready: false,
      connected: true,
      joinedAt: this.now(),
    };
    room.players.push(p);
    room.players.sort((a, b) => a.seat - b.seat);
    this.userRoom.set(user.userId, room.code);
    if (room.match && room.status === 'playing')
      this.engine.join(
        room.match,
        { userId: user.userId, name: user.name },
        this.ctx(room),
      );
    return p;
  }

  /** Xoá người khỏi phòng; trả về true nếu phòng trống và bị xoá */
  removeUser(room: PartyRoom<S, St>, userId: string): boolean {
    room.players = room.players.filter((p) => p.userId !== userId);
    if (this.userRoom.get(userId) === room.code) this.userRoom.delete(userId);
    delete room.voice[userId];
    if (!room.players.length) {
      this.rooms.delete(room.code);
      return true;
    }
    if (room.hostId === userId) this.transferHost(room);
    if (room.match && room.status === 'playing') {
      this.engine.leave(room.match, userId, this.ctx(room));
      this.syncStatus(room);
    }
    return false;
  }

  transferHost(room: PartyRoom<S, St>) {
    const next =
      room.players.find((p) => p.userId !== room.hostId && p.connected) ??
      room.players.find((p) => p.userId !== room.hostId);
    if (next) room.hostId = next.userId;
    return next;
  }

  updateSettings(room: PartyRoom<S, St>, patch: Record<string, unknown>) {
    room.settings = this.sanitizeSettings(
      { ...patch, quick: room.settings.quick },
      room.settings,
    );
    room.players.forEach((p) => (p.ready = false));
  }

  toPublic(room: PartyRoom<S, St>): PublicRoom {
    return {
      code: room.code,
      hostId: room.hostId,
      status: room.status,
      settings: { ...room.settings } as Record<string, unknown>,
      players: room.players.map(({ socketId: _s, ...p }) => {
        void _s;
        return p;
      }),
      maxPlayers: this.engine.maxPlayers,
      minPlayers: this.engine.minPlayers,
      createdAt: room.createdAt,
    };
  }

  listPublic(): PublicRoom[] {
    return this.all()
      .filter((r) => !r.settings.isPrivate && !r.settings.quick)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50)
      .map((r) => this.toPublic(r));
  }

  addChat(
    room: PartyRoom<S, St>,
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

  // ------------------------------------------------------------------ ván chơi
  startGame(room: PartyRoom<S, St>): boolean {
    if (room.players.length < this.engine.minPlayers) return false;
    room.games += 1;
    room.status = 'playing';
    const players = room.players
      .slice()
      .sort((a, b) => a.seat - b.seat)
      .map((p) => ({ userId: p.userId, name: p.name }));
    room.match = this.engine.start(players, room.settings, this.ctx(room));
    this.syncStatus(room);
    return true;
  }

  /** Ván kết thúc thì phòng chuyển sang 'finished' */
  private syncStatus(room: PartyRoom<S, St>) {
    if (room.match?.over && room.status === 'playing') room.status = 'finished';
  }

  act(
    room: PartyRoom<S, St>,
    userId: string,
    type: unknown,
    payload: unknown,
  ): EngineResult {
    if (room.status !== 'playing' || !room.match)
      return { error: 'Ván chưa bắt đầu' };
    if (typeof type !== 'string' || !type || type.length > 24)
      return { error: 'Hành động không hợp lệ' };
    const r = this.engine.act(
      room.match,
      userId,
      type,
      payload,
      this.ctx(room),
    );
    this.syncStatus(room);
    return r;
  }

  /** Hết giờ / có người vào ra: để engine tự chuyển giai đoạn */
  tick(room: PartyRoom<S, St>) {
    if (room.status !== 'playing' || !room.match) return;
    this.engine.tick(room.match, this.ctx(room));
    this.syncStatus(room);
  }

  deadline(room: PartyRoom<S, St>) {
    return room.status === 'playing' && room.match
      ? this.engine.deadline(room.match)
      : null;
  }

  /** Lấy & xoá tin hệ thống engine vừa sinh ra */
  drainLog(room: PartyRoom<S, St>): string[] {
    const m = room.match;
    if (!m || !m.log.length) return [];
    return m.log.splice(0, m.log.length);
  }

  resetToLobby(room: PartyRoom<S, St>) {
    room.status = 'lobby';
    room.match = null;
    room.players.forEach((p) => (p.ready = false));
  }

  viewFor(room: PartyRoom<S, St>, userId: string): unknown {
    return room.match
      ? this.engine.view(room.match, userId, this.ctx(room))
      : null;
  }
}
