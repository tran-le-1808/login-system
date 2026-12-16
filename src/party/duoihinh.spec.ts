import { DH_PUZZLES } from './data/duoihinh-puzzles';
import {
  duoihinhEngine,
  judge,
  liveHint,
  mask,
  points,
  squash,
  toPuzzle,
  type DHState,
} from './engines/duoihinh';
import type { EngineCtx } from './party.types';

function seeded(seed = 7) {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
}
const players = (ids: string[]) =>
  ids.map((id) => ({ userId: id, name: id.toUpperCase() }));
const ctx = (now: number, ids: string[]): EngineCtx => ({
  now,
  rng: seeded(),
  connected: new Set(ids),
});

/** Bắt đầu ván 2 người và chuyển sang câu đầu tiên */
function begin(ids = ['a', 'b'], seconds = 30) {
  const s = duoihinhEngine.start(
    players(ids),
    { count: 8, seconds },
    ctx(0, ids),
  );
  duoihinhEngine.tick(s, ctx(4000, ids));
  return s;
}
const view = (s: DHState, uid: string, now: number, ids = ['a', 'b']) =>
  duoihinhEngine.view(s, uid, ctx(now, ids)) as {
    phase: string;
    puzzle: {
      mask: string[][];
      hint: string | null;
      answer: string | null;
    } | null;
    feed: { text: string | null; kind: string }[];
  };

describe('dữ liệu đuổi hình bắt chữ', () => {
  const all = DH_PUZZLES.map(toPuzzle);

  it('đủ nhiều câu, mỗi câu có hình, đáp án, gợi ý', () => {
    expect(all.length).toBeGreaterThanOrEqual(150);
    for (const p of all) {
      expect(p.tiles.length).toBeGreaterThan(0);
      expect(p.answer.length).toBeGreaterThan(1);
      expect(p.hint.length).toBeGreaterThan(3);
      expect(p.accept.every((a) => /^[a-z]+$/.test(a))).toBe(true);
    }
  });

  it('không có hai câu cùng đáp án chính', () => {
    const seen = new Map<string, string>();
    for (const p of all) {
      const k = squash(p.answer);
      expect(seen.get(k)).toBeUndefined();
      seen.set(k, p.tiles.join(' '));
    }
  });

  it('lời gợi ý không chép nguyên đáp án', () => {
    const leaky = all.filter((p) =>
      p.accept.some((a) => squash(liveHint(p.hint)).includes(a)),
    );
    expect(leaky.map((p) => p.answer)).toEqual([]);
  });
});

describe('chấm đáp án', () => {
  const p = toPuzzle(['Chơi chữ', '🌂 + 🥣', 'ô tô|oto', 'x']);
  const idiom = toPuzzle([
    'Thành ngữ',
    '💧 ⬇️ 🦆',
    'nước đổ đầu vịt',
    'nói mãi không vào',
  ]);

  it('đúng khi gõ không dấu, viết hoa, thừa khoảng trắng', () => {
    expect(judge('Ô TÔ', p)).toBe('right');
    expect(judge('o to', p)).toBe('right');
    expect(judge('  oto ', p)).toBe('right');
    expect(judge('nuoc do dau vit', idiom)).toBe('right');
  });

  it('gần đúng khi sai một chữ hoặc mới đúng một nửa', () => {
    expect(judge('nuoc do dau vic', idiom)).toBe('close');
    expect(judge('nước đổ đầu', idiom)).toBe('close');
  });

  it('sai khi khác hẳn', () => {
    expect(judge('xe máy', p)).toBe('wrong');
    expect(judge('', p)).toBe('wrong');
  });

  it('ô chữ mở dần: chưa có → chữ đầu → thêm chữ cuối', () => {
    expect(mask('nước đổ', 0, false)).toEqual([
      ['', '', '', ''],
      ['', ''],
    ]);
    expect(mask('nước đổ', 1, false)).toEqual([
      ['n', '', '', ''],
      ['đ', ''],
    ]);
    expect(mask('nước đổ', 2, false)).toEqual([
      ['n', '', '', 'c'],
      ['đ', ''],
    ]);
    expect(mask('nước đổ', 0, true)).toEqual([
      ['n', 'ư', 'ớ', 'c'],
      ['đ', 'ổ'],
    ]);
  });

  it('điểm: sớm hơn nhiều hơn, người đúng đầu được thưởng', () => {
    expect(points(1, 0)).toBe(1150);
    expect(points(0, 5)).toBe(300);
    expect(points(0.5, 0)).toBeGreaterThan(points(0.5, 1));
  });
});

describe('ván đuổi hình bắt chữ', () => {
  it('đoán đúng được điểm, cả hai đúng thì lộ đáp án ngay', () => {
    const s = begin();
    expect(s.phase).toBe('question');
    const ans = s.puzzles[0].answer;

    const wrong = duoihinhEngine.act(
      s,
      'a',
      'guess',
      { text: 'zzz qqq' },
      ctx(5000, ['a', 'b']),
    );
    expect(wrong.data).toEqual({ result: 'wrong' });
    // sai thì cả phòng thấy câu đoán
    expect(view(s, 'b', 5000).feed[0]).toMatchObject({
      text: 'zzz qqq',
      kind: 'wrong',
    });

    // đoán quá nhanh bị chặn
    expect(
      duoihinhEngine.act(s, 'a', 'guess', { text: ans }, ctx(5100, ['a', 'b']))
        .error,
    ).toBeTruthy();

    const r = duoihinhEngine.act(
      s,
      'a',
      'guess',
      { text: ans },
      ctx(6000, ['a', 'b']),
    );
    expect(r.data).toEqual({ result: 'right' });
    expect(s.players[0].score).toBeGreaterThan(1000);
    // người đúng thấy đáp án, người chưa đúng thì không
    expect(view(s, 'a', 6000).puzzle?.answer).toBe(ans);
    expect(view(s, 'b', 6000).puzzle?.answer).toBeNull();
    // đúng rồi không đoán nữa
    expect(
      duoihinhEngine.act(s, 'a', 'guess', { text: ans }, ctx(7000, ['a', 'b']))
        .error,
    ).toBeTruthy();

    duoihinhEngine.act(s, 'b', 'guess', { text: ans }, ctx(8000, ['a', 'b']));
    expect(s.phase).toBe('reveal');
    expect(s.players[1].score).toBeLessThan(s.players[0].score);
  });

  it('gợi ý mở theo giờ và máy chủ hẹn đúng các mốc', () => {
    const s = begin(['a', 'b'], 30);
    const t0 = s.qStart;
    expect(duoihinhEngine.deadline(s)).toBe(t0 + 12000);
    expect(view(s, 'b', t0 + 1000).puzzle?.hint).toBeNull();
    expect(
      view(s, 'b', t0 + 1000)
        .puzzle?.mask.flat()
        .every((c) => c === ''),
    ).toBe(true);

    duoihinhEngine.tick(s, ctx(t0 + 12000, ['a', 'b']));
    expect(s.shown).toBe(1);
    expect(duoihinhEngine.deadline(s)).toBe(t0 + 21000);
    expect(
      view(s, 'b', t0 + 12000).puzzle?.mask.every((syl) => syl[0] !== ''),
    ).toBe(true);

    duoihinhEngine.tick(s, ctx(t0 + 21000, ['a', 'b']));
    expect(view(s, 'b', t0 + 21000).puzzle?.hint).toBeTruthy();
    expect(duoihinhEngine.deadline(s)).toBe(s.phaseUntil);

    duoihinhEngine.tick(s, ctx(s.phaseUntil, ['a', 'b']));
    expect(s.phase).toBe('reveal');
    expect(view(s, 'b', s.phaseUntil).puzzle?.answer).toBe(s.puzzles[0].answer);
  });

  it('đoán gần đúng thì giấu chữ khỏi người khác', () => {
    const s = begin();
    const ans = s.puzzles[0].answer;
    const near =
      squash(ans).slice(0, -1) + (squash(ans).endsWith('z') ? 'y' : 'z');
    const r = duoihinhEngine.act(
      s,
      'a',
      'guess',
      { text: near },
      ctx(5000, ['a', 'b']),
    );
    expect(r.data).toEqual({ result: 'close' });
    expect(view(s, 'b', 5000).feed[0]).toMatchObject({
      text: null,
      kind: 'close',
    });
  });

  it('chặn lộ đáp án trong chat khi đang đoán, hết câu thì cho', () => {
    const s = begin();
    const ans = s.puzzles[0].answer;
    expect(duoihinhEngine.filterChat?.(s, 'a', `là ${ans} đó`)).toBeTruthy();
    expect(duoihinhEngine.filterChat?.(s, 'a', 'khó quá trời')).toBeNull();
    duoihinhEngine.tick(s, ctx(s.phaseUntil, ['a', 'b']));
    expect(duoihinhEngine.filterChat?.(s, 'a', ans)).toBeNull();
  });

  it('hết số câu thì kết thúc, có người vô địch', () => {
    const s = begin();
    let now = 4000;
    while (!s.over) {
      now = Math.max(now + 1, duoihinhEngine.deadline(s) ?? now);
      duoihinhEngine.tick(s, ctx(now, ['a', 'b']));
    }
    expect(s.phase).toBe('over');
    expect(s.log.some((l) => l.includes('Hết ván') || l.includes('🏆'))).toBe(
      true,
    );
  });

  it('người vào giữa ván chỉ được xem', () => {
    const s = begin();
    duoihinhEngine.join(
      s,
      { userId: 'c', name: 'C' },
      ctx(5000, ['a', 'b', 'c']),
    );
    const r = duoihinhEngine.act(
      s,
      'c',
      'guess',
      { text: 'abc' },
      ctx(5000, ['a', 'b', 'c']),
    );
    expect(r.error).toBeTruthy();
  });
});
