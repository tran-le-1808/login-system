/**
 * NỐI CHỮ BOM — quả bom chuyền tay: người cầm bom phải gõ một từ 2 âm tiết bắt đầu bằng
 * âm tiết cuối của từ trước (vd. "bánh mì" → "mì gói"). Đúng thì bom sang người kế tiếp.
 * Ngòi bom có độ dài ngẫu nhiên (không ai biết), mỗi lượt cũng có giới hạn giây:
 * bom nổ trên tay ai người đó mất một tim. Hết tim thì bị loại; còn một người là thắng.
 */
import { NOICHU_WORDS } from '../data/noichu-words';
import { UTS_WORDS_RAW } from '../data/uts-words';
import type {
  BaseState,
  EngineCtx,
  EngineResult,
  PartyEngine,
  PartyPlayer,
} from '../party.types';
import { isSyllable, normalize, syllables, unifyTone } from '../shared/viet';

export const NC_LIVES = [2, 3, 4];
export const NC_TURN_SECONDS = [8, 12, 16];
export const NC_FUSES = ['short', 'normal', 'long'] as const;
export type NCFuse = (typeof NC_FUSES)[number];
export const NC_DICTS = ['strict', 'open'] as const;
export type NCDict = (typeof NC_DICTS)[number];

/** khoảng ngòi bom (giây) theo cài đặt */
const FUSE_RANGE: Record<NCFuse, [number, number]> = {
  short: [10, 20],
  normal: [18, 35],
  long: [30, 50],
};
const INTRO_MS = 3000;
const BOOM_MS = 3500;
const HISTORY = 8;

export interface NCSettings {
  lives: number;
  turnSeconds: number;
  fuse: NCFuse;
  dict: NCDict;
}

export interface NCPlayer {
  userId: string;
  name: string;
  lives: number;
  out: boolean;
  /** vào giữa ván: chỉ xem, chờ ván sau */
  spectator: boolean;
  /** đã rời phòng */
  left: boolean;
  words: number;
}

export interface NCState extends BaseState {
  settings: NCSettings;
  players: NCPlayer[];
  phase: 'intro' | 'play' | 'boom' | 'over';
  phaseUntil: number;
  round: number;
  holder: string;
  word: string;
  used: string[];
  history: { userId: string; word: string }[];
  roundStart: number;
  fuseAt: number;
  turnAt: number;
  turnId: number;
  boom: { userId: string; out: boolean; word: string } | null;
  /** thứ tự bị loại (người bị loại trước đứng sau) */
  outOrder: string[];
  winner: string | null;
}

// ---------------------------------------------------------------- từ điển
/**
 * Từ hợp lệ = bộ từ tự soạn (từ thông dụng) ∪ ~47 nghìn từ hai tiếng của Từ điển mở tiếng Việt (underthesea).
 * Từ mở màn mỗi vòng chỉ lấy trong bộ tự soạn cho quen thuộc; kiểm tra & gợi ý dùng cả hai.
 */
/** mọi từ đều đưa về một cách đặt dấu (hòa = hoà) để so khớp không phụ thuộc bộ gõ */
const unifyWord = (w: string) => w.split(' ').map(unifyTone).join(' ');
const START_WORDS = [...new Set(NOICHU_WORDS.map(unifyWord))];
const ALL_WORDS = [
  ...new Set([
    ...START_WORDS,
    ...UTS_WORDS_RAW.split('\n')
      .map((w) => w.trim())
      .filter(Boolean)
      .map(unifyWord),
  ]),
];
const DICT = new Set(ALL_WORDS);
/** số từ trong từ điển trò chơi (để hiện ở giao diện / kiểm thử) */
export const NC_DICT_SIZE = DICT.size;
/** âm tiết đầu -> các từ bắt đầu bằng âm tiết đó */
const BY_FIRST = new Map<string, string[]>();
for (const w of ALL_WORDS) {
  const first = w.split(' ')[0];
  const list = BY_FIRST.get(first) ?? [];
  list.push(w);
  BY_FIRST.set(first, list);
}

/** Từ có trong từ điển trò chơi không */
export function inDictionary(word: string): boolean {
  return DICT.has(unifyWord(word));
}

const lastSyl = (w: string) => w.split(' ')[1] ?? '';

/** Các từ trong từ điển nối được sau âm tiết `syl` (chưa dùng) */
export function continuations(syl: string, used: Set<string>): string[] {
  return (BY_FIRST.get(unifyTone(syl)) ?? []).filter((w) => !used.has(w));
}

function pickStart(used: Set<string>, rng: () => number): string {
  const good = START_WORDS.filter(
    (w) => !used.has(w) && continuations(lastSyl(w), used).length >= 3,
  );
  const pool = good.length ? good : START_WORDS.filter((w) => !used.has(w));
  return pool[Math.floor(rng() * pool.length)] ?? START_WORDS[0];
}

/** Kiểm tra một từ người chơi gõ; trả về lỗi hoặc từ đã chuẩn hoá */
export function checkWord(
  raw: string,
  prev: string,
  used: Set<string>,
  dict: NCDict,
): { error: string } | { word: string } {
  const syl = syllables(raw).map(unifyTone);
  if (syl.length !== 2) return { error: 'Cần đúng 2 âm tiết (vd. "mì gói")' };
  const word = syl.join(' ');
  const need = unifyTone(lastSyl(prev));
  if (syl[0] !== need) return { error: `Phải bắt đầu bằng "${need}"` };
  if (used.has(word)) return { error: 'Từ này đã dùng rồi' };
  if (DICT.has(word)) return { word };
  // Luật chặt chỉ nhận từ trong từ điển — trừ khi từ điển hết từ nối được sau âm tiết này
  // (để không ai bị kẹt vì từ điển thiếu); khi đó nhận mọi từ có dáng tiếng Việt như luật thoáng.
  if (dict === 'strict' && continuations(need, used).length > 0)
    return { error: 'Từ không có trong từ điển trò chơi' };
  if (!syl.every(isSyllable)) return { error: 'Từ không giống tiếng Việt' };
  return { word };
}

// ---------------------------------------------------------------- engine
const alive = (s: NCState) =>
  s.players.filter((p) => !p.out && !p.spectator && !p.left);

function nextAlive(s: NCState, from: string): string {
  const order = s.players.filter((p) => !p.spectator);
  const i = order.findIndex((p) => p.userId === from);
  for (let k = 1; k <= order.length; k++) {
    const p = order[(i + k) % order.length];
    if (!p.out && !p.left) return p.userId;
  }
  return from;
}

function rand(rng: () => number, a: number, b: number) {
  return a + rng() * (b - a);
}

function newRound(s: NCState, holder: string, c: EngineCtx) {
  s.round += 1;
  s.phase = 'play';
  s.holder = holder;
  const used = new Set(s.used);
  s.word = pickStart(used, c.rng);
  s.used.push(s.word);
  s.history = [{ userId: '', word: s.word }];
  s.roundStart = c.now;
  const [a, b] = FUSE_RANGE[s.settings.fuse];
  s.fuseAt = c.now + Math.round(rand(c.rng, a, b) * 1000);
  s.turnAt = c.now + s.settings.turnSeconds * 1000;
  s.turnId += 1;
  s.boom = null;
  s.log.push(
    `💣 Vòng ${s.round}: bắt đầu từ “${s.word}” — ${s.names[holder]} cầm bom!`,
  );
}

function finish(s: NCState) {
  const left = alive(s);
  s.phase = 'over';
  s.over = true;
  s.winner = left.length === 1 ? left[0].userId : null;
  s.log.push(
    s.winner
      ? `🏆 ${s.names[s.winner]} là người trụ lại cuối cùng!`
      : '🏁 Hết ván!',
  );
}

function explode(s: NCState, c: EngineCtx) {
  const p = s.players.find((x) => x.userId === s.holder);
  if (p && !p.out) {
    p.lives -= 1;
    if (p.lives <= 0) {
      p.out = true;
      s.outOrder.push(p.userId);
    }
  }
  s.boom = { userId: s.holder, out: !!p?.out, word: s.word };
  s.log.push(
    p?.out
      ? `💥 Bom nổ trên tay ${s.names[s.holder]} — bị loại!`
      : `💥 Bom nổ trên tay ${s.names[s.holder]} — mất 1 tim`,
  );
  s.phase = 'boom';
  s.phaseUntil = c.now + BOOM_MS;
}

export const noichuEngine: PartyEngine<NCState, NCSettings> = {
  minPlayers: 2,
  maxPlayers: 10,
  defaults: { lives: 3, turnSeconds: 12, fuse: 'normal', dict: 'strict' },

  sanitize(p, base) {
    return {
      lives: NC_LIVES.includes(Number(p.lives)) ? Number(p.lives) : base.lives,
      turnSeconds: NC_TURN_SECONDS.includes(Number(p.turnSeconds))
        ? Number(p.turnSeconds)
        : base.turnSeconds,
      fuse: NC_FUSES.includes(p.fuse as NCFuse)
        ? (p.fuse as NCFuse)
        : base.fuse,
      dict: NC_DICTS.includes(p.dict as NCDict)
        ? (p.dict as NCDict)
        : base.dict,
    };
  },

  start(players: PartyPlayer[], st, c) {
    const s: NCState = {
      log: [],
      over: false,
      names: Object.fromEntries(players.map((p) => [p.userId, p.name])),
      settings: {
        lives: st.lives,
        turnSeconds: st.turnSeconds,
        fuse: st.fuse,
        dict: st.dict,
      },
      players: players.map((p) => ({
        userId: p.userId,
        name: p.name,
        lives: st.lives,
        out: false,
        spectator: false,
        left: false,
        words: 0,
      })),
      phase: 'intro',
      phaseUntil: c.now + INTRO_MS,
      round: 0,
      holder: players[Math.floor(c.rng() * players.length)].userId,
      word: '',
      used: [],
      history: [],
      roundStart: 0,
      fuseAt: 0,
      turnAt: 0,
      turnId: 0,
      boom: null,
      outOrder: [],
      winner: null,
    };
    s.log.push('💣 Ván mới! Gõ từ nối tiếp thật nhanh rồi chuyền bom đi.');
    return s;
  },

  act(s, userId, type, payload, c): EngineResult {
    if (type === 'type') {
      // đang gõ: chỉ người cầm bom, gửi cho người khác xem trực tiếp
      if (s.phase !== 'play' || s.holder !== userId) return { quiet: true };
      const text =
        typeof (payload as { text?: unknown })?.text === 'string'
          ? (payload as { text: string }).text.slice(0, 30)
          : '';
      return { quiet: true, data: { text, turnId: s.turnId } };
    }
    if (type !== 'submit') return { error: 'Hành động không hợp lệ' };
    if (s.phase !== 'play') return { error: 'Chưa tới lúc' };
    if (s.holder !== userId) return { error: 'Bom không ở trên tay bạn' };
    const raw = (payload as { text?: unknown })?.text;
    if (typeof raw !== 'string' || !normalize(raw))
      return { error: 'Hãy gõ một từ' };
    const r = checkWord(raw, s.word, new Set(s.used), s.settings.dict);
    if ('error' in r) return { error: r.error };
    s.word = r.word;
    s.used.push(r.word);
    s.history.push({ userId, word: r.word });
    if (s.history.length > HISTORY) s.history.shift();
    const me = s.players.find((p) => p.userId === userId);
    if (me) me.words += 1;
    s.holder = nextAlive(s, userId);
    s.turnAt = c.now + s.settings.turnSeconds * 1000;
    s.turnId += 1;
    return { data: { word: r.word } };
  },

  tick(s, c) {
    if (s.over) return;
    if (alive(s).length <= 1) return finish(s);
    if (s.phase === 'intro' && c.now >= s.phaseUntil)
      return newRound(s, s.holder, c);
    if (s.phase === 'play' && c.now >= Math.min(s.fuseAt, s.turnAt))
      return explode(s, c);
    if (s.phase === 'boom' && c.now >= s.phaseUntil) {
      if (alive(s).length <= 1) return finish(s);
      // vòng mới: bom tới người kế tiếp sau người vừa bị nổ
      newRound(s, nextAlive(s, s.boom?.userId ?? s.holder), c);
    }
  },

  deadline(s) {
    if (s.over) return null;
    if (s.phase === 'play') return Math.min(s.fuseAt, s.turnAt);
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
      lives: 0,
      out: true,
      spectator: true,
      left: false,
      words: 0,
    });
  },

  leave(s, userId, c) {
    const p = s.players.find((x) => x.userId === userId);
    if (!p || s.over) return;
    p.left = true;
    if (!p.out && !p.spectator) {
      p.out = true;
      s.outOrder.push(userId);
    }
    if (alive(s).length <= 1) return finish(s);
    if (s.holder === userId && s.phase === 'play') {
      // người cầm bom bỏ đi: bom sang người kế tiếp, không ai mất tim
      s.holder = nextAlive(s, userId);
      s.turnAt = c.now + s.settings.turnSeconds * 1000;
      s.turnId += 1;
    }
  },

  view(s, userId, c) {
    const used = new Set(s.used);
    const need = lastSyl(s.word);
    const ranking = [
      ...alive(s).map((p) => p.userId),
      ...s.outOrder.slice().reverse(),
    ];
    return {
      phase: s.phase,
      phaseUntil: s.phaseUntil,
      round: s.round,
      settings: s.settings,
      holder: s.holder,
      isHolder: s.holder === userId,
      word: s.word,
      need,
      /** số từ trong từ điển còn nối được (gợi ý độ khó) */
      options: need ? continuations(need, used).length : 0,
      turnAt: s.turnAt,
      turnId: s.turnId,
      roundStart: s.roundStart,
      history: s.history,
      usedCount: s.used.length,
      boom: s.boom,
      winner: s.winner,
      players: s.players.map((p) => ({
        userId: p.userId,
        name: p.name,
        lives: p.lives,
        out: p.out,
        spectator: p.spectator,
        left: p.left,
        words: p.words,
        connected: c.connected.has(p.userId),
      })),
      ranking: s.over ? ranking : [],
    };
  },
};
