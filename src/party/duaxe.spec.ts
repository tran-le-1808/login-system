import { duaxeEngine, RC_GRID, type RCState } from './engines/duaxe';
import type { EngineCtx } from './party.types';

const ctx = (now: number, ids: string[], seed = 0.3): EngineCtx => ({
  now,
  rng: () => seed,
  connected: new Set(ids),
});
const players = (ids: string[]) =>
  ids.map((id) => ({ userId: id, name: id.toUpperCase() }));
const kartOf = (s: RCState, id: string) => s.karts.find((k) => k.id === id)!;

describe('Đua Xe Đồ Chơi 3D (máy chủ)', () => {
  it('điền xe máy cho đủ 4 chỗ; chơi một mình luôn có xe máy; người đầu chạy hộ xe máy', () => {
    const s = duaxeEngine.start(
      players(['a', 'b']),
      { ...duaxeEngine.defaults, bots: true },
      ctx(0, ['a', 'b']),
    );
    expect(s.karts).toHaveLength(RC_GRID);
    expect(s.karts.filter((k) => k.bot)).toHaveLength(2);
    expect(s.karts.filter((k) => k.bot).every((k) => k.owner === 'a')).toBe(
      true,
    );
    const noBots = duaxeEngine.start(
      players(['a', 'b']),
      { ...duaxeEngine.defaults, bots: false },
      ctx(0, ['a', 'b']),
    );
    expect(noBots.karts).toHaveLength(2);
    const solo = duaxeEngine.start(
      players(['a']),
      { ...duaxeEngine.defaults, bots: false },
      ctx(0, ['a']),
    );
    expect(solo.karts).toHaveLength(RC_GRID);
  });

  it('đếm ngược theo giờ máy chủ rồi xuất phát', () => {
    const s = duaxeEngine.start(
      players(['a', 'b']),
      duaxeEngine.defaults,
      ctx(1000, ['a', 'b']),
    );
    expect(s.phase).toBe('countdown');
    expect(duaxeEngine.deadline(s)).toBe(s.startAt);
    duaxeEngine.tick(s, ctx(s.startAt - 1, ['a', 'b']));
    expect(s.phase).toBe('countdown');
    duaxeEngine.tick(s, ctx(s.startAt, ['a', 'b']));
    expect(s.phase).toBe('race');
  });

  it('vị trí: chỉ chuyển tiếp xe của mình (và xe máy nếu đang chạy hộ), bỏ dữ liệu bậy', () => {
    const s = duaxeEngine.start(
      players(['a', 'b']),
      duaxeEngine.defaults,
      ctx(0, ['a', 'b']),
    );
    const bot = s.karts.find((k) => k.bot)!;
    const r = duaxeEngine.act(
      s,
      'a',
      'pos',
      {
        t: 1.5,
        k: [
          ['a', 1, 2, 0.1, 20, 55, 0],
          [bot.id, 3, 4, 0.2, 18, 40, 0],
          ['b', 9, 9, 0, 0, 999, 0], // không phải xe của a
          ['a', 'x', 2, 0, 0, 0, 0], // sai kiểu
        ],
      },
      ctx(100, ['a', 'b']),
    );
    expect(r.quiet).toBe(true);
    expect((r.data as { pos: unknown[] }).pos).toHaveLength(2);
    expect(kartOf(s, 'a').progress).toBe(55);
    expect(kartOf(s, 'b').progress).toBe(0);
    // b không chạy hộ nên không gửi được vị trí xe máy
    const rb = duaxeEngine.act(
      s,
      'b',
      'pos',
      { k: [[bot.id, 0, 0, 0, 0, 1, 0]] },
      ctx(100, ['a', 'b']),
    );
    expect((rb.data as { pos: unknown[] }).pos).toHaveLength(0);
  });

  it('về đích: thời gian theo giờ máy chủ, thứ tự đúng; mọi người về hết thì kết thúc, xe máy xếp theo quãng đường', () => {
    const s = duaxeEngine.start(
      players(['a', 'b']),
      duaxeEngine.defaults,
      ctx(0, ['a', 'b']),
    );
    const ids = ['a', 'b'];
    duaxeEngine.tick(s, ctx(s.startAt, ids));
    const bots = s.karts.filter((k) => k.bot);
    bots[0].progress = 100;
    bots[1].progress = 300;
    expect(
      duaxeEngine.act(
        s,
        'b',
        'finish',
        { id: 'b', time: 1 },
        ctx(s.startAt + 60_000, ids),
      ).error,
    ).toBeUndefined();
    expect(kartOf(s, 'b').finish).toBe(60);
    expect(s.over).toBe(false);
    expect(
      duaxeEngine.act(
        s,
        'b',
        'finish',
        { id: 'a' },
        ctx(s.startAt + 61_000, ids),
      ).error,
    ).toBeTruthy();
    duaxeEngine.act(
      s,
      'a',
      'finish',
      { id: 'a' },
      ctx(s.startAt + 62_000, ids),
    );
    expect(s.over).toBe(true);
    expect(s.order).toEqual(['b', 'a', bots[1].id, bots[0].id]);
  });

  it('người đầu tiên về đích xong 30 giây thì chốt kết quả dù người khác chưa về', () => {
    const s = duaxeEngine.start(
      players(['a', 'b']),
      duaxeEngine.defaults,
      ctx(0, ['a', 'b']),
    );
    const ids = ['a', 'b'];
    duaxeEngine.tick(s, ctx(s.startAt, ids));
    duaxeEngine.act(
      s,
      'a',
      'finish',
      { id: 'a' },
      ctx(s.startAt + 50_000, ids),
    );
    expect(duaxeEngine.deadline(s)).toBe(s.startAt + 80_000);
    duaxeEngine.tick(s, ctx(s.startAt + 80_000, ids));
    expect(s.over).toBe(true);
    expect(s.order[0]).toBe('a');
  });

  it('người chạy hộ xe máy rời đi: người khác nhận chạy hộ', () => {
    const s = duaxeEngine.start(
      players(['a', 'b']),
      duaxeEngine.defaults,
      ctx(0, ['a', 'b']),
    );
    duaxeEngine.leave(s, 'a', ctx(10, ['b']));
    expect(s.simHost).toBe('b');
    expect(s.karts.filter((k) => k.bot).every((k) => k.owner === 'b')).toBe(
      true,
    );
    expect(s.over).toBe(false);
    duaxeEngine.leave(s, 'b', ctx(20, []));
    expect(s.over).toBe(true);
  });

  it('sự kiện vật phẩm chỉ chuyển tiếp khi đang đua và đúng chủ xe', () => {
    const s = duaxeEngine.start(
      players(['a', 'b']),
      duaxeEngine.defaults,
      ctx(0, ['a', 'b']),
    );
    expect(
      duaxeEngine.act(
        s,
        'a',
        'ev',
        { type: 'box', box: 1 },
        ctx(10, ['a', 'b']),
      ).data,
    ).toBeUndefined();
    duaxeEngine.tick(s, ctx(s.startAt, ['a', 'b']));
    expect(
      duaxeEngine.act(
        s,
        'a',
        'ev',
        { type: 'box', box: 1 },
        ctx(s.startAt + 1, ['a', 'b']),
      ).data,
    ).toEqual({ ev: { type: 'box', box: 1 } });
    expect(
      duaxeEngine.act(
        s,
        'a',
        'ev',
        { type: 'hit', kart: 'b' },
        ctx(s.startAt + 1, ['a', 'b']),
      ).data,
    ).toBeUndefined();
    expect(
      duaxeEngine.act(
        s,
        'a',
        'ev',
        { pad: 'x'.repeat(700) },
        ctx(s.startAt + 1, ['a', 'b']),
      ).data,
    ).toBeUndefined();
  });
});
