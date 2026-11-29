/**
 * NHỊP RAO theo giọng đọc (dùng chung cho trình duyệt và server).
 * Bên rao (máy khi chơi với máy, server khi online) chọn sẵn câu sẽ đọc cho mỗi số rồi gắn vào sự kiện,
 * và chỉ rao số tiếp theo khi người rao đã đọc xong (cộng câu "chờ" / "kinh sai" nếu có) + khoảng nghỉ.
 */
import type { LTState } from './game';
import { VOICE_MS } from './voiceClips';

/** Trình duyệt chờ một chút sau tiếng "ting" bốc số rồi mới đọc */
export const VOICE_LEAD_MS = 400;
/** Khoảng lặng giữa hai đoạn đọc liền nhau */
export const VOICE_GAP_MS = 80;
/** Nghỉ lấy hơi sau khi đọc xong, trước khi bốc số kế */
export const VOICE_TAIL_MS = 1200;
/** Nhịp rao từ mức này trở lên thì đọc thêm câu mở đầu trước câu rao số */
export const OPENER_MIN_MS = 9000;

const ids = (prefix: string) =>
  Object.keys(VOICE_MS).filter((k) => k.startsWith(`${prefix}-`));
const OPENERS = ids('open');
const WAITS = ids('wait');
const KINHS = ids('kinh');
const FALSES = ids('false');
const pick = (xs: string[], rng: () => number) =>
  xs.length ? [xs[Math.floor(rng() * xs.length)]] : [];

/** Thời gian đọc (ms) một chuỗi đoạn, kể cả khoảng lặng giữa các đoạn */
export function speechMs(clips: readonly string[]): number {
  return clips.reduce(
    (sum, id, i) => sum + (VOICE_MS[id] ?? 0) + (i ? VOICE_GAP_MS : 0),
    0,
  );
}

/**
 * Gắn câu đọc cho các sự kiện mới (id > sinceId) của ván vừa đổi: rao số, có người chờ, kinh, kinh sai.
 * Trả về thời gian đọc hết các câu đó (ms, chưa gồm VOICE_LEAD_MS / VOICE_TAIL_MS).
 * Sửa trực tiếp `state` (là bản sao mới do engine trả về).
 */
export function annotateVoice(
  state: LTState,
  sinceId: number,
  callMs: number,
  rng: () => number = Math.random,
): number {
  let total = 0;
  for (const e of state.events) {
    if (e.id <= sinceId || e.voice) continue;
    if (e.kind === 'call' && e.number !== undefined)
      e.voice = [
        ...(callMs >= OPENER_MIN_MS ? pick(OPENERS, rng) : []),
        `num-${e.number}`,
      ];
    else if (e.kind === 'wait') e.voice = pick(WAITS, rng);
    else if (e.kind === 'kinh') e.voice = pick(KINHS, rng);
    else if (e.kind === 'false') e.voice = pick(FALSES, rng);
    else continue;
    total += (total ? VOICE_GAP_MS : 0) + speechMs(e.voice);
  }
  return total;
}

/** Giờ rao số kế sau khi vừa rao (đủ nhịp đã chọn và đủ để đọc xong) */
export function nextCallDelay(callMs: number, spokenMs: number): number {
  return Math.max(callMs, VOICE_LEAD_MS + spokenMs + VOICE_TAIL_MS);
}
