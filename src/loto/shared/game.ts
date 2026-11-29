/**
 * LÔ TÔ — trò rao số dân gian (thuần TypeScript, dùng chung cho trình duyệt và server).
 *
 * Tờ dò 9 hàng × 9 cột: cột 1 là số 1–9, cột 2 là 10–19, … cột 9 là 80–90.
 * Mỗi hàng có đúng 5 số, mỗi cột có đúng 5 số (45 số / tờ), số trong cột xếp tăng dần từ trên xuống.
 * Người rao bốc lần lượt các số 1–90. Hàng ngang nào đủ 5 số đã rao là "Kinh!" — thắng ván.
 * Hàng còn thiếu 1 số là đang "chờ".
 * Kinh sai bị phạt: không được kinh trong PENALTY_CALLS số rao tiếp theo.
 * Kinh đúng đầu tiên mở thời gian "chốt" (CLOSE_MS): ai cũng kinh đúng trong lúc đó thì chia tiền.
 * Tiền cược: mỗi tờ đặt `bet` xu; người thắng chia nhau cả hũ.
 */

export const MAX_NUMBER = 90;
export const ROWS = 9;
export const COLS = 9;
export const PER_ROW = 5;
export const PENALTY_CALLS = 3;
export const CLOSE_MS = 3000;
export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 8;
export const MAX_TICKETS = 3;

/** Tờ dò: ticket[hàng][cột] = số hoặc null (ô trống) */
export type Ticket = (number | null)[][];

/** Cột của số: 1–9 → 0, 10–19 → 1, … 80–90 → 8 */
export const colOf = (n: number) => (n >= 90 ? 8 : Math.floor(n / 10));
const colRange = (c: number): number[] => {
  const lo = c === 0 ? 1 : c * 10;
  const hi = c === 8 ? 90 : c * 10 + 9;
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
};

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

/** Tạo một tờ dò: ma trận 0/1 (mỗi hàng 5, mỗi cột 5) rồi điền số tăng dần theo cột */
export function makeTicket(rng: () => number = Math.random): Ticket {
  // ma trận vòng (hàng r chiếm cột r..r+4) rồi xáo hàng / cột vẫn giữ tổng hàng = tổng cột = 5
  const rowPerm = shuffled(
    Array.from({ length: ROWS }, (_, i) => i),
    rng,
  );
  const colPerm = shuffled(
    Array.from({ length: COLS }, (_, i) => i),
    rng,
  );
  const filled: boolean[][] = Array.from({ length: ROWS }, () =>
    new Array<boolean>(COLS).fill(false),
  );
  for (let r = 0; r < ROWS; r++)
    for (let k = 0; k < PER_ROW; k++)
      filled[rowPerm[r]][colPerm[(r + k) % COLS]] = true;
  const t: Ticket = Array.from({ length: ROWS }, () =>
    new Array<number | null>(COLS).fill(null),
  );
  for (let c = 0; c < COLS; c++) {
    const nums = shuffled(colRange(c), rng)
      .slice(0, PER_ROW)
      .sort((a, b) => a - b);
    let k = 0;
    for (let r = 0; r < ROWS; r++) if (filled[r][c]) t[r][c] = nums[k++];
  }
  return t;
}

export const rowNumbers = (t: Ticket, r: number) =>
  t[r].filter((x): x is number => x !== null);

/** Các hàng đã đủ 5 số được rao */
export function completeRows(t: Ticket, called: ReadonlySet<number>): number[] {
  const out: number[] = [];
  for (let r = 0; r < ROWS; r++)
    if (rowNumbers(t, r).every((x) => called.has(x))) out.push(r);
  return out;
}

/** Số đang "chờ" (hàng còn thiếu đúng 1 số) */
export function waitingNumbers(
  t: Ticket,
  called: ReadonlySet<number>,
): number[] {
  const out = new Set<number>();
  for (let r = 0; r < ROWS; r++) {
    const miss = rowNumbers(t, r).filter((x) => !called.has(x));
    if (miss.length === 1) out.add(miss[0]);
  }
  return [...out].sort((a, b) => a - b);
}

export interface LTWin {
  seat: number;
  ticket: number;
  row: number;
}

export type LTPhase = 'playing' | 'closing' | 'over';

export type LTEventKind =
  | 'start'
  | 'call'
  | 'wait'
  | 'kinh'
  | 'false'
  | 'end'
  | 'empty';
export interface LTEvent {
  id: number;
  kind: LTEventKind;
  seat?: number;
  number?: number;
  ticket?: number;
  row?: number;
  /** Mã các câu giọng thu sẵn bên rao đã chọn cho sự kiện này (xem pace.ts) */
  voice?: string[];
}

export interface LTState {
  n: number;
  /** Tờ dò theo ghế */
  tickets: Ticket[][];
  /** Túi số chưa rao (rao từ cuối mảng) */
  bag: number[];
  /** Số đã rao theo thứ tự */
  called: number[];
  phase: LTPhase;
  winners: LTWin[];
  /** Ghế bị phạt kinh sai: chỉ được kinh lại khi called.length >= blocked[ghế] */
  blocked: number[];
  /** Ghế đang chờ (đã báo) — để người rao hô "có người chờ" một lần */
  waiting: boolean[];
  bet: number;
  /** Tiền mỗi ghế được / mất khi xong ván */
  payouts: number[] | null;
  events: LTEvent[];
  evId: number;
}

export type LTError =
  | 'OVER'
  | 'BLOCKED'
  | 'NO_LINE'
  | 'ALREADY'
  | 'NOT_CLOSING'
  | 'BAG_EMPTY'
  | 'BAD_SEAT';
export const LT_ERROR_VI: Record<LTError, string> = {
  OVER: 'Ván đã kết thúc',
  BLOCKED: 'Bạn đang bị phạt vì kinh sai',
  NO_LINE: 'Kinh sai! Chưa có hàng nào đủ 5 số',
  ALREADY: 'Bạn đã kinh rồi',
  NOT_CLOSING: 'Chưa có ai kinh',
  BAG_EMPTY: 'Đã rao hết số',
  BAD_SEAT: 'Người chơi không hợp lệ',
};

export type ActResult =
  | { ok: true; state: LTState }
  | { ok: false; error: LTError; state?: LTState };

function ev(s: LTState, e: Omit<LTEvent, 'id'>) {
  s.evId += 1;
  s.events.push({ id: s.evId, ...e });
  if (s.events.length > 60) s.events.splice(0, s.events.length - 60);
}

function clone(s: LTState): LTState {
  return {
    ...s,
    bag: s.bag.slice(),
    called: s.called.slice(),
    winners: s.winners.map((w) => ({ ...w })),
    blocked: s.blocked.slice(),
    waiting: s.waiting.slice(),
    payouts: s.payouts ? s.payouts.slice() : null,
    events: s.events
      .slice(-60)
      .map((e) => (e.voice ? { ...e, voice: e.voice.slice() } : e)),
  };
}

/** Chia tờ: ticketsPer[ghế] = số tờ (1..MAX_TICKETS) */
export function deal(
  ticketsPer: readonly number[],
  bet = 10,
  rng: () => number = Math.random,
): LTState {
  const n = ticketsPer.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS)
    throw new Error(`Lô tô cần ${MIN_PLAYERS}–${MAX_PLAYERS} người`);
  const per = ticketsPer.map((k) =>
    Math.max(1, Math.min(MAX_TICKETS, Math.floor(k) || 1)),
  );
  return {
    n,
    tickets: per.map((k) => Array.from({ length: k }, () => makeTicket(rng))),
    bag: shuffled(
      Array.from({ length: MAX_NUMBER }, (_, i) => i + 1),
      rng,
    ),
    called: [],
    phase: 'playing',
    winners: [],
    blocked: new Array<number>(n).fill(0),
    waiting: new Array<boolean>(n).fill(false),
    bet: Math.max(0, Math.floor(bet)),
    payouts: null,
    events: [{ id: 1, kind: 'start' }],
    evId: 1,
  };
}

/** Ghế có hàng nào đủ không: trả về { ticket, row } đầu tiên */
export function findLine(
  s: LTState,
  seat: number,
): { ticket: number; row: number } | null {
  const set = new Set(s.called);
  const ts = s.tickets[seat] ?? [];
  for (let t = 0; t < ts.length; t++) {
    const rows = completeRows(ts[t], set);
    if (rows.length) return { ticket: t, row: rows[0] };
  }
  return null;
}

/** Ghế có hàng đang chờ không */
export function isWaiting(s: LTState, seat: number): boolean {
  const set = new Set(s.called);
  return (s.tickets[seat] ?? []).some((t) => waitingNumbers(t, set).length > 0);
}

/** Rao số tiếp theo */
export function callNext(state: LTState): ActResult {
  if (state.phase !== 'playing') return { ok: false, error: 'OVER' };
  const s = clone(state);
  const x = s.bag.pop();
  if (x === undefined) {
    // hết số mà không ai kinh (chỉ xảy ra nếu mọi người quên kinh): ván hoà, trả lại tiền
    s.phase = 'over';
    s.payouts = new Array<number>(s.n).fill(0);
    ev(s, { kind: 'empty' });
    return { ok: true, state: s };
  }
  s.called.push(x);
  ev(s, { kind: 'call', number: x });
  for (let i = 0; i < s.n; i++) {
    const w = isWaiting(s, i) || findLine(s, i) !== null;
    if (w && !s.waiting[i]) ev(s, { kind: 'wait', seat: i });
    s.waiting[i] = w;
  }
  return { ok: true, state: s };
}

/** Hô "Kinh!": kiểm tra hàng đủ; sai thì bị phạt */
export function kinh(state: LTState, seat: number): ActResult {
  if (!Number.isInteger(seat) || seat < 0 || seat >= state.n)
    return { ok: false, error: 'BAD_SEAT' };
  if (state.phase === 'over') return { ok: false, error: 'OVER' };
  if (state.winners.some((w) => w.seat === seat))
    return { ok: false, error: 'ALREADY' };
  if (state.called.length < state.blocked[seat])
    return { ok: false, error: 'BLOCKED' };
  const line = findLine(state, seat);
  const s = clone(state);
  if (!line) {
    s.blocked[seat] = s.called.length + PENALTY_CALLS;
    ev(s, { kind: 'false', seat });
    return { ok: false, error: 'NO_LINE', state: s };
  }
  s.winners.push({ seat, ...line });
  if (s.phase === 'playing') s.phase = 'closing';
  ev(s, { kind: 'kinh', seat, ticket: line.ticket, row: line.row });
  return { ok: true, state: s };
}

/** Hết thời gian chốt: chia hũ cho người thắng */
export function close(state: LTState): ActResult {
  if (state.phase !== 'closing') return { ok: false, error: 'NOT_CLOSING' };
  const s = clone(state);
  s.phase = 'over';
  s.payouts = payoutsOf(s);
  ev(s, { kind: 'end' });
  return { ok: true, state: s };
}

/** Tiền mỗi ghế: ai cũng mất tiền cược theo số tờ; người thắng chia đều hũ (phần lẻ cho người kinh trước) */
export function payoutsOf(s: LTState): number[] {
  const stake = s.tickets.map((t) => t.length * s.bet);
  const pot = stake.reduce((a, b) => a + b, 0);
  const out = stake.map((x) => -x);
  const seats = [...new Set(s.winners.map((w) => w.seat))];
  if (!seats.length) return new Array<number>(s.n).fill(0);
  const share = Math.floor(pot / seats.length);
  seats.forEach(
    (seat, i) =>
      (out[seat] += share + (i === 0 ? pot - share * seats.length : 0)),
  );
  return out;
}

// ------------------------------------------------------------------ góc nhìn từng người

export interface LTView {
  n: number;
  mySeat: number;
  tickets: Ticket[];
  ticketCounts: number[];
  called: number[];
  remaining: number;
  phase: LTPhase;
  winners: LTWin[];
  /** Tờ của người thắng (để mọi người xem hàng kinh) */
  winTickets: Record<string, Ticket>;
  waiting: boolean[];
  /** Mình còn bị phạt thêm bao nhiêu số */
  blockedFor: number;
  bet: number;
  payouts: number[] | null;
  events: LTEvent[];
}

export function viewOf(s: LTState, seat: number): LTView {
  const mine = seat >= 0 && seat < s.n;
  const winTickets: Record<string, Ticket> = {};
  for (const w of s.winners)
    winTickets[`${w.seat}:${w.ticket}`] = s.tickets[w.seat][w.ticket];
  return {
    n: s.n,
    mySeat: mine ? seat : -1,
    tickets: mine ? s.tickets[seat] : [],
    ticketCounts: s.tickets.map((t) => t.length),
    called: s.called.slice(),
    remaining: s.bag.length,
    phase: s.phase,
    winners: s.winners.map((w) => ({ ...w })),
    winTickets,
    waiting: s.waiting.slice(),
    blockedFor: mine ? Math.max(0, s.blocked[seat] - s.called.length) : 0,
    bet: s.bet,
    payouts: s.payouts ? s.payouts.slice() : null,
    events: s.events.slice(-30),
  };
}

// ------------------------------------------------------------------ máy chơi

export type LTBotLevel = 'slow' | 'normal' | 'fast';
export const LT_BOT_LEVELS: Record<LTBotLevel, string> = {
  slow: 'Chậm tay',
  normal: 'Vừa',
  fast: 'Nhanh tay',
};
/** Máy thấy đủ hàng thì kinh sau khoảng thời gian này (ms) */
export const BOT_REACT_MS: Record<LTBotLevel, [number, number]> = {
  slow: [2600, 5000],
  normal: [1500, 3000],
  fast: [700, 1500],
};
export const botReactDelay = (
  level: LTBotLevel,
  rng: () => number = Math.random,
) => {
  const [a, b] = BOT_REACT_MS[level];
  return a + rng() * (b - a);
};

/** Tốc độ rao (ms giữa hai số) — đủ dài để đọc hết câu rao thu sẵn (Chậm: có câu mở đầu) */
export type LTSpeed = 'slow' | 'normal' | 'fast';
export const LT_SPEEDS: Record<LTSpeed, { label: string; ms: number }> = {
  slow: { label: 'Chậm (có hát)', ms: 9500 },
  normal: { label: 'Vừa', ms: 7000 },
  fast: { label: 'Nhanh', ms: 5000 },
};
