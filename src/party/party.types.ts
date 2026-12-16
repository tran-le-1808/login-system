/**
 * KHUNG GAME NHÓM (party) dùng chung: phòng, chat, ghép nhanh, mất kết nối, hẹn giờ.
 * Mỗi game chỉ cần viết một "engine" luật chơi thuần (không biết gì về socket).
 */

export type RoomStatus = 'lobby' | 'playing' | 'finished';

export interface PartyPlayer {
  userId: string;
  name: string;
}

/** Ngữ cảnh mỗi lần engine chạy: giờ server, số ngẫu nhiên, ai đang kết nối */
export interface EngineCtx {
  now: number;
  rng: () => number;
  connected: Set<string>;
}

/** Trạng thái tối thiểu engine nào cũng có */
export interface BaseState {
  /** Tin hệ thống chờ gửi vào khung chat (gateway lấy ra rồi xoá) */
  log: string[];
  over: boolean;
  /** Tên người chơi (kể cả người đã rời) để hiện bảng kết quả */
  names: Record<string, string>;
}

/** Hiệu ứng tức thời gửi riêng (vd. từ sai chỉ người gõ thấy) */
export interface EngineResult {
  error?: string;
  /** dữ liệu trả lại cho người gửi (ack) */
  data?: unknown;
  /** true = không cần gửi lại toàn bộ trạng thái (vd. chỉ đang gõ) */
  quiet?: boolean;
}

export interface PartyEngine<S extends BaseState, St extends object> {
  minPlayers: number;
  maxPlayers: number;
  defaults: St;
  /** Lọc cài đặt người dùng gửi lên (chỉ nhận giá trị hợp lệ) */
  sanitize(patch: Record<string, unknown>, base: St): St;
  start(players: PartyPlayer[], st: St, c: EngineCtx): S;
  /** Hành động của người chơi; trả về lỗi (nếu có) */
  act(
    s: S,
    userId: string,
    type: string,
    payload: unknown,
    c: EngineCtx,
  ): EngineResult;
  /**
   * Gọi khi tới hạn `deadline` HOẶC khi có người vào / rời / mất kết nối.
   * Engine tự kiểm tra giờ & điều kiện (vd. mọi người đã trả lời) để chuyển giai đoạn.
   */
  tick(s: S, c: EngineCtx): void;
  /** Thời điểm cần gọi tick tiếp theo (null = không hẹn) */
  deadline(s: S): number | null;
  /** Người vào giữa ván (thường chỉ được xem) */
  join(s: S, p: PartyPlayer, c: EngineCtx): void;
  /** Người rời hẳn khỏi phòng */
  leave(s: S, userId: string, c: EngineCtx): void;
  /** Trạng thái riêng cho từng người (giấu thông tin bí mật) */
  view(s: S, userId: string, c: EngineCtx): unknown;
  /** Lọc tin chat khi đang chơi (vd. chặn lộ đáp án): trả về lỗi để chặn, null = cho gửi */
  filterChat?(s: S, userId: string, text: string): string | null;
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
}

export type ChatKind = 'chat' | 'system';

export interface RoomChatMessage {
  id: string;
  userId: string;
  name: string;
  avatar?: string;
  seat: number;
  text: string;
  createdAt: number;
  kind: ChatKind;
}

export interface PartyRoom<S extends BaseState, St extends object> {
  code: string;
  hostId: string;
  status: RoomStatus;
  settings: St & { isPrivate: boolean; quick: boolean };
  players: RoomPlayer[];
  chat: RoomChatMessage[];
  match: S | null;
  voice: Record<string, { muted: boolean }>;
  games: number;
  createdAt: number;
}

export interface PublicRoom {
  code: string;
  hostId: string;
  status: RoomStatus;
  settings: Record<string, unknown>;
  players: Omit<RoomPlayer, 'socketId'>[];
  maxPlayers: number;
  minPlayers: number;
  createdAt: number;
}

export interface AckResponse<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

/** Gói trạng thái gửi cho client: dữ liệu riêng của game + giờ server để đồng bộ đồng hồ */
export interface PartyStateMsg {
  games: number;
  serverNow: number;
  view: unknown;
}
