/**
 * MÁY CHƠI CỜ CÁ NGỰA (dùng chung cho trình duyệt và server).
 *  - easy: hay đi bừa
 *  - normal: ưu tiên đá ngựa, lên chuồng, ra quân; tránh đứng ngay trước mũi ngựa đối thủ
 *  - hard: như normal + tính số ngựa đối thủ có thể đá mình (theo khoảng cách 1..6),
 *          thích chặn đường đối thủ sắp về cửa, giữ ngựa an toàn ở cửa chuồng
 */
import {
  isHome,
  progressOf,
  STABLE,
  TRACK,
  type CGMove,
  type CGState,
} from './game';

export type CGBotLevel = 'easy' | 'normal' | 'hard';
export const CG_BOT_LEVELS: Record<CGBotLevel, string> = {
  easy: 'Dễ',
  normal: 'Vừa',
  hard: 'Khó',
};

/** Số ngựa đối thủ đứng sau ô `cell` trong vòng 1..6 bước (có thể đá mình ở lượt sau) */
function threats(s: CGState, seat: number, cell: number): number {
  let t = 0;
  for (let o = 0; o < s.n; o++) {
    if (o === seat) continue;
    const color = s.colors[o];
    const target = progressOf(color, cell);
    for (const p of s.horses[o]) {
      if (p === STABLE || isHome(p)) continue;
      const d = target - progressOf(color, p);
      if (d >= 1 && d <= 6) t++;
    }
    // ô xuất phát của đối thủ: ngựa trong chuồng của họ ra quân là đá luôn
    if (progressOf(color, cell) === 0 && s.horses[o].includes(STABLE)) t++;
  }
  return t;
}

function scoreMove(
  s: CGState,
  seat: number,
  m: CGMove,
  level: CGBotLevel,
): number {
  const color = s.colors[seat];
  let sc = 0;
  if (m.kick)
    sc +=
      60 +
      progressOf(s.colors[m.kick.seat], m.from === STABLE ? m.to : m.to) / 2;
  if (m.from === STABLE) sc += 35;
  if (isHome(m.to)) sc += isHome(m.from) ? 30 : 45;
  if (!isHome(m.to)) {
    const prog = progressOf(color, m.to);
    sc += prog / 4;
    if (prog === TRACK - 1) sc += 20; // tới cửa chuồng: an toàn
    const before =
      m.from === STABLE || isHome(m.from) ? 0 : threats(s, seat, m.from);
    const after = prog === TRACK - 1 ? 0 : threats(s, seat, m.to);
    sc += (before - after) * (level === 'hard' ? 22 : 14);
    if (level === 'hard') {
      // chặn đường: đứng trong 1..6 ô trước ngựa đối thủ sắp về (cản không cho đi qua)
      for (let o = 0; o < s.n; o++) {
        if (o === seat) continue;
        for (const p of s.horses[o]) {
          if (p === STABLE || isHome(p)) continue;
          const d = progressOf(s.colors[o], m.to) - progressOf(s.colors[o], p);
          if (d >= 1 && d <= 6 && progressOf(s.colors[o], p) > TRACK - 16)
            sc += 6;
        }
      }
    }
  } else if (m.from !== STABLE && !isHome(m.from)) {
    sc += threats(s, seat, m.from) * 10; // rời chỗ nguy hiểm vào chuồng
  }
  return sc;
}

/** Chọn nước đi (ngựa + mặt xúc xắc) */
export function botMove(
  s: CGState,
  seat: number,
  level: CGBotLevel,
  rng: () => number = Math.random,
): { horse: number; die: number } {
  const ms = s.moves;
  if (!ms.length) return { horse: -1, die: 0 };
  if (level === 'easy' && rng() < 0.55) {
    const m = ms[Math.floor(rng() * ms.length)];
    return { horse: m.horse, die: m.die };
  }
  let best = ms[0];
  let bestSc = -Infinity;
  for (const m of ms) {
    const sc =
      scoreMove(s, seat, m, level) + rng() * (level === 'easy' ? 20 : 4);
    if (sc > bestSc) {
      bestSc = sc;
      best = m;
    }
  }
  return { horse: best.horse, die: best.die };
}
