import { NOICHU_WORDS } from './data/noichu-words';
import { DT_QUESTIONS } from './data/dautri-questions';
import { KL_PAIRS } from './data/kelac-pairs';
import {
  checkWord,
  continuations,
  inDictionary,
  NC_DICT_SIZE,
  noichuEngine,
  type NCState,
} from './engines/noichu';
import { dautriEngine, points, type DTState } from './engines/dautri';
import { kelacEngine, leaks, spyCount, type KLState } from './engines/kelac';
import { PartyRoomService } from './party-room.service';
import type { EngineCtx } from './party.types';
import { isSyllable, unifyTone } from './shared/viet';

/** rng cố định để test lặp lại được */
function seeded(seed = 7) {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
}
const players = (ids: string[]) =>
  ids.map((id) => ({ userId: id, name: id.toUpperCase() }));
function ctx(now: number, ids: string[], rng = seeded()): EngineCtx {
  return { now, rng, connected: new Set(ids) };
}

describe('dữ liệu', () => {
  it('từ điển nối chữ: đủ lớn, đúng 2 âm tiết, hầu hết âm tiết cuối nối tiếp được', () => {
    expect(NOICHU_WORDS.length).toBeGreaterThan(2000);
    const none = new Set<string>();
    const chainable = NOICHU_WORDS.filter(
      (w) => continuations(w.split(' ')[1], none).length > 0,
    ).length;
    expect(chainable / NOICHU_WORDS.length).toBeGreaterThan(0.6);
    for (const w of NOICHU_WORDS) expect(w.split(' ')).toHaveLength(2);
  });
  it('câu hỏi: 4 đáp án khác nhau, không trùng câu', () => {
    expect(DT_QUESTIONS.length).toBeGreaterThanOrEqual(120);
    const prompts = new Set<string>();
    for (const [, prompt, ...rest] of DT_QUESTIONS) {
      const opts = rest.slice(0, 4);
      expect(new Set(opts).size).toBe(4);
      expect(prompts.has(prompt)).toBe(false);
      prompts.add(prompt);
    }
  });
  it('cặp từ kẻ lạc: hai từ khác nhau, không trùng cặp', () => {
    expect(KL_PAIRS.length).toBeGreaterThanOrEqual(90);
    const seen = new Set<string>();
    for (const [a, b] of KL_PAIRS) {
      expect(a).not.toBe(b);
      const k = [a, b].sort().join('|');
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
  });
});

describe('âm tiết tiếng Việt', () => {
  it.each([
    'nghiêng',
    'gì',
    'quả',
    'khoẻ',
    'trường',
    'ăn',
    'giếng',
    'bộ',
    'học',
  ])('"%s" hợp lệ', (s) => expect(isSyllable(s)).toBe(true));
  it.each(['asdf', 'xyzw', 'hellooo', 'họcc', 'càt', 'ab1', 'quả̀'])(
    '"%s" không hợp lệ',
    (s) => expect(isSyllable(s)).toBe(false),
  );
});

describe('Nối Chữ Bom', () => {
  const ids = ['a', 'b', 'c'];
  function started(st: Partial<typeof noichuEngine.defaults> = {}) {
    const s = noichuEngine.start(
      players(ids),
      { ...noichuEngine.defaults, ...st },
      ctx(0, ids),
    );
    noichuEngine.tick(s, ctx(3000, ids));
    expect(s.phase).toBe('play');
    return s;
  }
  /** một từ hợp lệ nối được sau từ hiện tại */
  const nextWord = (s: NCState) =>
    continuations(s.word.split(' ')[1], new Set(s.used)).find(
      (w) => !('error' in checkWord(w, s.word, new Set(s.used), 'strict')),
    );

  it('kiểm tra từ: đúng âm tiết đầu, 2 âm tiết, không trùng, có trong từ điển', () => {
    const used = new Set(['bánh mì']);
    expect(checkWord('mì gói', 'bánh mì', used, 'strict')).toEqual({
      word: 'mì gói',
    });
    expect(checkWord('  MÌ   Gói! ', 'bánh mì', used, 'strict')).toEqual({
      word: 'mì gói',
    });
    expect('error' in checkWord('gói mì', 'bánh mì', used, 'strict')).toBe(
      true,
    );
    expect('error' in checkWord('mì', 'bánh mì', used, 'strict')).toBe(true);
    expect('error' in checkWord('bánh mì', 'bánh bánh', used, 'strict')).toBe(
      true,
    );
    expect('error' in checkWord('mì xyzk', 'bánh mì', used, 'open')).toBe(true);
    expect(checkWord('mì tôm', 'bánh mì', used, 'open')).toEqual({
      word: 'mì tôm',
    });
    expect('error' in checkWord('mì tôm', 'bánh mì', used, 'strict')).toBe(
      true,
    );
  });

  it('hai cách đặt dấu (hòa / hoà, thủy / thuỷ) là cùng một từ', () => {
    const none = new Set<string>();
    for (const [prev, text, word] of [
      ['bình hòa', 'hoà bình', 'hòa bình'],
      ['bình hoà', 'hòa bình', 'hòa bình'],
      ['đường thủy', 'thuỷ thủ', 'thủy thủ'],
      ['đường thuỷ', 'thủy thủ', 'thủy thủ'],
    ])
      expect(checkWord(text, prev, none, 'strict')).toEqual({ word });
    // đổi cách đặt dấu không lách được luật "đã dùng rồi"
    expect(
      checkWord('hoà bình', 'bình hòa', new Set(['hòa bình']), 'strict'),
    ).toEqual({ error: 'Từ này đã dùng rồi' });
    // "qu" không phải vần uy; vần đóng giữ nguyên
    expect(['quý', 'hoàn', 'khoẻ', 'loé', 'mùa'].map(unifyTone)).toEqual([
      'quý',
      'hoàn',
      'khỏe',
      'lóe',
      'mùa',
    ]);
  });

  it('luật chặt: từ điển hết từ nối được thì nhận mọi từ có dáng tiếng Việt', () => {
    expect(continuations('xoẹt', new Set())).toEqual([]);
    expect(checkWord('xoẹt qua', 'cái xoẹt', new Set(), 'strict')).toEqual({
      word: 'xoẹt qua',
    });
    expect(
      'error' in checkWord('xoẹt qwzx', 'cái xoẹt', new Set(), 'strict'),
    ).toBe(true);
  });

  it('từ điển mở tiếng Việt (underthesea) được dùng để kiểm tra từ', () => {
    expect(NC_DICT_SIZE).toBeGreaterThan(45000);
    // không có trong bộ tự soạn nhưng có trong từ điển mở
    expect(NOICHU_WORDS.includes('năn nỉ')).toBe(false);
    expect(checkWord('năn nỉ', 'ăn năn', new Set(), 'strict')).toEqual({
      word: 'năn nỉ',
    });
    expect(continuations('giả', new Set()).length).toBeGreaterThan(20);
    // tên riêng / chữ hoa không lọt vào
    expect(inDictionary('hà nội')).toBe(true);
    expect(inDictionary('Hà Nội')).toBe(false);
  });

  it('gõ đúng thì bom chuyền sang người kế tiếp; người khác không gõ được', () => {
    const s = started();
    const holder = s.holder;
    const other = ids.find((i) => i !== holder)!;
    expect(
      noichuEngine.act(s, other, 'submit', { text: 'abc' }, ctx(3100, ids))
        .error,
    ).toBeTruthy();
    const w = nextWord(s)!;
    expect(
      noichuEngine.act(s, holder, 'submit', { text: w }, ctx(3200, ids)).error,
    ).toBeUndefined();
    expect(s.word).toBe(w);
    expect(s.holder).not.toBe(holder);
    expect(s.players.find((p) => p.userId === holder)!.words).toBe(1);
  });

  it('hết giờ lượt thì bom nổ: mất 1 tim, vòng mới bắt đầu ở người kế tiếp', () => {
    const s = started({ turnSeconds: 8, fuse: 'long' });
    const holder = s.holder;
    noichuEngine.tick(s, ctx(3000 + 8000, ids));
    expect(s.phase).toBe('boom');
    expect(s.players.find((p) => p.userId === holder)!.lives).toBe(2);
    noichuEngine.tick(s, ctx(3000 + 8000 + 3500, ids));
    expect(s.phase).toBe('play');
    expect(s.round).toBe(2);
    expect(s.holder).not.toBe(holder);
  });

  it('hết tim bị loại; còn một người là thắng', () => {
    const s = noichuEngine.start(
      players(['a', 'b']),
      { ...noichuEngine.defaults, lives: 2, turnSeconds: 8 },
      ctx(0, ['a', 'b']),
    );
    let t = 3000;
    noichuEngine.tick(s, ctx(t, ['a', 'b']));
    for (let i = 0; i < 10 && !s.over; i++) {
      t += 8000;
      noichuEngine.tick(s, ctx(t, ['a', 'b']));
      t += 3500;
      noichuEngine.tick(s, ctx(t, ['a', 'b']));
    }
    expect(s.over).toBe(true);
    expect(s.winner).toBeTruthy();
    const view = noichuEngine.view(s, 'a', ctx(t, ['a', 'b'])) as {
      ranking: string[];
    };
    expect(view.ranking[0]).toBe(s.winner);
  });

  it('người cầm bom rời phòng: bom sang người khác, không ai mất tim', () => {
    const s = started();
    const holder = s.holder;
    noichuEngine.leave(s, holder, ctx(4000, ids));
    expect(s.holder).not.toBe(holder);
    expect(s.players.filter((p) => !p.left).every((p) => p.lives === 3)).toBe(
      true,
    );
  });

  it('đang gõ chỉ là hiệu ứng tức thời của người cầm bom', () => {
    const s = started();
    const r = noichuEngine.act(
      s,
      s.holder,
      'type',
      { text: 'mì g' },
      ctx(3100, ids),
    );
    expect(r.quiet).toBe(true);
    expect(r.data).toEqual({ text: 'mì g', turnId: s.turnId });
  });
});

describe('Đấu Trí Siêu Tốc', () => {
  const ids = ['a', 'b', 'c'];
  function asked() {
    const s = dautriEngine.start(
      players(ids),
      { count: 10, seconds: 10 },
      ctx(0, ids),
    );
    dautriEngine.tick(s, ctx(3500, ids));
    expect(s.phase).toBe('question');
    return s;
  }
  const wrong = (s: DTState) => (s.questions[s.idx].correct + 1) % 4;

  it('điểm: nhanh hơn nhiều điểm hơn, chuỗi có thưởng, nhân đôi gấp đôi', () => {
    expect(points(1, 1, false)).toBe(1000);
    expect(points(0, 1, false)).toBe(600);
    expect(points(0.5, 3, false)).toBe(900);
    expect(points(0.5, 1, true)).toBe(1600);
  });

  it('không lộ đáp án trước khi công bố; mọi người trả lời xong thì công bố ngay', () => {
    const s = asked();
    const v = dautriEngine.view(s, 'a', ctx(4000, ids)) as {
      correct: number | null;
      question: { options: string[] };
    };
    expect(v.correct).toBeNull();
    expect(v.question.options).toHaveLength(4);
    const q = s.questions[s.idx];
    dautriEngine.act(s, 'a', 'answer', { index: q.correct }, ctx(4000, ids));
    dautriEngine.act(s, 'b', 'answer', { index: wrong(s) }, ctx(6000, ids));
    expect(s.phase).toBe('question');
    expect(
      dautriEngine.act(s, 'a', 'answer', { index: 0 }, ctx(6100, ids)).error,
    ).toBeTruthy();
    dautriEngine.act(s, 'c', 'answer', { index: q.correct }, ctx(9000, ids));
    expect(s.phase).toBe('reveal');
    const a = s.players.find((p) => p.userId === 'a')!;
    const c = s.players.find((p) => p.userId === 'c')!;
    expect(a.score).toBeGreaterThan(c.score);
    expect(s.players.find((p) => p.userId === 'b')!.score).toBe(0);
  });

  it('Loại 2 ẩn đúng 2 đáp án sai, chỉ dùng 1 lần; Nhân đôi phải bật trước khi trả lời', () => {
    const s = asked();
    expect(
      dautriEngine.act(s, 'a', 'half', null, ctx(4000, ids)).error,
    ).toBeUndefined();
    const hidden = s.hidden.a;
    expect(hidden).toHaveLength(2);
    expect(hidden).not.toContain(s.questions[s.idx].correct);
    expect(
      dautriEngine.act(s, 'a', 'answer', { index: hidden[0] }, ctx(4100, ids))
        .error,
    ).toBeTruthy();
    expect(
      dautriEngine.act(s, 'a', 'half', null, ctx(4200, ids)).error,
    ).toBeTruthy();
    dautriEngine.act(s, 'b', 'answer', { index: 0 }, ctx(4300, ids));
    expect(
      dautriEngine.act(s, 'b', 'double', null, ctx(4400, ids)).error,
    ).toBeTruthy();
    expect(
      dautriEngine.act(s, 'c', 'double', null, ctx(4400, ids)).error,
    ).toBeUndefined();
  });

  it('đi hết số câu thì kết thúc', () => {
    const s = asked();
    let t = 3500;
    for (let i = 0; i < 40 && !s.over; i++) {
      t = s.phaseUntil;
      dautriEngine.tick(s, ctx(t, ids));
    }
    expect(s.over).toBe(true);
    expect(s.idx).toBe(10);
  });

  it('người mất kết nối không làm cả phòng phải chờ', () => {
    const s = asked();
    const q = s.questions[s.idx];
    dautriEngine.act(
      s,
      'a',
      'answer',
      { index: q.correct },
      ctx(4000, ['a', 'b']),
    );
    dautriEngine.act(
      s,
      'b',
      'answer',
      { index: q.correct },
      ctx(4100, ['a', 'b']),
    );
    expect(s.phase).toBe('reveal');
  });
});

describe('Ai Là Kẻ Lạc?', () => {
  it('số kẻ lạc theo số người; chặn nói thẳng từ', () => {
    expect(spyCount(3)).toBe(1);
    expect(spyCount(6)).toBe(1);
    expect(spyCount(7)).toBe(2);
    expect(leaks('món này ăn sáng ngon lắm, phở mà', 'Phở')).toBe(true);
    expect(leaks('đi trời mưa thì cần', 'Ô (dù)')).toBe(false);
    expect(leaks('che mưa bằng cái du', 'Ô (dù)')).toBe(true);
    expect(leaks('ông bà hay dùng', 'Ô (dù)')).toBe(false);
  });

  const ids = ['a', 'b', 'c', 'd'];
  function started(st: Partial<typeof kelacEngine.defaults> = {}) {
    const s = kelacEngine.start(
      players(ids),
      { ...kelacEngine.defaults, ...st },
      ctx(0, ids, seeded(3)),
    );
    kelacEngine.tick(s, ctx(7000, ids));
    expect(s.phase).toBe('clue');
    return s;
  }
  const allClues = (s: KLState, t: number) => {
    for (const uid of s.order.slice()) {
      const r = kelacEngine.act(
        s,
        uid,
        'clue',
        { text: 'gợi ý chung chung' },
        ctx(t, ids),
      );
      expect(r.error).toBeUndefined();
    }
  };

  it('chia vai: 1 kẻ lạc, mỗi người chỉ thấy từ của mình, không thấy vai người khác', () => {
    const s = started();
    expect(s.players.filter((p) => p.role === 'lac')).toHaveLength(1);
    const spy = s.players.find((p) => p.role === 'lac')!;
    const civ = s.players.find((p) => p.role === 'dan')!;
    const vs = kelacEngine.view(s, spy.userId, ctx(7000, ids)) as {
      me: { word: string };
      players: { role: string | null }[];
      words: unknown;
    };
    const vc = kelacEngine.view(s, civ.userId, ctx(7000, ids)) as {
      me: { word: string };
    };
    expect(vs.me.word).toBe(s.words.lac);
    expect(vc.me.word).toBe(s.words.dan);
    expect(vs.words).toBeNull();
    expect(vs.players.every((p) => p.role === null)).toBe(true);
  });

  it('gợi ý theo lượt; xong lượt thì bỏ phiếu; loại trúng kẻ lạc thì dân thắng', () => {
    const s = started();
    const first = s.order[0];
    const second = s.order[1];
    expect(
      kelacEngine.act(s, second, 'clue', { text: 'x' }, ctx(7100, ids)).error,
    ).toBeTruthy();
    allClues(s, 7200);
    expect(s.phase).toBe('vote');
    expect(first).toBeTruthy();
    const spy = s.players.find((p) => p.role === 'lac')!.userId;
    for (const uid of ids) {
      const target = uid === spy ? ids.find((i) => i !== spy)! : spy;
      kelacEngine.act(s, uid, 'vote', { target }, ctx(8000, ids));
    }
    expect(s.phase).toBe('result');
    expect(s.result!.out).toBe(spy);
    kelacEngine.tick(s, ctx(8000 + 7000, ids));
    expect(s.over).toBe(true);
    expect(s.winner).toBe('dan');
    expect(
      s.players.filter((p) => p.role === 'dan').every((p) => p.score === 2),
    ).toBe(true);
  });

  it('phiếu hoà thì không ai bị loại; kẻ lạc trụ đến khi bằng số dân thì thắng', () => {
    const s = started();
    allClues(s, 7200);
    // 2 phiếu cho mỗi người khác nhau -> hoà
    const [a, b, c, d] = s.order;
    kelacEngine.act(s, a, 'vote', { target: b }, ctx(8000, ids));
    kelacEngine.act(s, b, 'vote', { target: a }, ctx(8000, ids));
    kelacEngine.act(s, c, 'vote', { target: a }, ctx(8000, ids));
    kelacEngine.act(s, d, 'vote', { target: b }, ctx(8000, ids));
    expect(s.result!.out).toBeNull();
    // các vòng sau: loại dân cho tới khi kẻ lạc bằng dân
    let t = 15000;
    for (let round = 0; round < 6 && !s.over; round++) {
      kelacEngine.tick(s, ctx(t, ids));
      if (s.over) break;
      const alive = s.players.filter((p) => p.alive);
      allClues(s, t + 100);
      const civ = alive.find((p) => p.role === 'dan')!.userId;
      for (const p of alive) {
        const target =
          p.userId === civ ? alive.find((x) => x.userId !== civ)!.userId : civ;
        kelacEngine.act(s, p.userId, 'vote', { target }, ctx(t + 200, ids));
      }
      t += 8000;
      kelacEngine.tick(s, ctx(t, ids));
    }
    expect(s.over).toBe(true);
    expect(s.winner).toBe('lac');
  });

  it('không được nói thẳng từ; người đã bị loại không gợi ý / bỏ phiếu được', () => {
    const s = started();
    const speaker = s.order[0];
    const p = s.players.find((x) => x.userId === speaker)!;
    const word = p.role === 'dan' ? s.words.dan : s.words.lac;
    expect(
      kelacEngine.act(
        s,
        speaker,
        'clue',
        { text: `nó là ${word}` },
        ctx(7100, ids),
      ).error,
    ).toBeTruthy();
  });

  it('người nói mất kết nối thì bỏ lượt ngay', () => {
    const s = started();
    const first = s.order[0];
    kelacEngine.tick(
      s,
      ctx(
        7500,
        ids.filter((i) => i !== first),
      ),
    );
    expect(s.order[s.speaker]).not.toBe(first);
    expect(s.clues[0].text).toContain('bỏ lượt');
  });
});

describe('PartyRoomService', () => {
  it('tạo phòng, đủ người mới bắt đầu, người vào giữa ván chỉ được xem, hết ván chuyển finished', () => {
    const svc = new PartyRoomService(noichuEngine);
    let t = 1000;
    svc.now = () => t;
    svc.rng = seeded(1);
    const room = svc.create(
      { userId: 'a', name: 'A', socketId: null },
      { lives: 2, bogus: 1 },
    );
    expect(room.settings.lives).toBe(2);
    expect(svc.startGame(room)).toBe(false);
    svc.addPlayer(room, { userId: 'b', name: 'B', socketId: null });
    expect(svc.startGame(room)).toBe(true);
    svc.addPlayer(room, { userId: 'c', name: 'C', socketId: null });
    const late = room.match!.players.find((p) => p.userId === 'c')!;
    expect(late.spectator).toBe(true);
    expect(svc.act(room, 'c', 'submit', { text: 'x y' }).error).toBeTruthy();
    // b rời -> còn 1 người -> hết ván
    svc.removeUser(room, 'b');
    expect(room.match!.over).toBe(true);
    expect(room.status).toBe('finished');
    expect(svc.drainLog(room).length).toBeGreaterThan(0);
    expect(svc.drainLog(room)).toEqual([]);
    t += 1;
  });
});
