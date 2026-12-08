/** GIỮ THÀNH NGÀN NĂM — đấu tay đôi trực tuyến (2 người / phòng) */
export const GT_MAX_PLAYERS = 2;

export type GtRoomStatus = 'lobby' | 'playing' | 'finished';

export interface GtPlayer {
  userId: string;
  name: string;
  avatar?: string;
  socketId: string | null;
  connected: boolean;
  /** khách đã sẵn sàng (chủ phòng luôn coi như sẵn sàng) */
  ready: boolean;
}

export interface GtRoom {
  code: string;
  /** chủ phòng = người chạy mô phỏng trận (thành bên trái) */
  hostId: string;
  status: GtRoomStatus;
  players: GtPlayer[];
  createdAt: number;
  /** phòng ghép nhanh (tự bắt đầu, tự giải tán khi có người rời) */
  quick: boolean;
  /** bản trạng thái trận mới nhất do chủ phòng gửi (để vào lại sau khi tải lại trang) */
  snapshot: unknown;
  winnerId: string | null;
}

export interface PublicGtPlayer {
  userId: string;
  name: string;
  avatar?: string;
  connected: boolean;
  ready: boolean;
}

export interface PublicGtRoom {
  code: string;
  hostId: string;
  status: GtRoomStatus;
  players: PublicGtPlayer[];
  quick: boolean;
  winnerId: string | null;
}

export interface AckResponse<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}
