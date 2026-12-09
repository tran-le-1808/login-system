/**
 * ĐẤU TRÍ SIÊU TỐC — cả phòng trả lời cùng một câu hỏi 4 đáp án trong vài giây.
 * Đúng càng nhanh càng nhiều điểm, đúng liên tiếp được thưởng chuỗi.
 * Mỗi người có 2 quyền trợ giúp dùng một lần mỗi ván: "Loại 2" (bỏ 2 đáp án sai) và "Nhân đôi".
 */
import { DT_QUESTIONS } from '../data/dautri-questions';
import type {
  BaseState,
  EngineCtx,
  EngineResult,
  PartyEngine,
  PartyPlayer,
} from '../party.types';

export const DT_COUNTS = [10, 15, 20];
export const DT_SECONDS = [10, 15, 20];
const READY_MS = 3500;
const REVEAL_MS = 4500;
const BASE = 600;
const SPEED = 400;
const STREAK_STEP = 50;
const STREAK_MAX = 200;

export interface DTSettings {
  count: number;
  seconds: number;
}

export interface DTQuestion {
  cat: string;
  prompt: string;
  options: string[];
  correct: number;
}

export interface DTPlayer {
  userId: string;
  name: string;
  score: number;
  streak: number;
  correct: number;
  spectator: boolean;
  left: boolean;
  usedHalf: boolean;
  usedDouble: boolean;
}

export interface DTAnswer {
  choice: number;
  at: number;
  gain: number;
}

export interface DTState extends BaseState {
  settings: DTSettings;
  players: DTPlayer[];
  questions: DTQuestion[];
  idx: number;
  phase: 'ready' | 'question' | 'reveal' | 'over';
  phaseUntil: number;
  qStart: number;
  answers: Record<string, DTAnswer>;
  /** đáp án bị ẩn với từng người (quyền Loại 2) trong câu hiện tại */
  hidden: Record<string, number[]>;
  /** ai bật Nhân đôi cho câu hiện tại */
  doubled: string[];
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Chọn `n` câu ngẫu nhiên (không trùng), xáo đáp án */
export function pickQuestions(n: number, rng: () => number): DTQuestion[] {
  return shuffle(DT_QUESTIONS, rng)
    .slice(0, n)
    .map(([cat, prompt, right, ...wrong]) => {
      const options = shuffle([right, ...wrong], rng);
      return { cat, prompt, options, correct: options.indexOf(right) };
    });
}

/** Điểm cho một câu đúng: nhanh hơn thì nhiều hơn, cộng thưởng chuỗi, nhân đôi nếu bật */
export function points(frac: number, streak: number, doubled: boolean): number {
  const f = Math.max(0, Math.min(1, frac));
  const bonus = Math.min(STREAK_MAX, Math.max(0, streak - 1) * STREAK_STEP);
  const p = Math.round(BASE + SPEED * f) + bonus;
  return doubled ? p * 2 : p;
}

const active = (s: DTState) => s.players.filter((p) => !p.spectator && !p.left);

function askNext(s: DTState, c: EngineCtx) {
  s.idx += 1;
  if (s.idx >= s.questions.length) {
    s.phase = 'over';
    s.over = true;
    const top = active(s)
      .concat(s.players.filter((p) => p.left && !p.spectator))
      .sort((a, b) => b.score - a.score)[0];
    s.log.push(
      top
        ? `🏆 ${top.name} vô địch với ${top.score.toLocaleString('vi-VN')} điểm!`
        : '🏁 Hết ván!',
    );
    return;
  }
  s.phase = 'question';
  s.qStart = c.now;
  s.phaseUntil = c.now + s.settings.seconds * 1000;
  s.answers = {};
  s.hidden = {};
  s.doubled = [];
}

function reveal(s: DTState, c: EngineCtx) {
  const q = s.questions[s.idx];
  const total = s.settings.seconds * 1000;
  for (const p of active(s)) {
    const a = s.answers[p.userId];
    if (a && a.choice === q.correct) {
      p.streak += 1;
      p.correct += 1;
      a.gain = points(
        (s.phaseUntil - a.at) / total,
        p.streak,
        s.doubled.includes(p.userId),
      );
      p.score += a.gain;
    } else {
      p.streak = 0;
    }
  }
  s.phase = 'reveal';
  s.phaseUntil = c.now + REVEAL_MS;
}

/** Mọi người đang chơi & đang kết nối đã trả lời chưa */
function allAnswered(s: DTState, c: EngineCtx) {
  const need = active(s).filter((p) => c.connected.has(p.userId));
  return need.length > 0 && need.every((p) => s.answers[p.userId]);
}

export const dautriEngine: PartyEngine<DTState, DTSettings> = {
  minPlayers: 2,
  maxPlayers: 12,
  defaults: { count: 10, seconds: 15 },

  sanitize(p, base) {
    return {
      count: DT_COUNTS.includes(Number(p.count)) ? Number(p.count) : base.count,
      seconds: DT_SECONDS.includes(Number(p.seconds))
        ? Number(p.seconds)
        : base.seconds,
    };
  },

  start(players: PartyPlayer[], st, c) {
    const s: DTState = {
      log: ['🧠 Ván mới! Chuẩn bị — câu hỏi đầu tiên sắp hiện.'],
      over: false,
      names: Object.fromEntries(players.map((p) => [p.userId, p.name])),
      settings: { count: st.count, seconds: st.seconds },
      players: players.map((p) => ({
        userId: p.userId,
        name: p.name,
        score: 0,
        streak: 0,
        correct: 0,
        spectator: false,
        left: false,
        usedHalf: false,
        usedDouble: false,
      })),
      questions: pickQuestions(st.count, c.rng),
      idx: -1,
      phase: 'ready',
      phaseUntil: c.now + READY_MS,
      qStart: 0,
      answers: {},
      hidden: {},
      doubled: [],
    };
    return s;
  },

  act(s, userId, type, payload, c): EngineResult {
    const me = s.players.find((p) => p.userId === userId);
    if (!me || me.spectator) return { error: 'Bạn đang xem, chờ ván sau nhé' };
    if (s.phase !== 'question') return { error: 'Chưa tới lúc trả lời' };
    const q = s.questions[s.idx];
    if (type === 'answer') {
      if (s.answers[userId]) return { error: 'Bạn đã trả lời rồi' };
      const i = Number((payload as { index?: unknown })?.index);
      if (!Number.isInteger(i) || i < 0 || i >= q.options.length)
        return { error: 'Đáp án không hợp lệ' };
      if (s.hidden[userId]?.includes(i)) return { error: 'Đáp án đã bị loại' };
      s.answers[userId] = {
        choice: i,
        at: Math.min(c.now, s.phaseUntil),
        gain: 0,
      };
      if (allAnswered(s, c)) reveal(s, c);
      return {};
    }
    if (type === 'half') {
      if (me.usedHalf) return { error: 'Bạn đã dùng Loại 2 rồi' };
      if (s.answers[userId]) return { error: 'Bạn đã trả lời rồi' };
      const wrong = q.options.map((_, i) => i).filter((i) => i !== q.correct);
      s.hidden[userId] = shuffle(wrong, c.rng).slice(0, 2);
      me.usedHalf = true;
      return {};
    }
    if (type === 'double') {
      if (me.usedDouble) return { error: 'Bạn đã dùng Nhân đôi rồi' };
      if (s.answers[userId]) return { error: 'Bật Nhân đôi trước khi trả lời' };
      s.doubled.push(userId);
      me.usedDouble = true;
      return {};
    }
    return { error: 'Hành động không hợp lệ' };
  },

  tick(s, c) {
    if (s.over) return;
    if (!active(s).length) {
      s.phase = 'over';
      s.over = true;
      return;
    }
    if (s.phase === 'ready' && c.now >= s.phaseUntil) return askNext(s, c);
    if (s.phase === 'question' && (c.now >= s.phaseUntil || allAnswered(s, c)))
      return reveal(s, c);
    if (s.phase === 'reveal' && c.now >= s.phaseUntil) return askNext(s, c);
  },

  deadline(s) {
    return s.over ? null : s.phaseUntil;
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
      streak: 0,
      correct: 0,
      spectator: true,
      left: false,
      usedHalf: true,
      usedDouble: true,
    });
  },

  leave(s, userId, c) {
    const p = s.players.find((x) => x.userId === userId);
    if (!p) return;
    p.left = true;
    dautriEngine.tick(s, c);
  },

  view(s, userId, c) {
    const q =
      s.idx >= 0 && s.idx < s.questions.length ? s.questions[s.idx] : null;
    const showAnswer = s.phase === 'reveal' || s.phase === 'over';
    const me = s.players.find((p) => p.userId === userId);
    const counts = q ? q.options.map(() => 0) : [];
    if (showAnswer)
      for (const a of Object.values(s.answers))
        if (a.choice >= 0 && a.choice < counts.length) counts[a.choice] += 1;
    return {
      phase: s.phase,
      phaseUntil: s.phaseUntil,
      seconds: s.settings.seconds,
      index: s.idx,
      total: s.questions.length,
      question:
        q && s.phase !== 'ready'
          ? { cat: q.cat, prompt: q.prompt, options: q.options }
          : null,
      correct: showAnswer && q ? q.correct : null,
      counts: showAnswer ? counts : null,
      myAnswer: s.answers[userId]?.choice ?? null,
      myGain: showAnswer ? (s.answers[userId]?.gain ?? 0) : null,
      hidden: s.hidden[userId] ?? [],
      doubled: s.doubled.includes(userId),
      me: me
        ? {
            spectator: me.spectator,
            usedHalf: me.usedHalf,
            usedDouble: me.usedDouble,
            streak: me.streak,
          }
        : null,
      players: s.players
        .filter((p) => !p.spectator || !p.left)
        .map((p) => ({
          userId: p.userId,
          name: p.name,
          score: p.score,
          streak: p.streak,
          correct: p.correct,
          spectator: p.spectator,
          left: p.left,
          connected: c.connected.has(p.userId),
          answered: !!s.answers[p.userId],
          gain: showAnswer ? (s.answers[p.userId]?.gain ?? 0) : 0,
          doubled: showAnswer && s.doubled.includes(p.userId),
        })),
    };
  },
};
