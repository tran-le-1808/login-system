/**
 * POKER — Texas Hold'em No-Limit (thuần TypeScript, dùng chung cho trình duyệt và server). Chơi bằng chip ảo.
 *
 * Lá bài 0..51: rank = c >> 2 (0 = "2" … 12 = "A"), chất = c & 3 (♠ ♣ ♦ ♥).
 * Một ván (hand): đặt mù nhỏ / mù lớn → chia 2 lá tẩy → vòng cược preflop → flop (3 lá) → turn → river → lật bài.
 * Hành động: Bỏ bài, Xem (check), Theo (call), Cược / Tố (raise tới mức), Tất tay.
 *  - Tố tối thiểu = mức cược hiện tại + mức tố gần nhất (ít nhất bằng mù lớn).
 *  - Tất tay mà thiếu mức tố tối thiểu thì không "mở lại" quyền tố cho người đã hành động.
 *  - Pot phụ tính theo số chip mỗi người đã bỏ vào; hoà thì chia đều, chip lẻ cho người gần nút chia nhất.
 */

export const RANK_LABEL = [
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
  'A',
];
export const RANK_NAME = [
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
  'A',
];
export const SUIT_LABEL = ['♠', '♣', '♦', '♥'];
export const rankOf = (c: number) => c >> 2;
export const suitOf = (c: number) => c & 3;
export const isRed = (c: number) => suitOf(c) >= 2;
export const cardName = (c: number) =>
  RANK_LABEL[rankOf(c)] + SUIT_LABEL[suitOf(c)];

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

// ------------------------------------------------------------------ chấm điểm tay bài

export const CAT_NAME = [
  'Mậu thầu',
  'Đôi',
  'Hai đôi',
  'Bộ ba',
  'Sảnh',
  'Thùng',
  'Cù lũ',
  'Tứ quý',
  'Thùng phá sảnh',
];

export interface HandValue {
  /** Điểm so sánh: lớn hơn = mạnh hơn */
  score: number;
  /** Nhóm 0..8 (CAT_NAME) */
  cat: number;
  /** 5 lá tạo nên tay bài */
  best: number[];
  /** Rank chính để đặt tên (vd. đôi K) */
  ranks: number[];
}

const B = 13;
const B5 = B ** 5;

/** Điểm của đúng 5 lá */
export function eval5(cs: readonly number[]): {
  score: number;
  cat: number;
  ranks: number[];
} {
  const ranks = cs.map(rankOf).sort((a, b) => b - a);
  const flush = cs.every((c) => suitOf(c) === suitOf(cs[0]));
  const uniq = [...new Set(ranks)];
  let straightHigh = -1;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) straightHigh = uniq[0];
    else if (uniq[0] === 12 && uniq[1] === 3 && uniq[4] === 0) straightHigh = 3; // A-2-3-4-5
  }
  const cnt = new Map<number, number>();
  for (const r of ranks) cnt.set(r, (cnt.get(r) ?? 0) + 1);
  const groups = [...cnt.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  let cat: number;
  let keys: number[];
  if (straightHigh >= 0 && flush) {
    cat = 8;
    keys = [straightHigh];
  } else if (groups[0][1] === 4) {
    cat = 7;
    keys = [groups[0][0], groups[1][0]];
  } else if (groups[0][1] === 3 && groups[1][1] === 2) {
    cat = 6;
    keys = [groups[0][0], groups[1][0]];
  } else if (flush) {
    cat = 5;
    keys = ranks;
  } else if (straightHigh >= 0) {
    cat = 4;
    keys = [straightHigh];
  } else if (groups[0][1] === 3) {
    cat = 3;
    keys = groups.map((g) => g[0]);
  } else if (groups[0][1] === 2 && groups[1][1] === 2) {
    cat = 2;
    keys = groups.map((g) => g[0]);
  } else if (groups[0][1] === 2) {
    cat = 1;
    keys = groups.map((g) => g[0]);
  } else {
    cat = 0;
    keys = ranks;
  }
  let score = cat * B5;
  keys.forEach((k, i) => (score += k * B ** (4 - i)));
  return { score, cat, ranks: keys };
}

/** Sảnh cao nhất trong mặt nạ rank (bit r = có rank r), -1 nếu không có; A-2-3-4-5 → 3 */
function straightHigh(mask: number): number {
  for (let h = 12; h >= 4; h--) if (((mask >> (h - 4)) & 31) === 31) return h;
  return (mask & 0b1000000001111) === 0b1000000001111 ? 3 : -1;
}
const topBits = (mask: number, k: number, skip: number[] = []): number[] => {
  const out: number[] = [];
  for (let r = 12; r >= 0 && out.length < k; r--)
    if (mask & (1 << r) && !skip.includes(r)) out.push(r);
  return out;
};

/**
 * Điểm tay bài mạnh nhất từ 5–7 lá, tính thẳng (nhanh hơn duyệt 21 tổ hợp) — cùng thang điểm với eval5 / bestHand.
 * Dùng cho mô phỏng của máy.
 */
export function score7(cards: readonly number[]): number {
  const cnt = new Array<number>(13).fill(0);
  const suitMask = [0, 0, 0, 0];
  const suitCnt = [0, 0, 0, 0];
  let all = 0;
  for (const c of cards) {
    const r = c >> 2;
    const s = c & 3;
    cnt[r]++;
    suitMask[s] |= 1 << r;
    suitCnt[s]++;
    all |= 1 << r;
  }
  const mk = (cat: number, keys: number[]) =>
    keys.reduce((sc, k, i) => sc + k * B ** (4 - i), cat * B5);
  const fs = suitCnt.findIndex((x) => x >= 5);
  if (fs >= 0) {
    const sf = straightHigh(suitMask[fs]);
    if (sf >= 0) return mk(8, [sf]);
  }
  const quads: number[] = [];
  const trips: number[] = [];
  const pairs: number[] = [];
  for (let r = 12; r >= 0; r--) {
    if (cnt[r] === 4) quads.push(r);
    else if (cnt[r] === 3) trips.push(r);
    else if (cnt[r] === 2) pairs.push(r);
  }
  if (quads.length) return mk(7, [quads[0], ...topBits(all, 1, [quads[0]])]);
  if (trips.length && (trips.length > 1 || pairs.length))
    return mk(6, [
      trips[0],
      trips.length > 1 ? Math.max(trips[1], pairs[0] ?? -1) : pairs[0],
    ]);
  if (fs >= 0) return mk(5, topBits(suitMask[fs], 5));
  const st = straightHigh(all);
  if (st >= 0) return mk(4, [st]);
  if (trips.length) return mk(3, [trips[0], ...topBits(all, 2, [trips[0]])]);
  if (pairs.length >= 2)
    return mk(2, [
      pairs[0],
      pairs[1],
      ...topBits(all, 1, [pairs[0], pairs[1]]),
    ]);
  if (pairs.length) return mk(1, [pairs[0], ...topBits(all, 3, [pairs[0]])]);
  return mk(0, topBits(all, 5));
}

/** Tay bài mạnh nhất (5 lá) từ 5–7 lá */
export function bestHand(cards: readonly number[]): HandValue {
  let best: HandValue | null = null;
  const pick: number[] = [];
  const walk = (from: number) => {
    if (pick.length === 5) {
      const v = eval5(pick);
      if (!best || v.score > best.score) best = { ...v, best: pick.slice() };
      return;
    }
    for (let i = from; i <= cards.length - (5 - pick.length); i++) {
      pick.push(cards[i]);
      walk(i + 1);
      pick.pop();
    }
  };
  walk(0);
  return best!;
}

/** Tên tay bài tiếng Việt, vd. "Đôi K", "Sảnh tới 10", "Thùng phá sảnh lớn" */
export function handName(v: Pick<HandValue, 'cat' | 'ranks'>): string {
  const r = (i: number) => RANK_NAME[v.ranks[i]];
  switch (v.cat) {
    case 8:
      return v.ranks[0] === 12
        ? 'Thùng phá sảnh lớn'
        : `Thùng phá sảnh tới ${r(0)}`;
    case 7:
      return `Tứ quý ${r(0)}`;
    case 6:
      return `Cù lũ ${r(0)} đôi ${r(1)}`;
    case 5:
      return `Thùng tới ${r(0)}`;
    case 4:
      return `Sảnh tới ${r(0)}`;
    case 3:
      return `Bộ ba ${r(0)}`;
    case 2:
      return `Hai đôi ${r(0)} và ${r(1)}`;
    case 1:
      return `Đôi ${r(0)}`;
    default:
      return `Mậu thầu ${r(0)}`;
  }
}

// ------------------------------------------------------------------ ván bài

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
export const STREET_LABEL: Record<Street, string> = {
  preflop: 'Trước flop',
  flop: 'Flop',
  turn: 'Turn',
  river: 'River',
  showdown: 'Lật bài',
};

export interface Blinds {
  sb: number;
  bb: number;
}

export type PKActionKind = 'fold' | 'check' | 'call' | 'raise';
export interface PKAction {
  kind: PKActionKind;
  /** raise: tổng mức cược của mình trong vòng này sau khi tố */
  to?: number;
}

export interface PKPot {
  amount: number;
  eligible: number[];
  winners: number[];
  /** Tên tay bài thắng (khi lật bài) */
  hand: string | null;
}

export interface PKResult {
  pots: PKPot[];
  /** Có lật bài không (false = mọi người khác bỏ bài) */
  showdown: boolean;
  /** Tay bài của người lật, theo ghế */
  hands: (string | null)[];
  /** 5 lá thắng của pot chính (để làm sáng) */
  winningCards: number[];
  /** Chip thắng / thua ròng mỗi ghế trong ván này */
  net: number[];
}

export type PKEventKind =
  | 'hand'
  | 'blind'
  | 'fold'
  | 'check'
  | 'call'
  | 'bet'
  | 'raise'
  | 'allin'
  | 'street'
  | 'win'
  | 'show';
export interface PKEvent {
  id: number;
  kind: PKEventKind;
  seat?: number;
  amount?: number;
  street?: Street;
  cards?: number[];
  hand?: string;
}

export interface PKState {
  n: number;
  handNo: number;
  blinds: Blinds;
  /** Chip còn trước mặt (chưa đặt) */
  stacks: number[];
  /** Chip đã đặt trong vòng cược hiện tại */
  bets: number[];
  /** Tổng chip đã bỏ vào pot trong ván */
  contrib: number[];
  /** Chip lúc bắt đầu ván (để tính lãi / lỗ) */
  startStacks: number[];
  hole: number[][];
  board: number[];
  deck: number[];
  inHand: boolean[];
  folded: boolean[];
  allIn: boolean[];
  /** Đã hành động kể từ lần tố đủ gần nhất */
  acted: boolean[];
  dealer: number;
  sbSeat: number;
  bbSeat: number;
  street: Street;
  /** Ghế đang phải hành động (-1: không ai) */
  toAct: number;
  currentBet: number;
  /** Mức tố tối thiểu (bằng mức tố đủ gần nhất, ít nhất mù lớn) */
  minRaise: number;
  done: boolean;
  result: PKResult | null;
  /** Ghế lật bài (khi lật) */
  revealed: boolean[];
  events: PKEvent[];
  evId: number;
}

export type PKError =
  | 'DONE'
  | 'NOT_YOUR_TURN'
  | 'CANNOT_CHECK'
  | 'NOTHING_TO_CALL'
  | 'BAD_RAISE'
  | 'RAISE_TOO_SMALL'
  | 'CANNOT_RAISE';
export const PK_ERROR_VI: Record<PKError, string> = {
  DONE: 'Ván đã kết thúc',
  NOT_YOUR_TURN: 'Chưa tới lượt của bạn',
  CANNOT_CHECK: 'Đang có cược — phải Theo, Tố hoặc Bỏ bài',
  NOTHING_TO_CALL: 'Không có gì để theo',
  BAD_RAISE: 'Mức tố không hợp lệ',
  RAISE_TOO_SMALL: 'Mức tố thấp hơn mức tối thiểu',
  CANNOT_RAISE: 'Không được tố lúc này (chỉ Theo hoặc Bỏ bài)',
};

export type ActResult =
  | { ok: true; state: PKState }
  | { ok: false; error: PKError };

export function shuffled<T>(
  xs: readonly T[],
  rng: () => number = Math.random,
): T[] {
  const d = xs.slice();
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

function ev(s: PKState, e: Omit<PKEvent, 'id'>) {
  s.evId += 1;
  s.events.push({ id: s.evId, ...e });
  if (s.events.length > 80) s.events.splice(0, s.events.length - 80);
}

function clone(s: PKState): PKState {
  return {
    ...s,
    stacks: s.stacks.slice(),
    bets: s.bets.slice(),
    contrib: s.contrib.slice(),
    startStacks: s.startStacks.slice(),
    hole: s.hole.map((h) => h.slice()),
    board: s.board.slice(),
    deck: s.deck.slice(),
    inHand: s.inHand.slice(),
    folded: s.folded.slice(),
    allIn: s.allIn.slice(),
    acted: s.acted.slice(),
    revealed: s.revealed.slice(),
    result: s.result,
    events: s.events.slice(-80),
  };
}

/** Ghế kế tiếp (sau `from`) thoả điều kiện */
function nextSeat(
  s: Pick<PKState, 'n'>,
  from: number,
  ok: (i: number) => boolean,
): number {
  for (let k = 1; k <= s.n; k++) {
    const i = (from + k) % s.n;
    if (ok(i)) return i;
  }
  return -1;
}

/** Nút chia ván sau: ghế có chip kế tiếp sau nút cũ */
export function nextButton(
  stacks: readonly number[],
  prevDealer: number,
): number {
  for (let k = 1; k <= stacks.length; k++) {
    const i = (prevDealer + k) % stacks.length;
    if (stacks[i] > 0) return i;
  }
  return -1;
}

export const canDeal = (stacks: readonly number[]) =>
  stacks.filter((x) => x > 0).length >= MIN_PLAYERS;

function put(s: PKState, seat: number, amount: number) {
  const x = Math.min(amount, s.stacks[seat]);
  s.stacks[seat] -= x;
  s.bets[seat] += x;
  s.contrib[seat] += x;
  if (s.stacks[seat] === 0) s.allIn[seat] = true;
  return x;
}

/** Bắt đầu một ván mới. `dealer` phải là ghế còn chip. */
export function startHand(
  stacks: readonly number[],
  dealer: number,
  blinds: Blinds,
  handNo = 1,
  rng: () => number = Math.random,
): PKState {
  const n = stacks.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS)
    throw new Error(`Poker cần ${MIN_PLAYERS}–${MAX_PLAYERS} ghế`);
  if (!canDeal(stacks)) throw new Error('Cần ít nhất 2 người còn chip');
  const inHand = stacks.map((x) => x > 0);
  if (!inHand[dealer]) dealer = nextButton(stacks, dealer);
  const s: PKState = {
    n,
    handNo,
    blinds: { ...blinds },
    stacks: stacks.slice(),
    bets: new Array<number>(n).fill(0),
    contrib: new Array<number>(n).fill(0),
    startStacks: stacks.slice(),
    hole: Array.from({ length: n }, () => []),
    board: [],
    deck: shuffled(
      Array.from({ length: 52 }, (_, i) => i),
      rng,
    ),
    inHand,
    folded: inHand.map((x) => !x),
    allIn: new Array<boolean>(n).fill(false),
    acted: new Array<boolean>(n).fill(false),
    dealer,
    sbSeat: -1,
    bbSeat: -1,
    street: 'preflop',
    toAct: -1,
    currentBet: 0,
    minRaise: blinds.bb,
    done: false,
    result: null,
    revealed: new Array<boolean>(n).fill(false),
    events: [],
    evId: 0,
  };
  const live = (i: number) => s.inHand[i];
  const heads = inHand.filter(Boolean).length === 2;
  s.sbSeat = heads ? dealer : nextSeat(s, dealer, live);
  s.bbSeat = nextSeat(s, s.sbSeat, live);
  ev(s, { kind: 'hand', seat: dealer });
  ev(s, { kind: 'blind', seat: s.sbSeat, amount: put(s, s.sbSeat, blinds.sb) });
  ev(s, { kind: 'blind', seat: s.bbSeat, amount: put(s, s.bbSeat, blinds.bb) });
  s.currentBet = Math.max(...s.bets);
  for (let k = 0; k < 2; k++) {
    let i = dealer;
    for (let c = 0; c < n; c++) {
      i = nextSeat(s, i, live);
      if (s.hole[i].length === k) s.hole[i].push(s.deck.pop()!);
    }
  }
  s.toAct = nextSeat(s, s.bbSeat, (i) => canAct(s, i));
  if (s.toAct < 0 || roundDone(s)) advance(s);
  return s;
}

const canAct = (s: PKState, i: number) =>
  s.inHand[i] && !s.folded[i] && !s.allIn[i];
const liveSeats = (s: PKState) =>
  s.inHand.map((x, i) => (x && !s.folded[i] ? i : -1)).filter((i) => i >= 0);

function roundDone(s: PKState): boolean {
  const actors = s.inHand.map((_, i) => i).filter((i) => canAct(s, i));
  if (actors.length === 0) return true;
  if (actors.length === 1 && s.bets[actors[0]] >= s.currentBet) {
    // một người còn quyền hành động: xong nếu không ai khác còn phải đáp lại
    return (
      s.acted[actors[0]] ||
      liveSeats(s).every((i) => i === actors[0] || s.allIn[i])
    );
  }
  return actors.every((i) => s.acted[i] && s.bets[i] === s.currentBet);
}

/** Quyền hành động hợp lệ của ghế đang tới lượt */
export interface Legal {
  canCheck: boolean;
  /** Số chip phải bỏ thêm để theo (0 = không cần) */
  toCall: number;
  /** null = không được tố */
  raise: { min: number; max: number } | null;
}

export function legal(s: PKState, seat = s.toAct): Legal | null {
  if (s.done || seat !== s.toAct || seat < 0) return null;
  const toCall = Math.max(0, s.currentBet - s.bets[seat]);
  const max = s.bets[seat] + s.stacks[seat];
  const othersCanRespond = liveSeats(s).some((i) => i !== seat && !s.allIn[i]);
  const mayRaise = !s.acted[seat] && othersCanRespond && max > s.currentBet;
  const min = Math.min(max, s.currentBet + s.minRaise);
  return {
    canCheck: toCall === 0,
    toCall: Math.min(toCall, s.stacks[seat]),
    raise: mayRaise ? { min, max } : null,
  };
}

export function act(state: PKState, seat: number, a: PKAction): ActResult {
  if (state.done) return { ok: false, error: 'DONE' };
  if (seat !== state.toAct) return { ok: false, error: 'NOT_YOUR_TURN' };
  const lg = legal(state, seat)!;
  const s = clone(state);
  switch (a.kind) {
    case 'fold':
      s.folded[seat] = true;
      ev(s, { kind: 'fold', seat });
      break;
    case 'check':
      if (!lg.canCheck) return { ok: false, error: 'CANNOT_CHECK' };
      ev(s, { kind: 'check', seat });
      break;
    case 'call': {
      if (lg.toCall === 0) return { ok: false, error: 'NOTHING_TO_CALL' };
      const x = put(s, seat, lg.toCall);
      ev(s, { kind: s.allIn[seat] ? 'allin' : 'call', seat, amount: x });
      break;
    }
    case 'raise': {
      if (!lg.raise) return { ok: false, error: 'CANNOT_RAISE' };
      const to = Math.floor(Number(a.to));
      if (!Number.isFinite(to) || to <= s.currentBet || to > lg.raise.max)
        return { ok: false, error: 'BAD_RAISE' };
      if (to < lg.raise.min && to !== lg.raise.max)
        return { ok: false, error: 'RAISE_TOO_SMALL' };
      const wasBet = s.currentBet === 0;
      put(s, seat, to - s.bets[seat]);
      const size = to - s.currentBet;
      if (size >= s.minRaise) {
        // tố đủ: mở lại quyền hành động cho mọi người
        s.minRaise = size;
        s.acted = s.acted.map(() => false);
      }
      s.currentBet = to;
      ev(s, {
        kind: s.allIn[seat] ? 'allin' : wasBet ? 'bet' : 'raise',
        seat,
        amount: to,
      });
      break;
    }
    default:
      return { ok: false, error: 'BAD_RAISE' };
  }
  s.acted[seat] = true;
  if (liveSeats(s).length === 1) {
    finish(s, false);
    return { ok: true, state: s };
  }
  if (roundDone(s)) advance(s);
  else
    s.toAct = nextSeat(
      s,
      seat,
      (i) => canAct(s, i) && (!s.acted[i] || s.bets[i] < s.currentBet),
    );
  return { ok: true, state: s };
}

/** Hết vòng cược: sang đường kế (hoặc chia nốt bài khi mọi người đã tất tay) */
function advance(s: PKState) {
  for (;;) {
    if (liveSeats(s).length === 1) return finish(s, false);
    s.bets = s.bets.map(() => 0);
    s.currentBet = 0;
    s.minRaise = s.blinds.bb;
    s.acted = s.acted.map(() => false);
    if (s.street === 'river') return finish(s, true);
    s.deck.pop(); // đốt 1 lá
    const k = s.street === 'preflop' ? 3 : 1;
    for (let i = 0; i < k; i++) s.board.push(s.deck.pop()!);
    s.street =
      s.street === 'preflop' ? 'flop' : s.street === 'flop' ? 'turn' : 'river';
    ev(s, { kind: 'street', street: s.street, cards: s.board.slice() });
    const actors = s.inHand.map((_, i) => i).filter((i) => canAct(s, i));
    if (actors.length >= 2) {
      s.toAct = nextSeat(s, s.dealer, (i) => canAct(s, i));
      return;
    }
    // ≤ 1 người còn chip để cược: chia nốt bài rồi lật
  }
}

/** Các pot (chính + phụ) theo số chip mỗi người đã bỏ vào */
export function buildPots(
  s: Pick<PKState, 'contrib' | 'folded' | 'inHand'>,
): { amount: number; eligible: number[] }[] {
  const levels = [...new Set(s.contrib.filter((x) => x > 0))].sort(
    (a, b) => a - b,
  );
  const out: { amount: number; eligible: number[] }[] = [];
  let prev = 0;
  for (const L of levels) {
    const amount = s.contrib.reduce(
      (sum, c) => sum + Math.max(0, Math.min(c, L) - prev),
      0,
    );
    const eligible = s.contrib
      .map((c, i) => (c >= L && s.inHand[i] && !s.folded[i] ? i : -1))
      .filter((i) => i >= 0);
    prev = L;
    const last = out[out.length - 1];
    if (
      !eligible.length ||
      (last && last.eligible.join() === eligible.join())
    ) {
      if (last) last.amount += amount;
      else out.push({ amount, eligible });
    } else out.push({ amount, eligible });
  }
  return out.filter((p) => p.amount > 0);
}

function finish(s: PKState, showdown: boolean) {
  s.street = 'showdown';
  s.toAct = -1;
  s.done = true;
  const live = liveSeats(s);
  const hands = new Array<string | null>(s.n).fill(null);
  const values = new Map<number, HandValue>();
  if (showdown) {
    while (s.board.length < 5) s.board.push(s.deck.pop()!);
    for (const i of live) {
      const v = bestHand([...s.hole[i], ...s.board]);
      values.set(i, v);
      hands[i] = handName(v);
      s.revealed[i] = true;
      ev(s, {
        kind: 'show',
        seat: i,
        cards: s.hole[i].slice(),
        hand: hands[i],
      });
    }
  }
  const pots: PKPot[] = buildPots(s).map((p) => {
    let winners = p.eligible;
    if (showdown && p.eligible.length > 1) {
      const top = Math.max(...p.eligible.map((i) => values.get(i)!.score));
      winners = p.eligible.filter((i) => values.get(i)!.score === top);
    }
    if (!winners.length) winners = live.slice(0, 1);
    // chia đều, chip lẻ cho người gần bên trái nút chia nhất
    const order = winners
      .slice()
      .sort(
        (a, b) =>
          ((a - s.dealer - 1 + s.n) % s.n) - ((b - s.dealer - 1 + s.n) % s.n),
      );
    const share = Math.floor(p.amount / winners.length);
    let rest = p.amount - share * winners.length;
    for (const w of order) {
      s.stacks[w] += share + (rest > 0 ? 1 : 0);
      rest -= 1;
    }
    return {
      amount: p.amount,
      eligible: p.eligible,
      winners: order,
      hand: showdown && p.eligible.length > 1 ? hands[order[0]] : null,
    };
  });
  s.bets = s.bets.map(() => 0);
  const main = pots[0];
  const winningCards =
    showdown && main ? values.get(main.winners[0])!.best : [];
  s.result = {
    pots,
    showdown,
    hands,
    winningCards,
    net: s.stacks.map((x, i) => x - s.startStacks[i]),
  };
  for (const p of pots)
    for (const w of p.winners)
      ev(s, {
        kind: 'win',
        seat: w,
        amount: Math.floor(p.amount / p.winners.length),
        hand: p.hand ?? undefined,
      });
}

export const potTotal = (s: Pick<PKState, 'contrib'>) =>
  s.contrib.reduce((a, b) => a + b, 0);

// ------------------------------------------------------------------ góc nhìn từng người

export interface PKView {
  n: number;
  mySeat: number;
  handNo: number;
  blinds: Blinds;
  stacks: number[];
  bets: number[];
  pot: number;
  /** Lá tẩy mình thấy được theo ghế (của mình, hoặc người đã lật) */
  hole: (number[] | null)[];
  /** Ghế còn bài trên tay (để vẽ lưng bài) */
  holding: boolean[];
  board: number[];
  inHand: boolean[];
  folded: boolean[];
  allIn: boolean[];
  dealer: number;
  sbSeat: number;
  bbSeat: number;
  street: Street;
  toAct: number;
  currentBet: number;
  done: boolean;
  legal: Legal | null;
  result: PKResult | null;
  /** Tay bài hiện tại của mình (khi đã có flop) */
  myHand: string | null;
  events: PKEvent[];
}

export function viewOf(s: PKState, seat: number): PKView {
  const mine = seat >= 0 && seat < s.n;
  return {
    n: s.n,
    mySeat: mine ? seat : -1,
    handNo: s.handNo,
    blinds: { ...s.blinds },
    stacks: s.stacks.slice(),
    bets: s.bets.slice(),
    pot: potTotal(s),
    hole: s.hole.map((h, i) =>
      (mine && i === seat) || s.revealed[i] ? h.slice() : null,
    ),
    holding: s.hole.map((h, i) => h.length > 0 && s.inHand[i] && !s.folded[i]),
    board: s.board.slice(),
    inHand: s.inHand.slice(),
    folded: s.folded.slice(),
    allIn: s.allIn.slice(),
    dealer: s.dealer,
    sbSeat: s.sbSeat,
    bbSeat: s.bbSeat,
    street: s.street,
    toAct: s.toAct,
    currentBet: s.currentBet,
    done: s.done,
    legal: mine ? legal(s, seat) : null,
    result: s.result,
    myHand:
      mine && s.hole[seat].length && s.board.length >= 3 && s.inHand[seat]
        ? handName(bestHand([...s.hole[seat], ...s.board]))
        : null,
    events: s.events.slice(-40),
  };
}
