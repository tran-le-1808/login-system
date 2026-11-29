/**
 * PHÁO TẾT — game bài rút may rủi (thuần TypeScript, dùng chung cho trình duyệt và server).
 *
 * Bộ 53 lá: 4 Pháo Đùng, 6 Cắt Ngòi, 4 Can, 5 Né, 3 Đùn, 4 Lì Xì, 3 Xáo, 4 Bói
 * và 5 loại lá sưu tầm (Bánh Chưng, Mứt Tết, Dưa Hấu, Hoa Mai, Câu Đối) mỗi loại 4 lá.
 *
 * Chia bài: mỗi người 1 Cắt Ngòi + 6 lá thường. Trộn vào chồng bốc (số người − 1) Pháo Đùng
 * và số Cắt Ngòi còn lại (2–3 người: tối đa 2 lá). Pháo / Cắt Ngòi thừa cất vào hộp.
 *
 * Lượt: đánh bao nhiêu lá chức năng / bộ sưu tầm cũng được, rồi bốc 1 lá để hết lượt.
 * Bốc trúng Pháo Đùng: có Cắt Ngòi thì gỡ và tự giấu pháo lại vào chồng bốc (chọn vị trí);
 * không có thì nổ, bị loại. Còn một người là thắng.
 *
 * Mỗi lá / bộ vừa đánh mở "thời gian can" (REACT_MS): ai còn sống có Can đều được can.
 * Can chồng lên Can thì đảo lại. Hết thời gian mới thực hiện tác dụng.
 *
 *  - Né: hết một lượt, không phải bốc.
 *  - Đùn: hết lượt, không bốc; người kế phải đi (số lượt còn lại của mình + 1) lượt.
 *  - Lì Xì: chọn một người, người đó tự chọn một lá đưa cho mình.
 *  - Xáo: trộn chồng bốc.  - Bói: xem riêng 3 lá trên cùng.
 *  - Đôi (2 lá giống nhau): rút ngẫu nhiên 1 lá của người được chọn.
 *  - Ba (3 lá giống nhau): gọi tên một loại lá, người được chọn có thì phải đưa 1 lá.
 *  - Năm lá sưu tầm khác nhau: chọn 1 lá trong chồng bài đã đánh.
 */

export const KINDS = [
  'phao',
  'ngoi',
  'can',
  'ne',
  'dun',
  'lixi',
  'xao',
  'boi',
  'banhchung',
  'mut',
  'duahau',
  'hoamai',
  'caudoi',
] as const;
export type Kind = (typeof KINDS)[number];

export const KIND_COUNT: Record<Kind, number> = {
  phao: 4,
  ngoi: 6,
  can: 4,
  ne: 5,
  dun: 3,
  lixi: 4,
  xao: 3,
  boi: 4,
  banhchung: 4,
  mut: 4,
  duahau: 4,
  hoamai: 4,
  caudoi: 4,
};

export type KindGroup = 'bomb' | 'defuse' | 'react' | 'action' | 'set';
export const KIND_INFO: Record<
  Kind,
  { name: string; group: KindGroup; text: string }
> = {
  phao: {
    name: 'Pháo Đùng',
    group: 'bomb',
    text: 'Bốc trúng mà không có Cắt Ngòi là nổ, bị loại.',
  },
  ngoi: {
    name: 'Cắt Ngòi',
    group: 'defuse',
    text: 'Tự dùng khi bốc trúng Pháo Đùng: gỡ pháo rồi giấu lại vào chồng bốc.',
  },
  can: {
    name: 'Can',
    group: 'react',
    text: 'Huỷ lá / bộ vừa đánh. Đánh được bất cứ lúc nào trong thời gian can.',
  },
  ne: { name: 'Né', group: 'action', text: 'Hết một lượt mà không phải bốc.' },
  dun: {
    name: 'Đùn',
    group: 'action',
    text: 'Hết lượt, không bốc. Người kế phải đi thêm lượt.',
  },
  lixi: {
    name: 'Lì Xì',
    group: 'action',
    text: 'Chọn một người — họ phải lì xì cho bạn một lá tuỳ họ chọn.',
  },
  xao: { name: 'Xáo', group: 'action', text: 'Trộn lại chồng bốc.' },
  boi: {
    name: 'Bói',
    group: 'action',
    text: 'Xem riêng 3 lá trên cùng của chồng bốc.',
  },
  banhchung: {
    name: 'Bánh Chưng',
    group: 'set',
    text: 'Lá sưu tầm: ghép đôi, ba hoặc bộ năm.',
  },
  mut: {
    name: 'Mứt Tết',
    group: 'set',
    text: 'Lá sưu tầm: ghép đôi, ba hoặc bộ năm.',
  },
  duahau: {
    name: 'Dưa Hấu',
    group: 'set',
    text: 'Lá sưu tầm: ghép đôi, ba hoặc bộ năm.',
  },
  hoamai: {
    name: 'Hoa Mai',
    group: 'set',
    text: 'Lá sưu tầm: ghép đôi, ba hoặc bộ năm.',
  },
  caudoi: {
    name: 'Câu Đối',
    group: 'set',
    text: 'Lá sưu tầm: ghép đôi, ba hoặc bộ năm.',
  },
};

/** Bảng lá theo id */
export const CARDS: Kind[] = KINDS.flatMap((k) =>
  new Array<Kind>(KIND_COUNT[k]).fill(k),
);
export const TOTAL_CARDS = CARDS.length;
export const kindOf = (id: number): Kind => CARDS[id];
export const SET_KINDS: Kind[] = KINDS.filter(
  (k) => KIND_INFO[k].group === 'set',
);
export const isSet = (id: number) => KIND_INFO[kindOf(id)].group === 'set';

/** Thời gian can (ms) — mỗi lần có người Can thì tính lại từ đầu */
export const REACT_MS = 3500;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;

export type PlayKind =
  | 'ne'
  | 'dun'
  | 'lixi'
  | 'xao'
  | 'boi'
  | 'pair'
  | 'triple'
  | 'five';
export const PLAY_LABEL: Record<PlayKind, string> = {
  ne: 'Né',
  dun: 'Đùn',
  lixi: 'Lì Xì',
  xao: 'Xáo',
  boi: 'Bói',
  pair: 'Đôi',
  triple: 'Ba',
  five: 'Bộ năm',
};
export const needsTarget = (p: PlayKind | null) =>
  p === 'lixi' || p === 'pair' || p === 'triple';
export const needsName = (p: PlayKind | null) => p === 'triple';
/** Loại lá được gọi tên khi đánh bộ ba */
export const NAMEABLE: Kind[] = KINDS.filter((k) => k !== 'phao');

export interface PTPending {
  kind: PlayKind;
  seat: number;
  cards: number[];
  target: number | null;
  named: Kind | null;
  /** true = đang bị can (đảo mỗi lần có Can) */
  cancelled: boolean;
  /** Các ghế đã Can, theo thứ tự */
  cans: number[];
}

export type PTAsk =
  | { kind: 'give'; seat: number; to: number }
  | { kind: 'pick'; seat: number }
  | { kind: 'hide'; seat: number; card: number };

export type PTPhase = 'play' | 'react' | 'ask' | 'over';

export type PTEventKind =
  | 'deal'
  | 'play'
  | 'can'
  | 'nullified'
  | 'peek'
  | 'shuffle'
  | 'skip'
  | 'attack'
  | 'steal'
  | 'give'
  | 'take'
  | 'miss'
  | 'pick'
  | 'draw'
  | 'explode'
  | 'defuse'
  | 'hide'
  | 'out'
  | 'win'
  | 'nothing';

export interface PTEvent {
  id: number;
  seat: number;
  kind: PTEventKind;
  target?: number;
  cards?: number[];
  card?: number;
  named?: Kind;
  turns?: number;
  depth?: number;
  play?: PlayKind;
}

export interface PTState {
  n: number;
  hands: number[][];
  /** Chồng bốc (lá trên cùng ở CUỐI mảng) */
  pile: number[];
  /** Chồng đã đánh (lá mới nhất ở cuối) — ai cũng xem được */
  discard: number[];
  /** Lá không dùng trong ván (Pháo / Cắt Ngòi thừa) */
  box: number[];
  alive: boolean[];
  turn: number;
  /** Số lượt người đang đi còn phải đi (kể cả lượt này) */
  turns: number;
  phase: PTPhase;
  pending: PTPending | null;
  ask: PTAsk | null;
  /** Mỗi ghế biết gì về chồng bốc: known[ghế][độ sâu] (0 = trên cùng) */
  known: (number | null)[][];
  winner: number | null;
  events: PTEvent[];
  evId: number;
  /** Tăng mỗi lần mở / kéo dài thời gian can */
  reactId: number;
}

export type PTError =
  | 'GAME_OVER'
  | 'NOT_YOUR_TURN'
  | 'WRONG_PHASE'
  | 'NOT_IN_HAND'
  | 'BAD_COMBO'
  | 'NEED_TARGET'
  | 'BAD_TARGET'
  | 'NEED_NAME'
  | 'NO_CAN'
  | 'BAD_DEPTH'
  | 'BAD_CARD'
  | 'ELIMINATED';
export const PT_ERROR_VI: Record<PTError, string> = {
  GAME_OVER: 'Ván đã kết thúc',
  NOT_YOUR_TURN: 'Chưa tới lượt của bạn',
  WRONG_PHASE: 'Không làm được lúc này',
  NOT_IN_HAND: 'Bạn không có lá này',
  BAD_COMBO: 'Các lá này không đánh cùng nhau được',
  NEED_TARGET: 'Hãy chọn một người',
  BAD_TARGET: 'Không chọn người này được',
  NEED_NAME: 'Hãy gọi tên một loại lá',
  NO_CAN: 'Bạn không có lá Can',
  BAD_DEPTH: 'Vị trí giấu pháo không hợp lệ',
  BAD_CARD: 'Không chọn lá này được',
  ELIMINATED: 'Bạn đã bị loại',
};

export type ActResult =
  | { ok: true; state: PTState }
  | { ok: false; error: PTError };
const fail = (error: PTError): ActResult => ({ ok: false, error });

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

const ORDER = new Map(KINDS.map((k, i) => [k, i]));
export function sortHand(h: readonly number[]): number[] {
  return h
    .slice()
    .sort((a, b) => ORDER.get(kindOf(a))! - ORDER.get(kindOf(b))! || a - b);
}

/** Phân loại các lá đánh cùng lúc (null = không hợp lệ) */
export function classify(cards: readonly number[]): PlayKind | null {
  if (!cards.length || new Set(cards).size !== cards.length) return null;
  if (cards.some((c) => !Number.isInteger(c) || c < 0 || c >= TOTAL_CARDS))
    return null;
  const ks = cards.map(kindOf);
  if (ks.includes('phao')) return null;
  if (cards.length === 1) {
    const k = ks[0];
    return k === 'ne' ||
      k === 'dun' ||
      k === 'lixi' ||
      k === 'xao' ||
      k === 'boi'
      ? k
      : null;
  }
  const same = ks.every((k) => k === ks[0]);
  if (cards.length === 2 && same) return 'pair';
  if (cards.length === 3 && same) return 'triple';
  if (
    cards.length === 5 &&
    new Set(ks).size === 5 &&
    ks.every((k) => KIND_INFO[k].group === 'set')
  )
    return 'five';
  return null;
}

export const aliveCount = (s: PTState) => s.alive.filter(Boolean).length;
/** Số Pháo Đùng đang nằm trong chồng bốc (ai cũng suy ra được) */
export const bombsInPile = (s: PTState) => aliveCount(s) - 1;

export function nextAlive(s: PTState, from: number): number {
  for (let k = 1; k <= s.n; k++) {
    const i = (from + k) % s.n;
    if (s.alive[i]) return i;
  }
  return from;
}

/** Ghế đang phải hành động (null khi đang chờ hết thời gian can / ván đã xong) */
export function actor(s: PTState): number | null {
  if (s.phase === 'play') return s.turn;
  if (s.phase === 'ask' && s.ask) return s.ask.seat;
  return null;
}

export function deal(
  n: number,
  starter = 0,
  rng: () => number = Math.random,
): PTState {
  if (!Number.isInteger(n) || n < MIN_PLAYERS || n > MAX_PLAYERS)
    throw new Error(`Pháo Tết cần ${MIN_PLAYERS}–${MAX_PLAYERS} người`);
  const ids = CARDS.map((_, i) => i);
  const bombs = ids.filter((i) => kindOf(i) === 'phao');
  const defuses = shuffled(
    ids.filter((i) => kindOf(i) === 'ngoi'),
    rng,
  );
  const rest = shuffled(
    ids.filter((i) => kindOf(i) !== 'phao' && kindOf(i) !== 'ngoi'),
    rng,
  );
  const hands: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    hands[i].push(defuses.pop()!);
    for (let k = 0; k < 6; k++) hands[i].push(rest.pop()!);
  }
  const extra = n <= 3 ? Math.min(2, defuses.length) : defuses.length;
  const pile = shuffled(
    [...rest, ...defuses.splice(0, extra), ...bombs.splice(0, n - 1)],
    rng,
  );
  const s0 = starter % n;
  return {
    n,
    hands: hands.map(sortHand),
    pile,
    discard: [],
    box: [...defuses, ...bombs],
    alive: new Array<boolean>(n).fill(true),
    turn: s0,
    turns: 1,
    phase: 'play',
    pending: null,
    ask: null,
    known: Array.from({ length: n }, () => []),
    winner: null,
    events: [{ id: 1, seat: s0, kind: 'deal' }],
    evId: 1,
    reactId: 0,
  };
}

function clone(s: PTState): PTState {
  return {
    ...s,
    hands: s.hands.map((h) => h.slice()),
    pile: s.pile.slice(),
    discard: s.discard.slice(),
    box: s.box.slice(),
    alive: s.alive.slice(),
    pending: s.pending
      ? {
          ...s.pending,
          cards: s.pending.cards.slice(),
          cans: s.pending.cans.slice(),
        }
      : null,
    ask: s.ask ? { ...s.ask } : null,
    known: s.known.map((k) => k.slice()),
    events: s.events.slice(-60),
  };
}

function ev(s: PTState, e: Omit<PTEvent, 'id'>) {
  s.evId += 1;
  s.events.push({ id: s.evId, ...e });
  if (s.events.length > 60) s.events.splice(0, s.events.length - 60);
}

function takeFrom(s: PTState, seat: number, card: number) {
  s.hands[seat] = s.hands[seat].filter((c) => c !== card);
}
function giveTo(s: PTState, seat: number, card: number) {
  s.hands[seat] = sortHand([...s.hands[seat], card]);
}

function endTurn(s: PTState) {
  s.turns -= 1;
  if (s.turns <= 0) {
    s.turn = nextAlive(s, s.turn);
    s.turns = 1;
  }
}

function seatOk(s: PTState, seat: number) {
  return Number.isInteger(seat) && seat >= 0 && seat < s.n;
}

/** Đánh 1 lá chức năng hoặc một bộ sưu tầm (mở thời gian can) */
export function playCards(
  state: PTState,
  seat: number,
  cards: readonly number[],
  opts: { target?: number | null; named?: Kind | null } = {},
): ActResult {
  if (state.phase === 'over') return fail('GAME_OVER');
  if (!seatOk(state, seat) || !state.alive[seat]) return fail('ELIMINATED');
  if (state.phase !== 'play') return fail('WRONG_PHASE');
  if (seat !== state.turn) return fail('NOT_YOUR_TURN');
  if (!cards.every((c) => state.hands[seat].includes(c)))
    return fail('NOT_IN_HAND');
  const kind = classify(cards);
  if (!kind) return fail('BAD_COMBO');
  let target: number | null = null;
  if (needsTarget(kind)) {
    if (opts.target === undefined || opts.target === null)
      return fail('NEED_TARGET');
    const t = Number(opts.target);
    if (
      !seatOk(state, t) ||
      t === seat ||
      !state.alive[t] ||
      state.hands[t].length === 0
    )
      return fail('BAD_TARGET');
    target = t;
  }
  let named: Kind | null = null;
  if (needsName(kind)) {
    if (!opts.named || !NAMEABLE.includes(opts.named)) return fail('NEED_NAME');
    named = opts.named;
  }
  const s = clone(state);
  for (const c of cards) takeFrom(s, seat, c);
  s.discard.push(...cards);
  s.pending = {
    kind,
    seat,
    cards: cards.slice(),
    target,
    named,
    cancelled: false,
    cans: [],
  };
  s.phase = 'react';
  s.reactId += 1;
  ev(s, {
    seat,
    kind: 'play',
    cards: cards.slice(),
    play: kind,
    target: target ?? undefined,
    named: named ?? undefined,
  });
  return { ok: true, state: s };
}

/** Ghế có thể Can lúc này không */
export const canCan = (s: PTState, seat: number) =>
  s.phase === 'react' &&
  seatOk(s, seat) &&
  s.alive[seat] &&
  s.hands[seat].some((c) => kindOf(c) === 'can');

export function playCan(state: PTState, seat: number): ActResult {
  if (state.phase === 'over') return fail('GAME_OVER');
  if (!seatOk(state, seat) || !state.alive[seat]) return fail('ELIMINATED');
  if (state.phase !== 'react' || !state.pending) return fail('WRONG_PHASE');
  const card = state.hands[seat].find((c) => kindOf(c) === 'can');
  if (card === undefined) return fail('NO_CAN');
  const s = clone(state);
  takeFrom(s, seat, card);
  s.discard.push(card);
  const p = s.pending!;
  p.cancelled = !p.cancelled;
  p.cans.push(seat);
  s.reactId += 1;
  ev(s, { seat, kind: 'can', card, target: p.seat, play: p.kind });
  return { ok: true, state: s };
}

/** Hết thời gian can: thực hiện tác dụng (nếu không bị can) */
export function resolve(
  state: PTState,
  rng: () => number = Math.random,
): ActResult {
  if (state.phase === 'over') return fail('GAME_OVER');
  if (state.phase !== 'react' || !state.pending) return fail('WRONG_PHASE');
  const s = clone(state);
  const p = s.pending!;
  s.pending = null;
  s.phase = 'play';
  if (p.cancelled) {
    ev(s, { seat: p.seat, kind: 'nullified', play: p.kind });
    return { ok: true, state: s };
  }
  switch (p.kind) {
    case 'ne':
      ev(s, { seat: p.seat, kind: 'skip' });
      endTurn(s);
      break;
    case 'dun': {
      const turns = s.turns + 1;
      s.turn = nextAlive(s, s.turn);
      s.turns = turns;
      ev(s, { seat: p.seat, kind: 'attack', target: s.turn, turns });
      break;
    }
    case 'xao':
      s.pile = shuffled(s.pile, rng);
      s.known = s.known.map(() => []);
      ev(s, { seat: p.seat, kind: 'shuffle' });
      break;
    case 'boi': {
      const top = s.pile.slice(-3).reverse();
      const k = s.known[p.seat];
      top.forEach((c, i) => (k[i] = c));
      ev(s, { seat: p.seat, kind: 'peek', cards: top });
      break;
    }
    case 'lixi':
      if (!s.hands[p.target!].length)
        ev(s, { seat: p.seat, kind: 'nothing', target: p.target! });
      else {
        s.phase = 'ask';
        s.ask = { kind: 'give', seat: p.target!, to: p.seat };
      }
      break;
    case 'pair': {
      const h = s.hands[p.target!];
      if (!h.length)
        ev(s, { seat: p.seat, kind: 'nothing', target: p.target! });
      else {
        const card = h[Math.floor(rng() * h.length)];
        takeFrom(s, p.target!, card);
        giveTo(s, p.seat, card);
        ev(s, { seat: p.seat, kind: 'steal', target: p.target!, card });
      }
      break;
    }
    case 'triple': {
      const card = s.hands[p.target!].find((c) => kindOf(c) === p.named);
      if (card === undefined)
        ev(s, {
          seat: p.seat,
          kind: 'miss',
          target: p.target!,
          named: p.named!,
        });
      else {
        takeFrom(s, p.target!, card);
        giveTo(s, p.seat, card);
        ev(s, {
          seat: p.seat,
          kind: 'take',
          target: p.target!,
          card,
          named: p.named!,
        });
      }
      break;
    }
    case 'five':
      if (!pickable(s).length) ev(s, { seat: p.seat, kind: 'nothing' });
      else {
        s.phase = 'ask';
        s.ask = { kind: 'pick', seat: p.seat };
      }
      break;
  }
  return { ok: true, state: s };
}

/** Lá trong chồng đã đánh có thể nhặt bằng bộ năm (không nhặt Pháo) */
export const pickable = (s: PTState) =>
  s.discard.filter((c) => kindOf(c) !== 'phao');

/** Bị Lì Xì: tự chọn một lá đưa cho người đánh */
export function give(state: PTState, seat: number, card: number): ActResult {
  if (state.phase === 'over') return fail('GAME_OVER');
  if (state.phase !== 'ask' || state.ask?.kind !== 'give')
    return fail('WRONG_PHASE');
  if (state.ask.seat !== seat) return fail('NOT_YOUR_TURN');
  if (!state.hands[seat].includes(card)) return fail('NOT_IN_HAND');
  const s = clone(state);
  const to = (s.ask as { to: number }).to;
  takeFrom(s, seat, card);
  giveTo(s, to, card);
  s.ask = null;
  s.phase = 'play';
  ev(s, { seat, kind: 'give', target: to, card });
  return { ok: true, state: s };
}

/** Bộ năm: chọn 1 lá trong chồng đã đánh */
export function pickDiscard(
  state: PTState,
  seat: number,
  card: number,
): ActResult {
  if (state.phase === 'over') return fail('GAME_OVER');
  if (state.phase !== 'ask' || state.ask?.kind !== 'pick')
    return fail('WRONG_PHASE');
  if (state.ask.seat !== seat) return fail('NOT_YOUR_TURN');
  if (!pickable(state).includes(card)) return fail('BAD_CARD');
  const s = clone(state);
  s.discard = s.discard.filter((c) => c !== card);
  giveTo(s, seat, card);
  s.ask = null;
  s.phase = 'play';
  ev(s, { seat, kind: 'pick', card });
  return { ok: true, state: s };
}

/** Bốc 1 lá để hết lượt */
export function draw(state: PTState, seat: number): ActResult {
  if (state.phase === 'over') return fail('GAME_OVER');
  if (!seatOk(state, seat) || !state.alive[seat]) return fail('ELIMINATED');
  if (state.phase !== 'play') return fail('WRONG_PHASE');
  if (seat !== state.turn) return fail('NOT_YOUR_TURN');
  const s = clone(state);
  const card = s.pile.pop()!;
  s.known = s.known.map((k) => k.slice(1));
  if (kindOf(card) !== 'phao') {
    giveTo(s, seat, card);
    ev(s, { seat, kind: 'draw', card });
    endTurn(s);
    return { ok: true, state: s };
  }
  ev(s, { seat, kind: 'explode', card });
  const ngoi = s.hands[seat].find((c) => kindOf(c) === 'ngoi');
  if (ngoi !== undefined) {
    takeFrom(s, seat, ngoi);
    s.discard.push(ngoi);
    s.phase = 'ask';
    s.ask = { kind: 'hide', seat, card };
    ev(s, { seat, kind: 'defuse', card: ngoi });
    return { ok: true, state: s };
  }
  // nổ: bị loại, bài trên tay ra chồng đã đánh
  s.alive[seat] = false;
  s.discard.push(...s.hands[seat], card);
  s.hands[seat] = [];
  ev(s, { seat, kind: 'out' });
  if (aliveCount(s) <= 1) {
    s.phase = 'over';
    s.winner = s.alive.indexOf(true);
    ev(s, { seat: s.winner, kind: 'win' });
    return { ok: true, state: s };
  }
  s.turn = nextAlive(s, seat);
  s.turns = 1;
  return { ok: true, state: s };
}

/** Giấu Pháo Đùng vừa gỡ: depth 0 = trên cùng … pile.length = dưới cùng */
export function hide(state: PTState, seat: number, depth: number): ActResult {
  if (state.phase === 'over') return fail('GAME_OVER');
  if (state.phase !== 'ask' || state.ask?.kind !== 'hide')
    return fail('WRONG_PHASE');
  if (state.ask.seat !== seat) return fail('NOT_YOUR_TURN');
  if (!Number.isInteger(depth) || depth < 0 || depth > state.pile.length)
    return fail('BAD_DEPTH');
  const s = clone(state);
  const card = (s.ask as { card: number }).card;
  s.pile.splice(s.pile.length - depth, 0, card);
  s.known = s.known.map((k, i) => {
    const out = k.slice();
    if (out.length > depth) out.splice(depth, 0, null);
    if (i === seat) {
      while (out.length < depth) out.push(null);
      out[depth] = card;
    }
    return out;
  });
  s.ask = null;
  s.phase = 'play';
  ev(s, { seat, kind: 'hide', depth });
  endTurn(s);
  return { ok: true, state: s };
}

// ------------------------------------------------------------------ góc nhìn từng người

export interface PTView {
  n: number;
  mySeat: number;
  hand: number[];
  counts: number[];
  alive: boolean[];
  pileCount: number;
  bombs: number;
  discard: number[];
  turn: number;
  turns: number;
  phase: PTPhase;
  pending: PTPending | null;
  ask: PTAsk | null;
  /** Những gì mình biết về chồng bốc (độ sâu 0 = trên cùng) */
  known: (number | null)[];
  canCan: boolean;
  winner: number | null;
  events: PTEvent[];
  reactId: number;
}

/** Ẩn thông tin riêng của người khác trong một sự kiện */
export function maskEvent(e: PTEvent, seat: number): PTEvent {
  const involved = e.seat === seat || e.target === seat;
  if (
    (e.kind === 'steal' || e.kind === 'give' || e.kind === 'take') &&
    !involved
  )
    return { ...e, card: undefined };
  if (e.kind === 'peek' && e.seat !== seat) return { ...e, cards: undefined };
  if (e.kind === 'draw' && e.seat !== seat) return { ...e, card: undefined };
  if (e.kind === 'hide' && e.seat !== seat) return { ...e, depth: undefined };
  return e;
}

/** Trạng thái người ở ghế `seat` được thấy (seat = -1: người xem) */
export function viewOf(s: PTState, seat: number, eventCount = 40): PTView {
  const mine = seat >= 0 && seat < s.n;
  return {
    n: s.n,
    mySeat: mine ? seat : -1,
    hand: mine ? s.hands[seat].slice() : [],
    counts: s.hands.map((h) => h.length),
    alive: s.alive.slice(),
    pileCount: s.pile.length,
    bombs: bombsInPile(s),
    discard: s.discard.slice(),
    turn: s.turn,
    turns: s.turns,
    phase: s.phase,
    pending: s.pending
      ? {
          ...s.pending,
          cards: s.pending.cards.slice(),
          cans: s.pending.cans.slice(),
        }
      : null,
    ask: s.ask ? { ...s.ask } : null,
    known: mine ? s.known[seat].slice(0, 6) : [],
    canCan: mine && canCan(s, seat),
    winner: s.winner,
    events: s.events.slice(-eventCount).map((e) => maskEvent(e, seat)),
    reactId: s.reactId,
  };
}
