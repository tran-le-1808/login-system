import type { PKState, PKView } from './shared/game';
import type { PKBotLevel } from './shared/bot';

export const PK_MAX_ROOM = 6;
export const TURN_OPTIONS = [15, 20, 30];
export const BLIND_LEVELS = [
  { sb: 5, bb: 10 },
  { sb: 10, bb: 20 },
  { sb: 25, bb: 50 },
];
export const BUYIN_OPTIONS = [500, 1000, 2000];
/** Nghỉ giữa hai ván (xem kết quả) */
export const NEXT_HAND_MS = 5000;

export type RoomStatus = 'lobby' | 'playing' | 'finished';

export interface PKRoomSettings {
  isPrivate: boolean;
  quick: boolean;
  turnSeconds: number;
  /** Chỉ số trong BLIND_LEVELS */
  blinds: number;
  buyIn: number;
}

export interface RoomPlayer {
  userId: string;
  name: string;
  avatar?: string;
  seat: number;
  ready: boolean;
  connected: boolean;
  socketId: string | null;
  joinedAt: number;
  /** Máy (null = người) */
  botLevel?: PKBotLevel | null;
}

export interface RoomChatMessage {
  id: string;
  userId: string;
  name: string;
  avatar?: string;
  seat: number;
  text: string;
  createdAt: number;
}

export interface PKMatch {
  state: PKState;
  /** userId theo ghế trong bàn */
  players: string[];
  names: string[];
  bots: (PKBotLevel | null)[];
  /** Tổng chip đã mua vào theo ghế (để tính lãi / lỗ) */
  buyIns: number[];
  deadline: number;
  /** Giờ chia ván kế (khi ván hiện tại đã xong) */
  nextHandAt: number | null;
  seq: number;
}

export interface Room {
  code: string;
  hostId: string;
  status: RoomStatus;
  settings: PKRoomSettings;
  players: RoomPlayer[];
  chat: RoomChatMessage[];
  match: PKMatch | null;
  games: number;
  createdAt: number;
}

export interface PublicRoom {
  code: string;
  hostId: string;
  status: RoomStatus;
  settings: PKRoomSettings;
  players: Omit<RoomPlayer, 'socketId'>[];
  createdAt: number;
}

/** Trạng thái bàn gửi riêng cho từng người (chỉ thấy bài tẩy của mình) */
export interface PKSnapshot extends PKView {
  seq: number;
  players: string[];
  names: string[];
  bots: boolean[];
  connected: boolean[];
  scores: number[];
  deadline: number;
  nextHandAt: number | null;
  serverNow: number;
  turnSeconds: number;
}

export interface AckResponse<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}
