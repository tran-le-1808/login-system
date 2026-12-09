/**
 * AI LÀ KẺ LẠC? — trò suy luận xã hội.
 * Dân làng nhận cùng một từ; kẻ lạc nhận một từ gần giống (và KHÔNG biết mình là kẻ lạc).
 * Phòng đông có thể thêm "Người Trắng": không có từ, biết mình trắng, phải giả vờ.
 * Mỗi vòng: lần lượt mỗi người gợi ý một câu ngắn về từ của mình (không được nói thẳng từ),
 * rồi cả phòng bỏ phiếu loại một người. Loại hết kẻ lạc & người trắng thì dân thắng;
 * phe kẻ lạc còn bằng hoặc đông hơn dân (hoặc trụ qua đủ số vòng) thì kẻ lạc thắng.
 */
import { KL_PAIRS } from '../data/kelac-pairs';
import type {
  BaseState,
  EngineCtx,
  EngineResult,
  PartyEngine,
  PartyPlayer,
} from '../party.types';
import { plain } from '../shared/viet';

export const KL_CLUE_SECONDS = [20, 30, 45];
export const KL_VOTE_SECONDS = [30, 45, 60];
const WORD_MS = 7000;
const RESULT_MS = 7000;
const MAX_CLUE = 50;

export type KLRole = 'dan' | 'lac' | 'trang';

export interface KLSettings {
  clueSeconds: number;
  voteSeconds: number;
  /** thêm Người Trắng khi có từ 5 người */
  blank: boolean;
}

export interface KLPlayer {
  userId: string;
  name: string;
  role: KLRole;
  alive: boolean;
  spectator: boolean;
  left: boolean;
  score: number;
}

export interface KLClue {
  round: number;
  userId: string;
  text: string;
}

export interface KLState extends BaseState {
  settings: KLSettings;
  players: KLPlayer[];
  words: { dan: string; lac: string };
  phase: 'word' | 'clue' | 'vote' | 'result' | 'over';
  phaseUntil: number;
  round: number;
  maxRounds: number;
  order: string[];
  speaker: number;
  clues: KLClue[];
  votes: Record<string, string>;
  /** kết quả lần bỏ phiếu vừa rồi */
  result: {
    out: string | null;
    role: KLRole | null;
    tally: Record<string, number>;
    votes: Record<string, string>;
  } | null;
  winner: 'dan' | 'lac' | null;
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** số kẻ lạc theo số người */
export function spyCount(n: number) {
  return n >= 7 ? 2 : 1;
}

/** Các dạng của một từ để chặn nói thẳng: "Ô (dù)" -> ["o", "du"] */
function forms(word: string): string[][] {
  return word
    .split(/[()]/)
    .map((x) => plain(x))
    .filter(Boolean)
    .map((x) => x.split(' '));
}

/** Gợi ý có chứa nguyên từ của mình không (so theo âm tiết, bỏ dấu) */
export function leaks(clue: string, word: string): boolean {
  const tokens = plain(clue).split(' ');
  return forms(word).some((f) =>
    tokens.some((_, i) => f.every((s, k) => tokens[i + k] === s)),
  );
}

const playing = (s: KLState) =>
  s.players.filter((p) => !p.spectator && !p.left && p.alive);

function wordOf(s: KLState, p: KLPlayer): string | null {
  return p.role === 'dan' ? s.words.dan : p.role === 'lac' ? s.words.lac : null;
}

function checkWin(s: KLState): 'dan' | 'lac' | null {
  const alive = playing(s);
  const bad = alive.filter((p) => p.role !== 'dan').length;
  const good = alive.length - bad;
  if (bad === 0) return 'dan';
  if (bad >= good) return 'lac';
  return null;
}

function finish(s: KLState, winner: 'dan' | 'lac') {
  s.phase = 'over';
  s.over = true;
  s.winner = winner;
  for (const p of s.players) {
    if (p.spectator) continue;
    if (winner === 'dan' && p.role === 'dan') p.score += 2;
    if (winner === 'lac' && p.role !== 'dan') p.score += 4;
  }
  const bad = s.players
    .filter((p) => !p.spectator && p.role !== 'dan')
    .map((p) => `${p.name}${p.role === 'trang' ? ' (trắng)' : ''}`)
    .join(', ');
  s.log.push(
    winner === 'dan'
      ? `🎉 Dân làng thắng! Kẻ lạc là ${bad}. Từ dân: “${s.words.dan}”, từ kẻ lạc: “${s.words.lac}”.`
      : `🕵️ Phe kẻ lạc thắng! Đó là ${bad}. Từ dân: “${s.words.dan}”, từ kẻ lạc: “${s.words.lac}”.`,
  );
}

function startClues(s: KLState, c: EngineCtx) {
  s.round += 1;
  const alive = playing(s).map((p) => p.userId);
  // mỗi vòng người mở màn lùi một chỗ cho công bằng
  const k = (s.round - 1) % Math.max(1, alive.length);
  s.order = [...alive.slice(k), ...alive.slice(0, k)];
  s.speaker = 0;
  s.votes = {};
  s.phase = 'clue';
  s.phaseUntil = c.now + s.settings.clueSeconds * 1000;
  s.log.push(
    `🗣️ Vòng ${s.round}: lần lượt gợi ý — ${s.names[s.order[0]]} mở màn.`,
  );
}

function nextSpeaker(s: KLState, c: EngineCtx) {
  s.speaker += 1;
  // bỏ qua người đã rời giữa chừng
  while (
    s.speaker < s.order.length &&
    !playing(s).some((p) => p.userId === s.order[s.speaker])
  )
    s.speaker += 1;
  if (s.speaker >= s.order.length) {
    s.phase = 'vote';
    s.phaseUntil = c.now + s.settings.voteSeconds * 1000;
    s.log.push('🗳️ Bỏ phiếu! Chọn người bạn nghĩ là kẻ lạc.');
    return;
  }
  s.phaseUntil = c.now + s.settings.clueSeconds * 1000;
}

function addClue(s: KLState, userId: string, text: string) {
  s.clues.push({ round: s.round, userId, text });
}

function tallyVotes(s: KLState, c: EngineCtx) {
  const alive = new Set(playing(s).map((p) => p.userId));
  const tally: Record<string, number> = {};
  for (const [from, to] of Object.entries(s.votes)) {
    if (!alive.has(from)) continue;
    if (to !== 'skip' && !alive.has(to)) continue;
    tally[to] = (tally[to] ?? 0) + 1;
  }
  const sorted = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  const top = sorted[0];
  const tie = sorted.length > 1 && sorted[1][1] === top?.[1];
  const outId = top && !tie && top[0] !== 'skip' ? top[0] : null;
  const out = outId ? s.players.find((p) => p.userId === outId) : undefined;
  if (out) out.alive = false;
  s.result = {
    out: out?.userId ?? null,
    role: out?.role ?? null,
    tally,
    votes: { ...s.votes },
  };
  s.log.push(
    out
      ? `⚖️ ${out.name} bị loại — là ${out.role === 'dan' ? 'DÂN LÀNG 😢' : out.role === 'lac' ? 'KẺ LẠC 🎯' : 'NGƯỜI TRẮNG 🎯'}`
      : '⚖️ Phiếu hoà hoặc bỏ qua — không ai bị loại.',
  );
  s.phase = 'result';
  s.phaseUntil = c.now + RESULT_MS;
}

function allVoted(s: KLState, c: EngineCtx) {
  const need = playing(s).filter((p) => c.connected.has(p.userId));
  return need.length > 0 && need.every((p) => s.votes[p.userId]);
}

export const kelacEngine: PartyEngine<KLState, KLSettings> = {
  minPlayers: 3,
  maxPlayers: 10,
  defaults: { clueSeconds: 30, voteSeconds: 45, blank: false },

  sanitize(p, base) {
    return {
      clueSeconds: KL_CLUE_SECONDS.includes(Number(p.clueSeconds))
        ? Number(p.clueSeconds)
        : base.clueSeconds,
      voteSeconds: KL_VOTE_SECONDS.includes(Number(p.voteSeconds))
        ? Number(p.voteSeconds)
        : base.voteSeconds,
      blank: typeof p.blank === 'boolean' ? p.blank : base.blank,
    };
  },

  start(players: PartyPlayer[], st, c) {
    const n = players.length;
    const pair = KL_PAIRS[Math.floor(c.rng() * KL_PAIRS.length)];
    const flip = c.rng() < 0.5;
    const words = {
      dan: flip ? pair[1] : pair[0],
      lac: flip ? pair[0] : pair[1],
    };
    const roles: KLRole[] = Array.from({ length: n }, () => 'dan');
    const shuffled = shuffle(
      players.map((_, i) => i),
      c.rng,
    );
    const spies = spyCount(n);
    shuffled.slice(0, spies).forEach((i) => (roles[i] = 'lac'));
    if (st.blank && n >= 5) roles[shuffled[spies]] = 'trang';
    const s: KLState = {
      log: ['🃏 Ván mới! Ghi nhớ từ của bạn — đừng để lộ.'],
      over: false,
      names: Object.fromEntries(players.map((p) => [p.userId, p.name])),
      settings: { ...st },
      players: players.map((p, i) => ({
        userId: p.userId,
        name: p.name,
        role: roles[i],
        alive: true,
        spectator: false,
        left: false,
        score: 0,
      })),
      words,
      phase: 'word',
      phaseUntil: c.now + WORD_MS,
      round: 0,
      // tối đa số vòng: đủ để loại hết kẻ lạc nếu dân đoán trúng từng vòng, cộng 1 vòng dư
      maxRounds: Math.max(3, n - 1),
      order: [],
      speaker: 0,
      clues: [],
      votes: {},
      result: null,
      winner: null,
    };
    return s;
  },

  act(s, userId, type, payload, c): EngineResult {
    const me = s.players.find((p) => p.userId === userId);
    if (!me || me.spectator) return { error: 'Bạn đang xem, chờ ván sau nhé' };
    if (!me.alive) return { error: 'Bạn đã bị loại, chỉ được xem' };
    if (type === 'clue') {
      if (s.phase !== 'clue') return { error: 'Chưa tới lúc gợi ý' };
      if (s.order[s.speaker] !== userId) return { error: 'Chưa tới lượt bạn' };
      const raw = (payload as { text?: unknown })?.text;
      const text =
        typeof raw === 'string'
          ? raw.replace(/\s+/g, ' ').trim().slice(0, MAX_CLUE)
          : '';
      if (!text) return { error: 'Hãy gõ một gợi ý' };
      const w = wordOf(s, me);
      if (w && leaks(text, w))
        return { error: 'Không được nói thẳng từ của bạn!' };
      addClue(s, userId, text);
      nextSpeaker(s, c);
      return {};
    }
    if (type === 'vote') {
      if (s.phase !== 'vote') return { error: 'Chưa tới lúc bỏ phiếu' };
      const target = (payload as { target?: unknown })?.target;
      if (target === 'skip') s.votes[userId] = 'skip';
      else {
        const t = playing(s).find((p) => p.userId === target);
        if (!t) return { error: 'Người này không còn trong ván' };
        if (t.userId === userId) return { error: 'Không tự bầu mình được' };
        s.votes[userId] = t.userId;
      }
      if (allVoted(s, c)) tallyVotes(s, c);
      return {};
    }
    return { error: 'Hành động không hợp lệ' };
  },

  tick(s, c) {
    if (s.over) return;
    if (s.phase !== 'result') {
      const w = checkWin(s);
      if (w) return finish(s, w);
    }
    if (s.phase === 'word' && c.now >= s.phaseUntil) return startClues(s, c);
    if (s.phase === 'clue') {
      // hết giờ hoặc người đang nói mất kết nối: bỏ qua lượt (lặp nếu nhiều người liền nhau vắng)
      while (
        s.phase === 'clue' &&
        (c.now >= s.phaseUntil || !c.connected.has(s.order[s.speaker]))
      ) {
        addClue(s, s.order[s.speaker], '… (bỏ lượt)');
        nextSpeaker(s, c);
      }
      // (nextSpeaker có thể đã chuyển sang bỏ phiếu)
      if ((s.phase as KLState['phase']) === 'vote' && allVoted(s, c))
        tallyVotes(s, c);
      return;
    }
    if (s.phase === 'vote' && (c.now >= s.phaseUntil || allVoted(s, c)))
      return tallyVotes(s, c);
    if (s.phase === 'result' && c.now >= s.phaseUntil) {
      const w = checkWin(s);
      if (w) return finish(s, w);
      if (s.round >= s.maxRounds) return finish(s, 'lac');
      startClues(s, c);
    }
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
      role: 'dan',
      alive: false,
      spectator: true,
      left: false,
      score: 0,
    });
  },

  leave(s, userId, c) {
    const p = s.players.find((x) => x.userId === userId);
    if (!p) return;
    p.left = true;
    if (s.over) return;
    if (s.phase === 'clue' && s.order[s.speaker] === userId) nextSpeaker(s, c);
    kelacEngine.tick(s, c);
  },

  view(s, userId, c) {
    const me = s.players.find((p) => p.userId === userId);
    const reveal = s.over;
    return {
      phase: s.phase,
      phaseUntil: s.phaseUntil,
      round: s.round,
      maxRounds: s.maxRounds,
      settings: s.settings,
      me: me
        ? {
            spectator: me.spectator,
            alive: me.alive,
            /** người trắng biết mình trắng; dân và kẻ lạc chỉ thấy từ */
            blank: me.role === 'trang',
            word: me.spectator ? null : wordOf(s, me),
          }
        : null,
      speaker: s.phase === 'clue' ? s.order[s.speaker] : null,
      order: s.order,
      clues: s.clues,
      voted: Object.keys(s.votes),
      myVote: s.votes[userId] ?? null,
      result: s.result,
      winner: s.winner,
      words: reveal ? s.words : null,
      players: s.players.map((p) => ({
        userId: p.userId,
        name: p.name,
        alive: p.alive,
        spectator: p.spectator,
        left: p.left,
        score: p.score,
        connected: c.connected.has(p.userId),
        // vai chỉ lộ khi bị loại hoặc hết ván
        role: reveal || (!p.alive && !p.spectator) ? p.role : null,
        word: reveal && !p.spectator ? wordOf(s, p) : null,
      })),
    };
  },
};
