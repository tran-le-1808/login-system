import { Injectable } from '@nestjs/common';
import {
  GT_MAX_PLAYERS,
  GtPlayer,
  GtRoom,
  PublicGtRoom,
} from './giuthanh.types';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;

/**
 * Phòng đấu tay đôi Giữ Thành (lưu trong bộ nhớ).
 * Server chỉ quản lý phòng & chuyển tiếp: chủ phòng chạy mô phỏng trận, khách gửi lệnh.
 */
@Injectable()
export class GiuthanhRoomService {
  private rooms = new Map<string, GtRoom>();
  /** userId -> mã phòng hiện tại (mỗi người chỉ ở 1 phòng) */
  private userRoom = new Map<string, string>();

  private generateCode(): string {
    let code = '';
    do {
      code = Array.from(
        { length: CODE_LENGTH },
        () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)],
      ).join('');
    } while (this.rooms.has(code));
    return code;
  }

  normalizeCode(code: unknown): string {
    return typeof code === 'string' ? code.trim().toUpperCase() : '';
  }

  get(code: string) {
    return this.rooms.get(code);
  }

  getRoomOfUser(userId: string) {
    const code = this.userRoom.get(userId);
    return code ? this.rooms.get(code) : undefined;
  }

  findPlayer(room: GtRoom, userId: string) {
    return room.players.find((p) => p.userId === userId);
  }

  host(room: GtRoom) {
    return this.findPlayer(room, room.hostId);
  }

  guest(room: GtRoom) {
    return room.players.find((p) => p.userId !== room.hostId);
  }

  create(host: Omit<GtPlayer, 'connected' | 'ready'>, quick = false): GtRoom {
    const room: GtRoom = {
      code: this.generateCode(),
      hostId: host.userId,
      status: 'lobby',
      players: [{ ...host, connected: true, ready: true }],
      createdAt: Date.now(),
      quick,
      snapshot: null,
      winnerId: null,
    };
    this.rooms.set(room.code, room);
    this.userRoom.set(host.userId, room.code);
    return room;
  }

  addPlayer(room: GtRoom, p: Omit<GtPlayer, 'connected' | 'ready'>): boolean {
    if (room.players.length >= GT_MAX_PLAYERS) return false;
    room.players.push({ ...p, connected: true, ready: room.quick });
    this.userRoom.set(p.userId, room.code);
    return true;
  }

  /** Bỏ người khỏi phòng; trả về true nếu phòng bị giải tán */
  removeUser(room: GtRoom, userId: string): boolean {
    room.players = room.players.filter((p) => p.userId !== userId);
    this.userRoom.delete(userId);
    if (room.players.length === 0 || room.quick) {
      for (const p of room.players) this.userRoom.delete(p.userId);
      this.rooms.delete(room.code);
      return true;
    }
    if (room.hostId === userId) {
      room.hostId = room.players[0].userId;
      room.players[0].ready = true;
    }
    this.resetToLobby(room);
    return false;
  }

  setReady(room: GtRoom, userId: string, ready: boolean) {
    const p = this.findPlayer(room, userId);
    if (!p || room.status !== 'lobby') return false;
    p.ready = userId === room.hostId ? true : ready;
    return true;
  }

  /** Lý do chưa bắt đầu được (null = được) */
  startBlocker(room: GtRoom): string | null {
    if (room.players.length < GT_MAX_PLAYERS) return 'Cần đủ 2 người';
    if (room.players.some((p) => !p.connected))
      return 'Có người đang mất kết nối';
    const g = this.guest(room);
    if (g && !g.ready) return 'Đối thủ chưa sẵn sàng';
    return null;
  }

  start(room: GtRoom) {
    room.status = 'playing';
    room.snapshot = null;
    room.winnerId = null;
  }

  finish(room: GtRoom, winnerId: string | null) {
    room.status = 'finished';
    room.winnerId = winnerId;
  }

  resetToLobby(room: GtRoom) {
    room.status = 'lobby';
    room.snapshot = null;
    room.winnerId = null;
    for (const p of room.players) p.ready = p.userId === room.hostId;
  }

  toPublic(room: GtRoom): PublicGtRoom {
    return {
      code: room.code,
      hostId: room.hostId,
      status: room.status,
      quick: room.quick,
      winnerId: room.winnerId,
      players: room.players.map((p) => ({
        userId: p.userId,
        name: p.name,
        avatar: p.avatar,
        connected: p.connected,
        ready: p.ready,
      })),
    };
  }
}
