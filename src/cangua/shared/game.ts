/**
 * CỜ CÁ NGỰA — luật phổ biến ở Việt Nam (thuần TypeScript, dùng chung cho trình duyệt và server).
 *
 * Bàn 15 × 15 hình chữ thập. Đường đi chung 56 ô (mỗi màu 14 ô), mỗi màu có chuồng ở góc và
 * đường về đích 6 bậc (1–6) ở giữa cánh của mình.
 *  - Lắc 2 xúc xắc. Mỗi mặt dùng riêng một lần: chia cho 2 ngựa, hoặc 1 ngựa đi liền 2 bước
 *    (đi mặt này rồi mặt kia, bước nào cũng phải hợp lệ).
 *  - Ra quân: dùng mặt 6 (tuỳ chọn: mặt 1 hoặc 6) để đưa 1 ngựa từ chuồng ra ô xuất phát.
 *  - Lắc ra đôi (2 mặt bằng nhau) được lắc thêm lượt.
 *  - Đi đúng số chấm, KHÔNG được nhảy qua bất kỳ quân nào trên đường đi.
 *  - Đi đúng vào ô có ngựa đối thủ: "đá" ngựa đó về chuồng. Không được đứng chồng lên ngựa nhà.
 *  - Phải dừng đúng ở cửa chuồng (ô trước ô xuất phát của mình). Từ cửa, lắc k thì lên bậc k
 *    (các bậc dưới phải trống). Trong chuồng chỉ lên được bậc kế tiếp khi lắc đúng số của bậc đó.
 *  - Thắng: 4 ngựa đứng ở 4 bậc cao nhất (3, 4, 5, 6).
 */

export const TRACK = 56;
export const PER_COLOR = 14;
export const HORSES = 4;
export const HOME_STEPS = 6;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

export const COLOR_NAME = ['Đỏ', 'Xanh dương', 'Vàng', 'Xanh lá'];

/** Vị trí ngựa: STABLE = trong chuồng; 0..55 = ô trên đường chung; HOME + k = bậc k (1..6) */
export const STABLE = -1;
export const HOME = 100;
export const isHome = (p: number) => p > HOME;
export const homeStep = (p: number) => p - HOME;

export const startOf = (color: number) => color * PER_COLOR;
export const gateOf = (color: number) => (startOf(color) + TRACK - 1) % TRACK;
/** Số bước đã đi tính từ ô xuất phát (0..55), hoặc -1 nếu không ở trên đường */
export const progressOf = (color: number, p: number) =>
  p >= 0 && p < TRACK ? (p - startOf(color) + TRACK) % TRACK : -1;
const cellAt = (color: number, progress: number) =>
  (startOf(color) + progress) % TRACK;

// ------------------------------------------------------------------ toạ độ bàn (lưới 15 × 15, [hàng, cột])

/** Toạ độ 56 ô đường chung, theo chiều kim đồng hồ, bắt đầu ô xuất phát của màu 0 */
export const TRACK_CELLS: [number, number][] = (() => {
  const out: [number, number][] = [];
  const seg = (cells: [number, number][]) => out.push(...cells);
  const range = (a: number, b: number) =>
    a <= b
      ? Array.from({ length: b - a + 1 }, (_, i) => a + i)
      : Array.from({ length: a - b + 1 }, (_, i) => a - i);
  seg(range(0, 5).map((c) => [6, c]));
  seg([[6, 6]]);
  seg(range(5, 0).map((r) => [r, 6]));
  seg([[0, 7]]);
  seg(range(0, 5).map((r) => [r, 8]));
  seg([[6, 8]]);
  seg(range(9, 14).map((c) => [6, c]));
  seg([[7, 14]]);
  seg(range(14, 9).map((c) => [8, c]));
  seg([[8, 8]]);
  seg(range(9, 14).map((r) => [r, 8]));
  seg([[14, 7]]);
  seg(range(14, 9).map((r) => [r, 6]));
  seg([[8, 6]]);
  seg(range(5, 0).map((c) => [8, c]));
  seg([[7, 0]]);
  return out;
})();

/** Toạ độ bậc 1..6 đường về đích của từng màu (index 0 = bậc 1) */
export const HOME_CELLS: [number, number][][] = [
  [1, 2, 3, 4, 5, 6].map((c) => [7, c] as [number, number]),
  [1, 2, 3, 4, 5, 6].map((r) => [r, 7] as [number, number]),
  [13, 12, 11, 10, 9, 8].map((c) => [7, c] as [number, number]),
  [13, 12, 11, 10, 9, 8].map((r) => [r, 7] as [number, number]),
];

/** Góc chuồng của từng màu: [hàng, cột] tâm chuồng */
export const STABLE_CENTER: [number, number][] = [
  [2.5, 2.5],
  [2.5, 11.5],
  [11.5, 11.5],
  [11.5, 2.5],
];

// ------------------------------------------------------------------ trạng thái

export interface CGSettings {
  /** Lắc 1 cũng được ra quân */
  oneOrSix: boolean;
}

export type CGPhase = 'roll' | 'move' | 'over';

export interface CGMove {
  horse: number;
  /** Mặt xúc xắc dùng cho nước này */
  die: number;
  from: number;
  to: number;
  /** Ngựa bị đá (nếu có) */
  kick: { seat: number; horse: number } | null;
}

export type CGEventKind =
  | 'start'
  | 'roll'
  | 'move'
  | 'kick'
  | 'enter'
  | 'up'
  | 'out'
  | 'pass'
  | 'again'
  | 'win';
export interface CGEvent {
  id: number;
  kind: CGEventKind;
  seat: number;
  /** move: mặt đã dùng */
  dice?: number;
  /** roll: hai mặt vừa lắc */
  pair?: [number, number];
  horse?: number;
  from?: number;
  to?: number;
  target?: number;
  targetHorse?: number;
}

export interface CGState {
  n: number;
  /** Màu của từng ghế */
  colors: number[];
  /** Vị trí 4 ngựa của từng ghế */
  horses: number[][];
  turn: number;
  phase: CGPhase;
  /** Hai mặt vừa lắc */
  dice: [number, number] | null;
  /** Mặt chưa dùng trong lượt */
  left: number[];
  moves: CGMove[];
  winner: number | null;
  settings: CGSettings;
  events: CGEvent[];
  evId: number;
  /** Đếm lượt lắc (để vẽ lại xúc xắc) */
  rolls: number;
}

export type CGError =
  | 'OVER'
  | 'NOT_YOUR_TURN'
  | 'MUST_ROLL'
  | 'MUST_MOVE'
  | 'BAD_MOVE';
export const CG_ERROR_VI: Record<CGError, string> = {
  OVER: 'Ván đã kết thúc',
  NOT_YOUR_TURN: 'Chưa tới lượt của bạn',
  MUST_ROLL: 'Hãy lắc xúc xắc trước',
  MUST_MOVE: 'Hãy chọn ngựa để đi',
  BAD_MOVE: 'Ngựa này không đi được',
};
export type ActResult =
  | { ok: true; state: CGState }
  | { ok: false; error: CGError };

/** Màu cho n người: 2 người ngồi đối diện */
export const colorsFor = (n: number) =>
  n === 2 ? [0, 2] : n === 3 ? [0, 1, 2] : [0, 1, 2, 3];

export function newGame(
  n: number,
  settings: CGSettings = { oneOrSix: true },
  starter = 0,
): CGState {
  if (!Number.isInteger(n) || n < MIN_PLAYERS || n > MAX_PLAYERS)
    throw new Error(`Cờ cá ngựa cần ${MIN_PLAYERS}–${MAX_PLAYERS} người`);
  return {
    n,
    colors: colorsFor(n),
    horses: Array.from({ length: n }, () =>
      new Array<number>(HORSES).fill(STABLE),
    ),
    turn: starter % n,
    phase: 'roll',
    dice: null,
    left: [],
    moves: [],
    winner: null,
    settings: { ...settings },
    events: [{ id: 1, kind: 'start', seat: starter % n }],
    evId: 1,
    rolls: 0,
  };
}

function clone(s: CGState): CGState {
  return {
    ...s,
    horses: s.horses.map((h) => h.slice()),
    dice: s.dice ? [s.dice[0], s.dice[1]] : null,
    left: s.left.slice(),
    moves: s.moves.map((m) => ({ ...m, kick: m.kick && { ...m.kick } })),
    events: s.events.slice(-60),
    settings: { ...s.settings },
  };
}

function ev(s: CGState, e: Omit<CGEvent, 'id'>) {
  s.evId += 1;
  s.events.push({ id: s.evId, ...e });
  if (s.events.length > 60) s.events.splice(0, s.events.length - 60);
}

/** Ai đang đứng ở ô đường chung `cell` */
function occupant(
  s: CGState,
  cell: number,
): { seat: number; horse: number } | null {
  for (let seat = 0; seat < s.n; seat++) {
    const h = s.horses[seat].indexOf(cell);
    if (h >= 0) return { seat, horse: h };
  }
  return null;
}

/** Các nước đi hợp lệ của ghế với số chấm `d` */
export function legalMoves(s: CGState, seat: number, d: number): CGMove[] {
  const color = s.colors[seat];
  const mine = s.horses[seat];
  const out: CGMove[] = [];
  const seenStable = { done: false };
  mine.forEach((p, horse) => {
    if (p === STABLE) {
      if (seenStable.done) return; // ngựa trong chuồng như nhau: chỉ cần một nước
      if (!(d === 6 || (d === 1 && s.settings.oneOrSix))) return;
      const to = startOf(color);
      const occ = occupant(s, to);
      if (occ && occ.seat === seat) return;
      seenStable.done = true;
      out.push({ horse, die: d, from: p, to, kick: occ });
      return;
    }
    if (isHome(p)) {
      const k = homeStep(p);
      if (d === k + 1 && k + 1 <= HOME_STEPS && !mine.includes(HOME + k + 1))
        out.push({ horse, die: d, from: p, to: HOME + k + 1, kick: null });
      return;
    }
    const prog = progressOf(color, p);
    if (prog === TRACK - 1) {
      // đứng ở cửa chuồng: lên bậc d, các bậc dưới phải trống
      if (
        d <= HOME_STEPS &&
        Array.from({ length: d }, (_, i) => HOME + i + 1).every(
          (x) => !mine.includes(x),
        )
      )
        out.push({ horse, die: d, from: p, to: HOME + d, kick: null });
      return;
    }
    const target = prog + d;
    if (target > TRACK - 1) return; // phải dừng đúng cửa chuồng
    for (let k = 1; k < d; k++)
      if (occupant(s, cellAt(color, prog + k))) return; // bị cản
    const to = cellAt(color, target);
    const occ = occupant(s, to);
    if (occ && occ.seat === seat) return;
    out.push({ horse, die: d, from: p, to, kick: occ });
  });
  return out;
}

/** Nước đi được với các mặt còn lại (mỗi giá trị mặt xét một lần) */
export function movesFor(
  s: CGState,
  seat: number,
  left: readonly number[],
): CGMove[] {
  return [...new Set(left)].flatMap((d) => legalMoves(s, seat, d));
}

/** 4 vùng tổng điểm của bảng tích lực (giống Cờ tỷ phú) */
export const DICE_ZONES: number[][] = [
  [2, 3, 4],
  [5, 6, 7],
  [8, 9],
  [10, 11, 12],
];

/**
 * Lắc 2 xúc xắc. Có chọn vùng (thả tay đúng vùng trên thanh lực): 50% ra tổng trong vùng đó, 3 vùng còn lại
 * mỗi vùng ~16,6%; trong vùng chọn tổng ngẫu nhiên đều, rồi chọn cặp mặt ngẫu nhiên cho tổng đó.
 * Không chọn vùng (null): 2 xúc xắc công bằng.
 */
export function rollPair(
  zone: number | null,
  rng: () => number = Math.random,
): [number, number] {
  if (zone === null || !DICE_ZONES[zone])
    return [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
  const weights = DICE_ZONES.map((_, i) => (i === zone ? 0.5 : 0.5 / 3));
  let r = rng();
  let pickZone = DICE_ZONES.length - 1;
  for (let i = 0; i < weights.length; i++) {
    if (r < weights[i]) {
      pickZone = i;
      break;
    }
    r -= weights[i];
  }
  const totals = DICE_ZONES[pickZone];
  const total = totals[Math.floor(rng() * totals.length)];
  const pairs: [number, number][] = [];
  for (let a = 1; a <= 6; a++)
    if (total - a >= 1 && total - a <= 6) pairs.push([a, total - a]);
  return pairs[Math.floor(rng() * pairs.length)];
}

/** Lắc 2 xúc xắc (zone: vùng trên thanh lực, null = công bằng; forced: ép kết quả khi test) */
export function roll(
  state: CGState,
  seat: number,
  rng: () => number = Math.random,
  zone: number | null = null,
  forced?: [number, number],
): ActResult {
  if (state.phase === 'over') return { ok: false, error: 'OVER' };
  if (seat !== state.turn) return { ok: false, error: 'NOT_YOUR_TURN' };
  if (state.phase !== 'roll') return { ok: false, error: 'MUST_MOVE' };
  const s = clone(state);
  const pair = forced ?? rollPair(zone, rng);
  s.dice = [pair[0], pair[1]];
  s.left = [pair[0], pair[1]];
  s.rolls += 1;
  ev(s, { kind: 'roll', seat, pair: [pair[0], pair[1]] });
  s.moves = movesFor(s, seat, s.left);
  if (s.moves.length) s.phase = 'move';
  else endTurn(s, seat, true);
  return { ok: true, state: s };
}

/** Hết mặt để dùng (hoặc không còn nước đi): lắc đôi thì lắc tiếp, không thì sang người kế */
function endTurn(s: CGState, seat: number, nothing = false) {
  s.moves = [];
  s.left = [];
  s.phase = 'roll';
  if (nothing) ev(s, { kind: 'pass', seat });
  if (s.dice && s.dice[0] === s.dice[1]) {
    ev(s, { kind: 'again', seat });
    return;
  }
  s.turn = (seat + 1) % s.n;
}

/** Đi ngựa `horse` bằng mặt `die` (bỏ trống: mặt lớn nhất mà ngựa đó đi được) */
export function move(
  state: CGState,
  seat: number,
  horse: number,
  die?: number,
): ActResult {
  if (state.phase === 'over') return { ok: false, error: 'OVER' };
  if (seat !== state.turn) return { ok: false, error: 'NOT_YOUR_TURN' };
  if (state.phase !== 'move') return { ok: false, error: 'MUST_ROLL' };
  const opts = state.moves.filter(
    (x) => x.horse === horse && (die === undefined || x.die === die),
  );
  const m = opts.sort((a, b) => b.die - a.die)[0];
  if (!m) return { ok: false, error: 'BAD_MOVE' };
  const s = clone(state);
  s.horses[seat][horse] = m.to;
  if (m.kick) {
    s.horses[m.kick.seat][m.kick.horse] = STABLE;
  }
  const kind =
    m.from === STABLE
      ? 'out'
      : isHome(m.to) && !isHome(m.from)
        ? 'enter'
        : isHome(m.to)
          ? 'up'
          : 'move';
  ev(s, { kind, seat, horse, from: m.from, to: m.to, dice: m.die });
  if (m.kick)
    ev(s, {
      kind: 'kick',
      seat,
      horse,
      target: m.kick.seat,
      targetHorse: m.kick.horse,
      to: m.to,
    });
  if (hasWon(s, seat)) {
    s.phase = 'over';
    s.winner = seat;
    s.moves = [];
    s.left = [];
    ev(s, { kind: 'win', seat });
    return { ok: true, state: s };
  }
  // dùng xong một mặt: còn mặt kia thì đi tiếp (nếu có nước), không thì hết lượt
  s.left.splice(s.left.indexOf(m.die), 1);
  s.moves = movesFor(s, seat, s.left);
  if (s.moves.length) return { ok: true, state: s };
  endTurn(s, seat);
  return { ok: true, state: s };
}

export function hasWon(s: CGState, seat: number): boolean {
  const steps = s.horses[seat]
    .filter(isHome)
    .map(homeStep)
    .sort((a, b) => a - b);
  return steps.join() === '3,4,5,6';
}

/** Các ô (toạ độ lưới) một ngựa đi qua cho nước đi m — để vẽ hoạt cảnh nhảy từng ô */
export function pathOf(
  color: number,
  from: number,
  to: number,
): [number, number][] {
  if (from === STABLE) return [TRACK_CELLS[to]];
  if (isHome(from)) return [HOME_CELLS[color][homeStep(to) - 1]];
  const cells: [number, number][] = [];
  const p0 = progressOf(color, from);
  if (isHome(to)) {
    for (let k = 1; k <= homeStep(to); k++)
      cells.push(HOME_CELLS[color][k - 1]);
    return cells;
  }
  const p1 = progressOf(color, to);
  for (let p = p0 + 1; p <= p1; p++) cells.push(TRACK_CELLS[cellAt(color, p)]);
  return cells;
}

/** Tiến độ tổng của ghế (để xếp hạng / máy đánh giá): 0..(4 × 62) */
export function score(s: CGState, seat: number): number {
  const color = s.colors[seat];
  return s.horses[seat].reduce(
    (a, p) =>
      a +
      (p === STABLE
        ? 0
        : isHome(p)
          ? TRACK + homeStep(p)
          : progressOf(color, p) + 1),
    0,
  );
}

// ------------------------------------------------------------------ nhịp hoạt cảnh (dùng chung để máy / server chờ màn hình)

/** Thời gian lắc 2 xúc xắc ở giữa màn hình (lăn ~1,35 s + hiện số nút 1 s, giống Cờ tỷ phú) */
export const ROLL_ANIM_MS = 2400;
/** Mỗi bước nhảy của ngựa (ms) */
export const HOP_MS = 170;
/** Thời gian vẽ nước đi (nhảy từng ô + ngựa bị đá bay về chuồng) */
export function moveAnimMs(
  color: number,
  m: Pick<CGMove, 'from' | 'to' | 'kick'>,
): number {
  return pathOf(color, m.from, m.to).length * HOP_MS + (m.kick ? 700 : 0) + 250;
}
