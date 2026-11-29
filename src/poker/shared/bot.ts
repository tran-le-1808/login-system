/**
 * MÁY CHƠI POKER (dùng chung cho trình duyệt và server).
 * Ước lượng xác suất thắng (equity) bằng mô phỏng Monte Carlo với số đối thủ còn trong ván,
 * so với tỉ lệ pot (pot odds) để Bỏ / Theo / Tố.
 *  - easy: "lỏng tay" — hay theo, ít tố, ít bỏ bài
 *  - normal: theo equity / pot odds, thỉnh thoảng tố lừa
 *  - hard: mô phỏng nhiều hơn, cỡ cược theo sức bài, tố lừa bán phần (semi-bluff) khi có cửa, tất tay khi stack ngắn
 */
import { legal, potTotal, score7, type PKAction, type PKState } from './game';

export type PKBotLevel = 'easy' | 'normal' | 'hard';
export const PK_BOT_LEVELS: Record<PKBotLevel, string> = {
  easy: 'Dễ',
  normal: 'Vừa',
  hard: 'Khó',
};

const SIMS: Record<PKBotLevel, number> = { easy: 120, normal: 260, hard: 520 };

/** Xác suất thắng (hoà tính chia phần) của 2 lá tẩy với bài chung hiện có, gặp `opponents` tay ngẫu nhiên */
export function equity(
  hole: readonly number[],
  board: readonly number[],
  opponents: number,
  sims = 300,
  rng: () => number = Math.random,
): number {
  if (opponents <= 0) return 1;
  const known = new Set([...hole, ...board]);
  const deck = Array.from({ length: 52 }, (_, i) => i).filter(
    (c) => !known.has(c),
  );
  const need = 5 - board.length + opponents * 2;
  let total = 0;
  for (let k = 0; k < sims; k++) {
    // rút `need` lá ngẫu nhiên (Fisher–Yates một phần)
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(rng() * (deck.length - i));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const fill = deck.slice(0, 5 - board.length);
    const full = [...board, ...fill];
    const mine = score7([...hole, ...full]);
    let ties = 0;
    let lost = false;
    for (let o = 0; o < opponents; o++) {
      const at = 5 - board.length + o * 2;
      const sc = score7([deck[at], deck[at + 1], ...full]);
      if (sc > mine) {
        lost = true;
        break;
      }
      if (sc === mine) ties++;
    }
    if (!lost) total += ties ? 1 / (ties + 1) : 1;
  }
  return total / sims;
}

const clamp = (x: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, x));

export function botAction(
  s: PKState,
  seat: number,
  level: PKBotLevel,
  rng: () => number = Math.random,
): PKAction {
  const lg = legal(s, seat);
  if (!lg) return { kind: 'fold' };
  const opponents = s.inHand.filter(
    (x, i) => x && i !== seat && !s.folded[i],
  ).length;
  const eq = equity(s.hole[seat], s.board, opponents, SIMS[level], rng);
  const pot = potTotal(s);
  const toCall = lg.toCall;
  const odds = toCall > 0 ? toCall / (pot + toCall) : 0;
  const stack = s.stacks[seat];
  const bb = s.blinds.bb;
  const round = (x: number) =>
    Math.max(bb, Math.round(x / s.blinds.sb) * s.blinds.sb);
  const raiseTo = (frac: number): PKAction => {
    if (!lg.raise) return toCall ? { kind: 'call' } : { kind: 'check' };
    const to = clamp(
      round(s.currentBet + (pot + toCall) * frac),
      lg.raise.min,
      lg.raise.max,
    );
    return { kind: 'raise', to };
  };
  const passive: PKAction = toCall === 0 ? { kind: 'check' } : { kind: 'call' };
  // phải bỏ gần hết stack: chỉ theo khi chắc
  const committed = toCall >= stack * 0.6;

  if (level === 'easy') {
    if (eq > 0.78 && rng() < 0.6) return raiseTo(0.5);
    if (toCall === 0) return rng() < 0.08 ? raiseTo(0.4) : { kind: 'check' };
    if (eq > odds * 0.7 || rng() < 0.22)
      return committed && eq < 0.45 ? { kind: 'fold' } : { kind: 'call' };
    return { kind: 'fold' };
  }

  const hard = level === 'hard';
  const spr = stack / Math.max(1, pot);
  const strong = hard ? 0.62 + 0.03 * Math.max(0, opponents - 1) : 0.68;
  const monster = 0.85;
  if (eq >= monster && hard && spr < 2 && lg.raise)
    return { kind: 'raise', to: lg.raise.max };
  if (toCall === 0) {
    if (eq >= strong) return raiseTo(hard ? 0.5 + eq * 0.4 : 0.66);
    if (
      hard &&
      s.street !== 'river' &&
      s.street !== 'preflop' &&
      eq > 0.35 &&
      rng() < 0.3
    )
      return raiseTo(0.5); // tố lừa bán phần
    if (rng() < (hard ? 0.07 : 0.06)) return raiseTo(0.5); // tố lừa
    return { kind: 'check' };
  }
  if (eq >= strong + 0.08 && rng() < (hard ? 0.75 : 0.6))
    return raiseTo(hard ? 0.7 + eq * 0.3 : 0.8);
  const margin = hard ? 0.02 : 0.05;
  if (eq > odds + margin)
    return committed && eq < 0.5 ? { kind: 'fold' } : passive;
  if (toCall <= bb && eq > 0.22) return passive;
  return { kind: 'fold' };
}
