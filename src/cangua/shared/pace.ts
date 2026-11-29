/** Thời gian chờ màn hình vẽ xong các sự kiện mới (xúc xắc lăn, ngựa nhảy, ngựa bị đá) — máy / server dùng để hẹn nước kế */
import { moveAnimMs, ROLL_ANIM_MS, type CGState } from './game';

export function animWaitMs(s: CGState, sinceId: number): number {
  let ms = 0;
  const fresh = s.events.filter((e) => e.id > sinceId);
  for (const e of fresh) {
    if (e.kind === 'roll') ms += ROLL_ANIM_MS + 150;
    else if (
      (e.kind === 'move' ||
        e.kind === 'out' ||
        e.kind === 'enter' ||
        e.kind === 'up') &&
      e.from !== undefined &&
      e.to !== undefined
    ) {
      const kicked = fresh.some((k) => k.kind === 'kick' && k.id === e.id + 1);
      ms += moveAnimMs(s.colors[e.seat], {
        from: e.from,
        to: e.to,
        kick: kicked ? { seat: 0, horse: 0 } : null,
      });
    }
  }
  return ms;
}
