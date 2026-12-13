import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Call, CallKind, CallMember, PublicCall } from './call.types';

/** Nhóm gọi tối đa (WebRTC mesh: mỗi người nối thẳng với mọi người) */
export const MAX_CALL_MEMBERS = 8;

export type JoinResult =
  | { ok: true; call: Call; peers: CallMember[] }
  | { ok: false; error: string };

/**
 * CUỘC GỌI trong bộ nhớ: mỗi hội thoại có tối đa một cuộc gọi đang diễn ra.
 * Lớp này chỉ giữ trạng thái; tín hiệu WebRTC do gateway chuyển tiếp.
 */
@Injectable()
export class CallService {
  private calls = new Map<string, Call>();
  private byConversation = new Map<string, string>();
  now: () => number = () => Date.now();

  get(id: string) {
    const c = this.calls.get(id);
    return c && !c.ended ? c : undefined;
  }
  ofConversation(conversationId: string) {
    const id = this.byConversation.get(conversationId);
    return id ? this.get(id) : undefined;
  }
  /** cuộc gọi người này đang ở trong */
  callOfUser(userId: string) {
    for (const c of this.calls.values())
      if (!c.ended && c.members.some((m) => m.userId === userId)) return c;
    return undefined;
  }
  callOfSocket(socketId: string) {
    for (const c of this.calls.values())
      if (!c.ended && c.members.some((m) => m.socketId === socketId)) return c;
    return undefined;
  }

  create(opts: {
    conversationId: string;
    isGroup: boolean;
    kind: CallKind;
    caller: Omit<CallMember, 'joinedAt' | 'mic' | 'cam' | 'screen'>;
    invited: string[];
  }): Call {
    const call: Call = {
      id: randomUUID(),
      conversationId: opts.conversationId,
      isGroup: opts.isGroup,
      kind: opts.kind,
      callerId: opts.caller.userId,
      invited: opts.invited.filter((u) => u !== opts.caller.userId),
      members: [],
      declined: [],
      createdAt: this.now(),
      connectedAt: null,
      ended: false,
    };
    this.calls.set(call.id, call);
    this.byConversation.set(call.conversationId, call.id);
    this.addMember(call, opts.caller);
    return call;
  }

  private addMember(
    call: Call,
    u: Omit<CallMember, 'joinedAt' | 'mic' | 'cam' | 'screen'>,
  ) {
    call.members = call.members.filter((m) => m.userId !== u.userId);
    call.members.push({
      ...u,
      mic: true,
      cam: call.kind === 'video',
      screen: false,
      joinedAt: this.now(),
    });
    call.declined = call.declined.filter((x) => x !== u.userId);
    if (call.members.length >= 2 && call.connectedAt === null)
      call.connectedAt = this.now();
  }

  join(
    call: Call,
    u: Omit<CallMember, 'joinedAt' | 'mic' | 'cam' | 'screen'>,
  ): JoinResult {
    if (call.ended) return { ok: false, error: 'Cuộc gọi đã kết thúc' };
    const already = call.members.some((m) => m.userId === u.userId);
    if (!already && call.members.length >= MAX_CALL_MEMBERS)
      return { ok: false, error: `Cuộc gọi đã đủ ${MAX_CALL_MEMBERS} người` };
    const peers = call.members.filter((m) => m.userId !== u.userId);
    this.addMember(call, u);
    return { ok: true, call, peers };
  }

  /** Rời cuộc gọi; trả về true nếu cuộc gọi kết thúc theo */
  leave(call: Call, userId: string): boolean {
    call.members = call.members.filter((m) => m.userId !== userId);
    // gọi 1-1: một bên rời là kết thúc; gọi nhóm: hết người mới kết thúc
    if (!call.isGroup || call.members.length === 0) {
      this.end(call);
      return true;
    }
    return false;
  }

  /** Người được mời từ chối; gọi 1-1 (hoặc mọi người đều từ chối) thì kết thúc */
  decline(call: Call, userId: string): boolean {
    if (!call.invited.includes(userId) || call.declined.includes(userId))
      return false;
    call.declined.push(userId);
    const waiting = call.invited.filter(
      (u) =>
        !call.declined.includes(u) && !call.members.some((m) => m.userId === u),
    );
    if (call.members.length <= 1 && waiting.length === 0) {
      this.end(call);
      return true;
    }
    return false;
  }

  /** Hết giờ đổ chuông mà chưa ai nghe */
  ringTimeout(call: Call): boolean {
    if (call.ended || call.connectedAt !== null) return false;
    this.end(call);
    return true;
  }

  end(call: Call) {
    call.ended = true;
    if (this.byConversation.get(call.conversationId) === call.id)
      this.byConversation.delete(call.conversationId);
    this.calls.delete(call.id);
  }

  setMedia(
    call: Call,
    userId: string,
    patch: { mic?: unknown; cam?: unknown; screen?: unknown },
  ) {
    const m = call.members.find((x) => x.userId === userId);
    if (!m) return false;
    if (typeof patch.mic === 'boolean') m.mic = patch.mic;
    if (typeof patch.cam === 'boolean') m.cam = patch.cam;
    if (typeof patch.screen === 'boolean') m.screen = patch.screen;
    return true;
  }

  /** Thời lượng (giây) tính từ lúc có người nghe máy */
  duration(call: Call) {
    return call.connectedAt === null
      ? 0
      : Math.max(0, Math.round((this.now() - call.connectedAt) / 1000));
  }

  toPublic(call: Call, callerName: string): PublicCall {
    return {
      id: call.id,
      conversationId: call.conversationId,
      isGroup: call.isGroup,
      kind: call.kind,
      callerId: call.callerId,
      callerName,
      invited: call.invited,
      members: call.members.map(({ socketId: _s, ...m }) => {
        void _s;
        return m;
      }),
      createdAt: call.createdAt,
      connectedAt: call.connectedAt,
    };
  }
}

/** "2:05" / "1:02:03" */
export function formatDuration(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}
