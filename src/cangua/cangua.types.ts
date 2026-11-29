import type { CGMove, CGState } from './shared/game';
import type { CGBotLevel } from './shared/bot';

export const CG_MAX_ROOM = 4;
export const TURN_OPTIONS = [10, 15, 20];

export type RoomStatus = 'lobby' | 'playing' | 'finished';

export interface CGRoomSettings {
  isPrivate: boolean;
  /** Thời gian mỗi lượt (giây); hết giờ tự lắc / tự đi */
  turnSeconds: number;
  quick: boolean;
  /** Lắc 1 cũng được ra quân */
  oneOrSix: boolean;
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
  botLevel?: CGBotLevel | null;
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

export interface CGMatch {
  state: CGState;
  /** userId theo ghế */
  players: string[];
  names: string[];
  bots: (CGBotLevel | null)[];
  /** Giờ màn hình vẽ xong hoạt cảnh gần nhất (xúc xắc / ngựa nhảy) */
  readyAt: number;
  /** Hạn hành động của người tới lượt */
  deadline: number;
  seq: number;
}

export interface Room {
  code: string;
  hostId: string;
  status: RoomStatus;
  settings: CGRoomSettings;
  players: RoomPlayer[];
  chat: RoomChatMessage[];
  match: CGMatch | null;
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
  settings: CGRoomSettings;
  players: Omit<RoomPlayer, 'socketId'>[];
  createdAt: number;
}

/** Trạng thái ván gửi cho từng người (nước đi được chỉ gửi cho người tới lượt) */
export interface CGSnapshot
  extends Pick<
    CGState,
    | 'n'
    | 'colors'
    | 'horses'
    | 'turn'
    | 'phase'
    | 'dice'
    | 'left'
    | 'rolls'
    | 'winner'
    | 'events'
    | 'settings'
  > {
  seq: number;
  mySeat: number;
  moves: CGMove[];
  players: string[];
  names: string[];
  bots: boolean[];
  connected: boolean[];
  scores: number[];
  games: number;
  deadline: number;
  serverNow: number;
  turnSeconds: number;
}

export interface AckResponse<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}
