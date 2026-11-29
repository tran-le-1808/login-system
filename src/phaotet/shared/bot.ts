/**
 * MÁY CHƠI PHÁO TẾT (dùng chung cho trình duyệt và server).
 *  - easy: đánh bừa vài lá rồi bốc, ít khi Can, giấu pháo ngẫu nhiên
 *  - normal: nhớ lá đã Bói / pháo mình giấu, thấy pháo trên cùng thì Né / Đùn / Xáo, Can khi bị nhắm
 *  - hard: như normal + tính rủi ro theo số pháo còn lại, gọi tên Cắt Ngòi khi đánh bộ ba,
 *          nhặt Cắt Ngòi bằng bộ năm, giấu pháo sát trên cùng cho người kế tiếp
 */
import {
  actor,
  bombsInPile,
  canCan,
  draw,
  give,
  hide,
  kindOf,
  needsTarget,
  pickable,
  pickDiscard,
  playCards,
  SET_KINDS,
  type ActResult,
  type Kind,
  type PTState,
} from './game';

export type PTBotLevel = 'easy' | 'normal' | 'hard';
export const PT_BOT_LEVELS: Record<PTBotLevel, string> = {
  easy: 'Dễ',
  normal: 'Vừa',
  hard: 'Khó',
};

export type PTBotMove =
  | { kind: 'play'; cards: number[]; target?: number; named?: Kind }
  | { kind: 'draw' };

/** Giá trị giữ lại của một loại lá (cao = quý) */
const VALUE: Record<Kind, number> = {
  phao: -1,
  ngoi: 10,
  can: 6,
  dun: 6,
  ne: 5,
  boi: 4,
  xao: 3,
  lixi: 3,
  banhchung: 1,
  mut: 1,
  duahau: 1,
  hoamai: 1,
  caudoi: 1,
};

const pickOne = <T>(xs: readonly T[], rng: () => number) =>
  xs[Math.floor(rng() * xs.length)];

/** Người còn sống (không phải mình) có nhiều bài nhất */
function richest(s: PTState, seat: number): number | null {
  let best: number | null = null;
  for (let i = 0; i < s.n; i++) {
    if (i === seat || !s.alive[i] || !s.hands[i].length) continue;
    if (best === null || s.hands[i].length > s.hands[best].length) best = i;
  }
  return best;
}

function nextOf(s: PTState, seat: number): number {
  for (let k = 1; k <= s.n; k++) {
    const i = (seat + k) % s.n;
    if (s.alive[i]) return i;
  }
  return seat;
}

/** Nước đi trong lượt của mình: đánh lá / bộ, hoặc bốc */
export function botPlay(
  s: PTState,
  seat: number,
  level: PTBotLevel,
  rng: () => number = Math.random,
): PTBotMove {
  const hand = s.hands[seat];
  const of = (k: Kind) => hand.filter((c) => kindOf(c) === k);
  const first = (k: Kind) => of(k)[0];
  const target = richest(s, seat);

  if (level === 'easy') {
    if (rng() < 0.3) {
      const singles = hand.filter((c) => {
        const k = kindOf(c);
        return (
          k === 'ne' ||
          k === 'dun' ||
          k === 'xao' ||
          k === 'boi' ||
          (k === 'lixi' && target !== null)
        );
      });
      if (singles.length) {
        const c = pickOne(singles, rng);
        return kindOf(c) === 'lixi'
          ? { kind: 'play', cards: [c], target: target! }
          : { kind: 'play', cards: [c] };
      }
    }
    return { kind: 'draw' };
  }

  const hasNgoi = of('ngoi').length > 0;
  const top = s.known[seat][0];
  const topIsBomb = top !== null && top !== undefined && kindOf(top) === 'phao';
  const topSafe = top !== null && top !== undefined && !topIsBomb;
  const risk = bombsInPile(s) / Math.max(1, s.pile.length);

  // bộ sưu tầm: bộ năm (nhặt Cắt Ngòi), bộ ba (gọi Cắt Ngòi), đôi (rút ngẫu nhiên)
  const sets = SET_KINDS.map((k) => of(k));
  const combo = (): PTBotMove | null => {
    if (target === null) return null;
    if (
      level === 'hard' &&
      !hasNgoi &&
      sets.every((g) => g.length > 0) &&
      pickable(s).some((c) => kindOf(c) === 'ngoi')
    )
      return { kind: 'play', cards: sets.map((g) => g[0]) };
    const big = sets.find((g) => g.length >= 3);
    if (big && (level === 'hard' || !hasNgoi))
      return {
        kind: 'play',
        cards: big.slice(0, 3),
        target,
        named: hasNgoi ? 'ne' : 'ngoi',
      };
    const pair = sets.find((g) => g.length >= 2);
    if (pair && (level === 'hard' || rng() < 0.5))
      return { kind: 'play', cards: pair.slice(0, 2), target };
    return null;
  };
  const escape = (): PTBotMove | null => {
    const c = first('dun') ?? first('ne');
    return c !== undefined ? { kind: 'play', cards: [c] } : null;
  };

  if (topIsBomb) {
    const e = escape();
    if (e) return e;
    const x = first('xao');
    if (x !== undefined) return { kind: 'play', cards: [x] };
    const c = combo();
    if (c) return c;
    return { kind: 'draw' };
  }

  const c = combo();
  if (c && (level === 'hard' || !topSafe)) return c;
  if (topSafe) return { kind: 'draw' };

  const danger = hasNgoi
    ? risk > (level === 'hard' ? 0.4 : 0.5)
    : risk > (level === 'hard' ? 0.12 : 0.2);
  if (danger) {
    const b = first('boi');
    if (b !== undefined && top === undefined)
      return { kind: 'play', cards: [b] };
    const e = escape();
    if (e && (!hasNgoi || risk > 0.6)) return e;
  }
  const lx = first('lixi');
  if (
    lx !== undefined &&
    target !== null &&
    (!hasNgoi || hand.length <= 3) &&
    rng() < 0.6
  )
    return { kind: 'play', cards: [lx], target };
  return { kind: 'draw' };
}

/** Máy có muốn Can lá / bộ đang chờ không (gọi một lần mỗi reactId) */
export function botWantsCan(
  s: PTState,
  seat: number,
  level: PTBotLevel,
  rng: () => number = Math.random,
): boolean {
  const p = s.pending;
  if (!p || !canCan(s, seat)) return false;
  let want: boolean | null = null;
  if (p.seat === seat) {
    // lá của mình bị can: chỉ can lại khi đáng
    const top = s.known[seat][0];
    const important =
      p.kind === 'five' ||
      ((p.kind === 'dun' || p.kind === 'ne') &&
        top !== undefined &&
        top !== null &&
        kindOf(top) === 'phao');
    if (important || level === 'hard') want = true;
  } else if (needsTarget(p.kind) && p.target === seat) want = false;
  else if (p.kind === 'dun' && nextOf(s, p.seat) === seat) want = false;
  else if (
    p.kind === 'five' &&
    level === 'hard' &&
    pickable(s).some((c) => kindOf(c) === 'ngoi')
  )
    want = false;
  if (want === null) return false;
  const happening = !p.cancelled;
  if (happening === want) return false;
  const willing = level === 'easy' ? 0.25 : level === 'normal' ? 0.7 : 0.95;
  return rng() < willing;
}

/** Bị Lì Xì: đưa lá ít giá trị nhất */
export function botGive(s: PTState, seat: number): number {
  return s.hands[seat]
    .slice()
    .sort((a, b) => VALUE[kindOf(a)] - VALUE[kindOf(b)] || a - b)[0];
}

/** Bộ năm: nhặt lá quý nhất trong chồng đã đánh */
export function botPick(s: PTState): number {
  return pickable(s).sort(
    (a, b) => VALUE[kindOf(b)] - VALUE[kindOf(a)] || a - b,
  )[0];
}

/** Giấu pháo: còn lượt thì giấu dưới đáy; hết lượt thì giấu sát trên cho người kế */
export function botHide(
  s: PTState,
  seat: number,
  level: PTBotLevel,
  rng: () => number = Math.random,
): number {
  const len = s.pile.length;
  if (s.turns > 1) return len;
  if (level === 'easy') return Math.floor(rng() * (len + 1));
  if (level === 'normal')
    return rng() < 0.6 ? 0 : Math.floor(rng() * (len + 1));
  return rng() < 0.7 ? 0 : Math.min(1, len);
}

/** Máy đi một bước nếu tới lượt máy phải hành động (đánh / bốc / đưa lá / nhặt lá / giấu pháo) */
export function botStep(
  s: PTState,
  seat: number,
  level: PTBotLevel,
  rng: () => number = Math.random,
): ActResult | null {
  if (actor(s) !== seat) return null;
  if (s.phase === 'ask' && s.ask) {
    if (s.ask.kind === 'give') return give(s, seat, botGive(s, seat));
    if (s.ask.kind === 'pick') return pickDiscard(s, seat, botPick(s));
    return hide(s, seat, botHide(s, seat, level, rng));
  }
  const m = botPlay(s, seat, level, rng);
  if (m.kind === 'play') {
    const r = playCards(s, seat, m.cards, { target: m.target, named: m.named });
    if (r.ok) return r;
  }
  return draw(s, seat);
}

/** Người hết giờ: bốc bài / đưa lá ít giá trị / nhặt lá quý / giấu pháo ngẫu nhiên */
export function timeoutStep(
  s: PTState,
  rng: () => number = Math.random,
): ActResult | null {
  const seat = actor(s);
  if (seat === null) return null;
  if (s.phase === 'ask' && s.ask) {
    if (s.ask.kind === 'give') return give(s, seat, botGive(s, seat));
    if (s.ask.kind === 'pick') return pickDiscard(s, seat, botPick(s));
    return hide(s, seat, Math.floor(rng() * (s.pile.length + 1)));
  }
  return draw(s, seat);
}
