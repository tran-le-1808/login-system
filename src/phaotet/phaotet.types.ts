import type { PTState, PTView } from './shared/game';
import type { PTBotLevel } from './shared/bot';

export const PT_MAX_PLAYERS = 5;
export const TURN_OPTIONS = [20, 30, 45];
/** Thời gian cho các bước hỏi (đưa lá lì xì / nhặt lá / giấu pháo) */
export const ASK_SECONDS = 15;

export type RoomStatus = 'lobby' | 'playing' | 'finished';

export interface PTRoomSettings {
  isPrivate: boolean;
  /** Thời gian mỗi lượt (giây); hết giờ tự bốc bài */
  turnSeconds: number;
  quick: boolean;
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
  botLevel?: PTBotLevel | null;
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

export interface PTMatch {
  state: PTState;
  /** userId theo vị trí trong ván (0..n-1) */
  players: string[];
  names: string[];
  bots: (PTBotLevel | null)[];
  /** Hạn của người đang phải hành động */
  deadline: number;
  /** Hạn hết thời gian can (null khi không có) */
  reactDeadline: number | null;
  /** reactId đã tính hạn / đã cho máy cân nhắc Can */
  reactSeen: number;
  /** Máy định Can trong thời gian can hiện tại (null = không ai) */
  botCanner: number | null;
  botCanAt: number;
  seq: number;
}

export interface Room {
  code: string;
  hostId: string;
  status: RoomStatus;
  settings: PTRoomSettings;
  players: RoomPlayer[];
  chat: RoomChatMessage[];
  match: PTMatch | null;
  /** Số ván thắng theo userId */
  scores: Record<string, number>;
  /** userId người thắng ván trước (đi trước ván sau) */
  lastWinner: string | null;
  games: number;
  createdAt: number;
}

export interface PublicRoom {
  code: string;
  hostId: string;
  status: RoomStatus;
  settings: PTRoomSettings;
  players: Omit<RoomPlayer, 'socketId'>[];
  createdAt: number;
}

/** Trạng thái ván gửi riêng cho từng người (chỉ thấy bài / thông tin riêng của mình) */
export interface PTSnapshot extends PTView {
  seq: number;
  players: string[];
  names: string[];
  bots: boolean[];
  connected: boolean[];
  deadline: number;
  reactDeadline: number | null;
  reactMs: number;
  serverNow: number;
  turnSeconds: number;
  askSeconds: number;
  scores: number[];
  games: number;
}

export interface AckResponse<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}
