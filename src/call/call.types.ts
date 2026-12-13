export type CallKind = 'audio' | 'video';

export interface CallMember {
  userId: string;
  name: string;
  avatar?: string;
  /** socket đang tham gia cuộc gọi (một người chỉ dùng một thiết bị trong cuộc gọi) */
  socketId: string;
  mic: boolean;
  cam: boolean;
  screen: boolean;
  joinedAt: number;
}

export interface Call {
  id: string;
  conversationId: string;
  isGroup: boolean;
  kind: CallKind;
  callerId: string;
  /** thành viên hội thoại (được mời) */
  invited: string[];
  members: CallMember[];
  /** người đã từ chối */
  declined: string[];
  createdAt: number;
  /** lúc có người thứ hai vào (bắt đầu tính giờ) */
  connectedAt: number | null;
  ended: boolean;
}

export interface PublicCall {
  id: string;
  conversationId: string;
  isGroup: boolean;
  kind: CallKind;
  callerId: string;
  callerName: string;
  invited: string[];
  members: Omit<CallMember, 'socketId'>[];
  createdAt: number;
  connectedAt: number | null;
}

export interface AckResponse<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}
