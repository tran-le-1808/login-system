/**
 * ĐUỔI HÌNH BẮT CHỮ — cả phòng cùng nhìn một dãy hình (emoji) và gõ đáp án: từ chơi chữ,
 * con vật, đồ vật, thành ngữ, tục ngữ… Gợi ý mở dần theo thời gian (chữ cái đầu, rồi lời gợi ý).
 * Đoán đúng càng sớm càng nhiều điểm, người đầu tiên được thưởng thêm.
 * Đoán sai thì cả phòng thấy (cho vui); đoán gần đúng thì chỉ báo "gần đúng" để không lộ đáp án.
 */
import { DH_PUZZLES } from '../data/duoihinh-puzzles';
import { normalize, plain } from '../shared/viet';
import type {
  BaseState,
  EngineCtx,
  EngineResult,
  PartyEngine,
  PartyPlayer,
} from '../party.types';

export const DH_COUNTS = [8, 12, 16];
export const DH_SECONDS = [30, 45, 60];
const READY_MS = 3500;
const REVEAL_MS = 5000;
/** mở chữ cái đầu mỗi tiếng / mở lời gợi ý + chữ cuối, tính theo phần thời gian đã trôi */
const HINT1_AT = 0.4;
const HINT2_AT = 0.7;
const BASE = 300;
const SPEED = 700;
const FIRST_BONUS = [150, 75, 30];
const GUESS_GAP_MS = 600;
const MAX_GUESS = 40;
const FEED_MAX = 40;

export interface DHSettings {
  count: number;
  seconds: number;
}

export interface DHPuzzle {
  cat: string;
  tiles: string[];
  /** đáp án chính (có dấu) — hiện khi lộ đáp án */
  answer: string;
  /** các cách viết được chấp nhận, đã bỏ dấu & khoảng trắng */
  accept: string[];
  hint: string;
}

export interface DHPlayer {
  userId: string;
  name: string;
  score: number;
  correct: number;
  spectator: boolean;
  left: boolean;
}

export interface DHFeed {
  id: number;
  userId: string;
  /** null khi gần đúng (giấu chữ để không lộ đáp án) */
  text: string | null;
  kind: 'wrong' | 'close' | 'right';
  gain?: number;
}

export interface DHState extends BaseState {
  settings: DHSettings;
  players: DHPlayer[];
  puzzles: DHPuzzle[];
  idx: number;
  phase: 'ready' | 'question' | 'reveal' | 'over';
  phaseUntil: number;
  qStart: number;
  /** ai đã đoán đúng câu hiện tại: userId -> điểm nhận */
  solved: Record<string, number>;
  /** thứ tự đoán đúng */
  order: string[];
  feed: DHFeed[];
  feedSeq: number;
  lastGuess: Record<string, number>;
  /** mức gợi ý đã mở cho câu hiện tại (0–2) */
  shown: number;
}

function shuffle<T>(arr: readonly T[], rng: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** "Ô tô" -> "oto": bỏ dấu, bỏ khoảng trắng để so đáp án */
export function squash(text: string) {
  return plain(text).replace(/\s+/g, '');
}

export function toPuzzle([cat, tiles, answers, hint]: readonly [
  string,
  string,
  string,
  string,
]): DHPuzzle {
  const list = answers.split('|').map((a) => a.trim());
  return {
    cat,
    tiles: tiles.split(/\s+/).filter(Boolean),
    answer: list[0],
    accept: [...new Set(list.map(squash))],
    hint,
  };
}

/**
 * Lời gợi ý hiện khi đang đoán: chỉ phần nghĩa sau dấu "=" (phần trước giải thích từng hình,
 * để dành lúc lộ đáp án).
 */
export function liveHint(hint: string) {
  const i = hint.lastIndexOf('=');
  return i >= 0 ? hint.slice(i + 1).trim() : hint;
}

/** Chọn `n` câu ngẫu nhiên, không trùng; trộn đều các loại */
export function pickPuzzles(n: number, rng: () => number): DHPuzzle[] {
  return shuffle(DH_PUZZLES, rng).slice(0, n).map(toPuzzle);
}

/** Khoảng cách sửa chữ (Levenshtein) — để báo "gần đúng" */
export function editDistance(a: string, b: string) {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(
        prev[j] + 1,
        prev[j - 1] + 1,
        diag + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diag = tmp;
    }
  }
  return prev[b.length];
}

export type GuessResult = 'right' | 'close' | 'wrong';

/** So một câu đoán với đáp án */
export function judge(guess: string, p: DHPuzzle): GuessResult {
  const g = squash(guess);
  if (!g) return 'wrong';
  if (p.accept.includes(g)) return 'right';
  for (const a of p.accept) {
    const d = editDistance(g, a);
    if (d <= (a.length >= 8 ? 2 : 1)) return 'close';
    // đã đúng một đoạn dài của đáp án (vd. 3/5 tiếng đầu của thành ngữ)
    if (g.length >= 4 && a.includes(g) && g.length >= a.length * 0.5)
      return 'close';
  }
  return 'wrong';
}

/** Điểm khi đoán đúng: còn càng nhiều thời gian càng cao, thêm thưởng người đúng sớm */
export function points(frac: number, rank: number) {
  const f = Math.max(0, Math.min(1, frac));
  return Math.round(BASE + SPEED * f) + (FIRST_BONUS[rank] ?? 0);
}

/** Mức gợi ý theo thời gian đã trôi: 0 chưa có, 1 chữ đầu, 2 thêm lời gợi ý */
export function hintLevel(s: DHState, now: number) {
  if (s.phase !== 'question') return 2;
  const total = s.settings.seconds * 1000;
  const f = (now - s.qStart) / total;
  return f >= HINT2_AT ? 2 : f >= HINT1_AT ? 1 : 0;
}

/**
 * Ô chữ của đáp án: mỗi tiếng một mảng ký tự, ký tự chưa mở là "".
 * Mức 1: chữ cái đầu mỗi tiếng; mức 2: thêm chữ cái cuối (tiếng dài từ 3 chữ).
 */
export function mask(answer: string, level: number, full: boolean) {
  return normalize(answer)
    .split(' ')
    .map((syl) => {
      const chars = [...syl];
      return chars.map((ch, i) => {
        if (full) return ch;
        if (level >= 1 && i === 0) return ch;
        if (level >= 2 && chars.length >= 3 && i === chars.length - 1)
          return ch;
        return '';
      });
    });
}

const active = (s: DHState) => s.players.filter((p) => !p.spectator && !p.left);

function allSolved(s: DHState, c: EngineCtx) {
  const need = active(s).filter((p) => c.connected.has(p.userId));
  return need.length > 0 && need.every((p) => s.solved[p.userId] !== undefined);
}

function pushFeed(s: DHState, f: Omit<DHFeed, 'id'>) {
  s.feedSeq += 1;
  s.feed.push({ id: s.feedSeq, ...f });
  if (s.feed.length > FEED_MAX) s.feed.splice(0, s.feed.length - FEED_MAX);
}

function askNext(s: DHState, c: EngineCtx) {
  s.idx += 1;
  if (s.idx >= s.puzzles.length) {
    s.phase = 'over';
    s.over = true;
    const top = s.players
      .filter((p) => !p.spectator)
      .sort((a, b) => b.score - a.score)[0];
    s.log.push(
      top
        ? `🏆 ${top.name} bắt chữ giỏi nhất với ${top.score.toLocaleString('vi-VN')} điểm!`
        : '🏁 Hết ván!',
    );
    return;
  }
  s.phase = 'question';
  s.qStart = c.now;
  s.phaseUntil = c.now + s.settings.seconds * 1000;
  s.solved = {};
  s.order = [];
  s.feed = [];
  s.shown = 0;
}

function reveal(s: DHState, c: EngineCtx) {
  const p = s.puzzles[s.idx];
  s.phase = 'reveal';
  s.phaseUntil = c.now + REVEAL_MS;
  s.log.push(
    s.order.length
      ? `💡 Đáp án: “${p.answer}” — ${s.order.length} người bắt được chữ.`
      : `💡 Đáp án: “${p.answer}” — chưa ai đoán ra!`,
  );
}

export const duoihinhEngine: PartyEngine<DHState, DHSettings> = {
  minPlayers: 2,
  maxPlayers: 12,
  defaults: { count: 12, seconds: 45 },

  sanitize(p, base) {
    return {
      count: DH_COUNTS.includes(Number(p.count)) ? Number(p.count) : base.count,
      seconds: DH_SECONDS.includes(Number(p.seconds))
        ? Number(p.seconds)
        : base.seconds,
    };
  },

  start(players: PartyPlayer[], st, c) {
    return {
      log: ['🖼️ Ván mới! Nhìn hình, đoán chữ — gõ đáp án vào ô bên dưới.'],
      over: false,
      names: Object.fromEntries(players.map((p) => [p.userId, p.name])),
      settings: { count: st.count, seconds: st.seconds },
      players: players.map((p) => ({
        userId: p.userId,
        name: p.name,
        score: 0,
        correct: 0,
        spectator: false,
        left: false,
      })),
      puzzles: pickPuzzles(st.count, c.rng),
      idx: -1,
      phase: 'ready',
      phaseUntil: c.now + READY_MS,
      qStart: 0,
      solved: {},
      order: [],
      feed: [],
      feedSeq: 0,
      lastGuess: {},
      shown: 0,
    };
  },

  act(s, userId, type, payload, c): EngineResult {
    if (type !== 'guess') return { error: 'Hành động không hợp lệ' };
    const me = s.players.find((p) => p.userId === userId);
    if (!me || me.spectator) return { error: 'Bạn đang xem, chờ ván sau nhé' };
    if (s.phase !== 'question') return { error: 'Chưa tới lúc đoán' };
    if (s.solved[userId] !== undefined)
      return { error: 'Bạn đã bắt được chữ rồi, chờ mọi người nhé' };
    const raw = (payload as { text?: unknown })?.text;
    const text =
      typeof raw === 'string' ? normalize(raw).slice(0, MAX_GUESS) : '';
    if (!text) return { error: 'Gõ đáp án trước đã' };
    if (c.now - (s.lastGuess[userId] ?? 0) < GUESS_GAP_MS)
      return { error: 'Đoán chậm lại một chút' };
    s.lastGuess[userId] = c.now;

    const q = s.puzzles[s.idx];
    const result = judge(text, q);
    if (result === 'right') {
      const total = s.settings.seconds * 1000;
      const gain = points((s.phaseUntil - c.now) / total, s.order.length);
      s.solved[userId] = gain;
      s.order.push(userId);
      me.score += gain;
      me.correct += 1;
      pushFeed(s, { userId, text: null, kind: 'right', gain });
      if (allSolved(s, c)) reveal(s, c);
    } else {
      pushFeed(s, {
        userId,
        text: result === 'close' ? null : text,
        kind: result,
      });
    }
    return { data: { result } };
  },

  /** Chặn lộ đáp án trong khung chat khi câu đang diễn ra */
  filterChat(s, _userId, text) {
    if (s.over || s.phase !== 'question') return null;
    const q = s.puzzles[s.idx];
    const t = squash(text);
    if (!t) return null;
    const leak = q.accept.some(
      (a) => t.includes(a) || (t.length >= 4 && judge(text, q) !== 'wrong'),
    );
    return leak
      ? 'Suỵt! Đừng lộ đáp án trong chat — gõ vào ô đoán nhé 🤫'
      : null;
  },

  tick(s, c) {
    if (s.over) return;
    if (!active(s).length) {
      s.phase = 'over';
      s.over = true;
      return;
    }
    if (s.phase === 'ready' && c.now >= s.phaseUntil) return askNext(s, c);
    if (s.phase === 'question' && (c.now >= s.phaseUntil || allSolved(s, c)))
      return reveal(s, c);
    if (s.phase === 'question')
      s.shown = Math.max(s.shown, hintLevel(s, c.now));
    if (s.phase === 'reveal' && c.now >= s.phaseUntil) return askNext(s, c);
  },

  deadline(s) {
    if (s.over) return null;
    // hẹn thêm các mốc mở gợi ý để cả phòng nhận ô chữ mới đúng lúc
    if (s.phase === 'question' && s.shown < 2) {
      const f = s.shown === 0 ? HINT1_AT : HINT2_AT;
      const at = s.qStart + Math.ceil(s.settings.seconds * 1000 * f);
      return Math.min(at, s.phaseUntil);
    }
    return s.phaseUntil;
  },

  join(s, p) {
    s.names[p.userId] = p.name;
    const old = s.players.find((x) => x.userId === p.userId);
    if (old) {
      old.left = false;
      return;
    }
    s.players.push({
      userId: p.userId,
      name: p.name,
      score: 0,
      correct: 0,
      spectator: true,
      left: false,
    });
  },

  leave(s, userId, c) {
    const p = s.players.find((x) => x.userId === userId);
    if (!p) return;
    p.left = true;
    duoihinhEngine.tick(s, c);
  },

  view(s, userId, c) {
    const q = s.idx >= 0 && s.idx < s.puzzles.length ? s.puzzles[s.idx] : null;
    const showAnswer = s.phase === 'reveal' || s.phase === 'over';
    const mine = s.solved[userId] !== undefined;
    const level = Math.max(s.shown, hintLevel(s, c.now));
    const me = s.players.find((p) => p.userId === userId);
    return {
      phase: s.phase,
      phaseUntil: s.phaseUntil,
      qStart: s.qStart,
      seconds: s.settings.seconds,
      hintAt: [HINT1_AT, HINT2_AT],
      index: s.idx,
      total: s.puzzles.length,
      puzzle:
        q && s.phase !== 'ready'
          ? {
              cat: q.cat,
              tiles: q.tiles,
              mask: mask(q.answer, level, showAnswer || mine),
              hint:
                showAnswer || mine
                  ? q.hint
                  : level >= 2
                    ? liveHint(q.hint)
                    : null,
              answer: showAnswer || mine ? q.answer : null,
            }
          : null,
      hintLevel: level,
      myGain: s.solved[userId] ?? null,
      order: s.order,
      feed: s.feed,
      me: me ? { spectator: me.spectator } : null,
      players: s.players
        .filter((p) => !p.spectator || !p.left)
        .map((p) => ({
          userId: p.userId,
          name: p.name,
          score: p.score,
          correct: p.correct,
          spectator: p.spectator,
          left: p.left,
          connected: c.connected.has(p.userId),
          solved: s.solved[p.userId] !== undefined,
          gain: s.solved[p.userId] ?? 0,
        })),
    };
  },
};
