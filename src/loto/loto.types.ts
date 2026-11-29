import type { LTBotLevel, LTSpeed, LTState, LTView } from './shared/game';

export const LT_MAX_ROOM = 8;
export const BET_OPTIONS = [5, 10, 20];

export type RoomStatus = 'lobby' | 'playing' | 'finished';

export interface LTRoomSettings {
  isPrivate: boolean;
  quick: boolean;
  speed: LTSpeed;
  /** Số tờ mỗi người */
  tickets: number;
  /** Xu cược mỗi tờ */
  bet: number;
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
  botLevel?: LTBotLevel | null;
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

export interface LTMatch {
  state: LTState;
  /** userId theo vị trí trong ván (0..n-1) */
  players: string[];
  names: string[];
  bots: (LTBotLevel | null)[];
  /** Giờ rao số tiếp theo */
  nextCallAt: number;
  /** Giờ chốt sổ (sau lần kinh đúng đầu tiên) */
  closeAt: number | null;
  /** Máy đã đủ hàng: giờ máy sẽ kinh */
  botKinhAt: Record<number, number>;
  seq: number;
}

export interface Room {
  code: string;
  hostId: string;
  status: RoomStatus;
  settings: LTRoomSettings;
  players: RoomPlayer[];
  chat: RoomChatMessage[];
  match: LTMatch | null;
  /** Xu cộng dồn theo userId */
  scores: Record<string, number>;
  games: number;
  createdAt: number;
}

export interface PublicRoom {
  code: string;
  hostId: string;
  status: RoomStatus;
  settings: LTRoomSettings;
  players: Omit<RoomPlayer, 'socketId'>[];
  createdAt: number;
}

/** Trạng thái ván gửi riêng cho từng người (chỉ thấy tờ dò của mình) */
export interface LTSnapshot extends LTView {
  seq: number;
  players: string[];
  names: string[];
  bots: boolean[];
  connected: boolean[];
  scores: number[];
  games: number;
  nextCallAt: number | null;
  callMs: number;
  closeAt: number | null;
  serverNow: number;
}

export interface AckResponse<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}
