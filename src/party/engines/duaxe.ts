/**
 * ĐUA XE ĐỒ CHƠI 3D (online) — máy chủ chỉ làm trọng tài nhẹ:
 * chọn đường đua & xe máy, đếm ngược theo giờ máy chủ (mọi người xuất phát cùng lúc),
 * chuyển tiếp vị trí / vật phẩm giữa các máy (mỗi máy tự mô phỏng xe của mình, một máy chạy hộ xe máy),
 * ghi thứ tự về đích và kết thúc cuộc đua.
 */
import type {
  BaseState,
  EngineCtx,
  EngineResult,
  PartyEngine,
  PartyPlayer,
} from '../party.types';

export const RC_TRACKS = ['ban', 'khach', 'bep'] as const;
export type RCTrack = (typeof RC_TRACKS)[number];
export const RC_LAPS = [2, 3, 5];
export const RC_SKILLS = ['de', 'vua', 'kho'] as const;
export type RCSkill = (typeof RC_SKILLS)[number];
export const RC_GRID = 4;
const COUNTDOWN_MS = 4500;
/** sau khi người đầu tiên về đích, chờ thêm chừng này rồi chốt kết quả */
const AFTER_FIRST_MS = 30_000;
const BOT_NAMES = [
  'Xe Kẹo Dẻo',
  'Xe Bút Chì',
  'Xe Hạt Dưa',
  'Xe Cục Tẩy',
  'Xe Nút Áo',
  'Xe Kẹp Giấy',
];
const MAX_POS_KARTS = RC_GRID;
const MAX_EV_LEN = 600;

export interface RCSettings {
  track: RCTrack;
  laps: number;
  bots: boolean;
  skill: RCSkill;
  items: boolean;
}

export interface RCKart {
  id: string;
  name: string;
  bot: boolean;
  /** người điều khiển (xe máy: do máy "chạy hộ" điều khiển) */
  owner: string;
  color: number;
  left: boolean;
  progress: number;
  finish: number | null;
}

export interface RCState extends BaseState {
  settings: RCSettings;
  seed: number;
  phase: 'countdown' | 'race' | 'over';
  startAt: number;
  endAt: number;
  firstFinishAt: number | null;
  karts: RCKart[];
  /** id xe theo thứ tự về đích */
  order: string[];
  /** người đang chạy hộ xe máy */
  simHost: string;
  spectators: string[];
}

const humans = (s: RCState) => s.karts.filter((k) => !k.bot);

function pickSimHost(s: RCState, c: EngineCtx) {
  const cur = s.karts.find((k) => k.id === s.simHost);
  if (cur && !cur.left && c.connected.has(cur.id)) return;
  const next =
    humans(s).find((k) => !k.left && c.connected.has(k.id)) ??
    humans(s).find((k) => !k.left);
  if (next && next.id !== s.simHost) {
    s.simHost = next.id;
    for (const k of s.karts) if (k.bot) k.owner = next.id;
  }
}

function finishRace(s: RCState) {
  s.phase = 'over';
  s.over = true;
  const rest = s.karts
    .filter((k) => k.finish === null)
    .sort((a, b) => b.progress - a.progress)
    .map((k) => k.id);
  s.order = [...s.order, ...rest];
  const win = s.karts.find((k) => k.id === s.order[0]);
  s.log.push(win ? `🏆 ${win.name} về nhất!` : '🏁 Hết cuộc đua!');
}

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

export const duaxeEngine: PartyEngine<RCState, RCSettings> = {
  minPlayers: 1,
  maxPlayers: RC_GRID,
  defaults: { track: 'ban', laps: 3, bots: true, skill: 'vua', items: true },

  sanitize(p, base) {
    return {
      track: RC_TRACKS.includes(p.track as RCTrack)
        ? (p.track as RCTrack)
        : base.track,
      laps: RC_LAPS.includes(Number(p.laps)) ? Number(p.laps) : base.laps,
      bots: typeof p.bots === 'boolean' ? p.bots : base.bots,
      skill: RC_SKILLS.includes(p.skill as RCSkill)
        ? (p.skill as RCSkill)
        : base.skill,
      items: typeof p.items === 'boolean' ? p.items : base.items,
    };
  },

  start(players: PartyPlayer[], st, c) {
    const karts: RCKart[] = players.slice(0, RC_GRID).map((p, i) => ({
      id: p.userId,
      name: p.name,
      bot: false,
      owner: p.userId,
      color: i,
      left: false,
      progress: 0,
      finish: null,
    }));
    if (st.bots || karts.length === 1)
      for (let i = karts.length; i < RC_GRID; i++)
        karts.push({
          id: `bot:${i}`,
          name: BOT_NAMES[
            (i + Math.floor(c.rng() * BOT_NAMES.length)) % BOT_NAMES.length
          ],
          bot: true,
          owner: players[0].userId,
          color: i,
          left: false,
          progress: 0,
          finish: null,
        });
    // trộn thứ tự xuất phát
    for (let i = karts.length - 1; i > 0; i--) {
      const j = Math.floor(c.rng() * (i + 1));
      [karts[i], karts[j]] = [karts[j], karts[i]];
    }
    const startAt = c.now + COUNTDOWN_MS;
    const s: RCState = {
      log: ['🏎️ Vào vạch xuất phát! Đèn xanh sau 3… 2… 1…'],
      over: false,
      names: Object.fromEntries(karts.map((k) => [k.id, k.name])),
      settings: { ...st },
      seed: Math.floor(c.rng() * 2 ** 31),
      phase: 'countdown',
      startAt,
      // giới hạn cứng: mỗi vòng tối đa 80 giây
      endAt: startAt + st.laps * 80_000 + 20_000,
      firstFinishAt: null,
      karts,
      order: [],
      simHost: players[0].userId,
      spectators: players.slice(RC_GRID).map((p) => p.userId),
    };
    pickSimHost(s, c);
    return s;
  },

  act(s, userId, type, payload, c): EngineResult {
    const owns = (id: unknown) => {
      const k = s.karts.find((x) => x.id === id);
      return k && !k.left && k.owner === userId ? k : null;
    };
    if (type === 'pos') {
      // vị trí xe: [id, x, z, heading, speed, progress, flags]
      const list = (payload as { k?: unknown })?.k;
      if (!Array.isArray(list) || list.length > MAX_POS_KARTS)
        return { quiet: true };
      const clean: unknown[] = [];
      for (const e of list) {
        if (!Array.isArray(e) || e.length !== 7 || !e.slice(1).every(num))
          continue;
        const k = owns(e[0]);
        if (!k) continue;
        k.progress = Number(e[5]);
        clean.push(e);
      }
      const t = (payload as { t?: unknown })?.t;
      return { quiet: true, data: { pos: clean, t: num(t) ? t : 0 } };
    }
    if (type === 'ev') {
      // sự kiện vật phẩm (ném bóng, đặt dầu, trúng đòn, nhặt hộp): chỉ chuyển tiếp
      if (s.phase !== 'race') return { quiet: true };
      let txt = '';
      try {
        txt = JSON.stringify(payload);
      } catch {
        return { quiet: true };
      }
      if (!txt || txt.length > MAX_EV_LEN) return { quiet: true };
      const kart = (payload as { kart?: unknown })?.kart;
      if (kart !== undefined && !owns(kart)) return { quiet: true };
      return { quiet: true, data: { ev: payload } };
    }
    if (type === 'finish') {
      if (s.phase !== 'race') return { error: 'Cuộc đua chưa bắt đầu' };
      const p = payload as { id?: unknown; time?: unknown };
      const k = owns(p?.id);
      if (!k) return { error: 'Xe không hợp lệ' };
      if (k.finish !== null) return {};
      // thời gian theo đồng hồ máy chủ (không tin số máy khách gửi)
      k.finish = Math.max(0, c.now - s.startAt) / 1000;
      s.order.push(k.id);
      if (s.firstFinishAt === null) s.firstFinishAt = c.now;
      s.log.push(
        `🏁 ${k.name} về thứ ${s.order.length} — ${k.finish.toFixed(2)} giây`,
      );
      duaxeEngine.tick(s, c);
      return {};
    }
    return { error: 'Hành động không hợp lệ' };
  },

  tick(s, c) {
    if (s.over) return;
    pickSimHost(s, c);
    const active = humans(s).filter((k) => !k.left);
    if (!active.length) return finishRace(s);
    if (s.phase === 'countdown' && c.now >= s.startAt) {
      s.phase = 'race';
      s.log.push('🟢 Xuất phát!');
    }
    if (s.phase !== 'race') return;
    const humansDone = active.every(
      (k) => k.finish !== null || !c.connected.has(k.id),
    );
    const anyDone = active.some((k) => k.finish !== null);
    if (
      (humansDone && anyDone) ||
      c.now >= s.endAt ||
      (s.firstFinishAt !== null && c.now >= s.firstFinishAt + AFTER_FIRST_MS)
    )
      finishRace(s);
  },

  deadline(s) {
    if (s.over) return null;
    if (s.phase === 'countdown') return s.startAt;
    return Math.min(
      s.endAt,
      s.firstFinishAt !== null ? s.firstFinishAt + AFTER_FIRST_MS : Infinity,
    );
  },

  join(s, p) {
    s.names[p.userId] = p.name;
    const k = s.karts.find((x) => x.id === p.userId);
    if (k) k.left = false;
    else if (!s.spectators.includes(p.userId)) s.spectators.push(p.userId);
  },

  leave(s, userId, c) {
    const k = s.karts.find((x) => x.id === userId);
    if (k) k.left = true;
    s.spectators = s.spectators.filter((x) => x !== userId);
    duaxeEngine.tick(s, c);
  },

  view(s, userId) {
    return {
      phase: s.phase,
      startAt: s.startAt,
      endAt: s.endAt,
      firstFinishAt: s.firstFinishAt,
      settings: s.settings,
      seed: s.seed,
      simHost: s.simHost,
      spectator: !s.karts.some((k) => k.id === userId),
      karts: s.karts.map((k) => ({
        id: k.id,
        name: k.name,
        bot: k.bot,
        owner: k.owner,
        color: k.color,
        left: k.left,
        finish: k.finish,
      })),
      order: s.order,
    };
  },
};
