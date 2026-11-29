import { PokerRoomService } from './poker-room.service';

const mk = (bots = 3) => {
  const svc = new PokerRoomService();
  let seed = 7;
  svc.rng = () =>
    (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
  let clock = 1_000_000;
  svc.now = () => clock;
  const room = svc.create({ userId: 'a', name: 'An', socketId: 's1' });
  svc.addPlayer(room, { userId: 'b', name: 'Bình', socketId: 's2' });
  for (let i = 0; i < bots; i++) svc.addBot(room, 'hard');
  const step = () => {
    const p = svc.plan(room, [0, 0]);
    if (!p) return false;
    clock += p.wait;
    expect(p.run()).toBe(true);
    return true;
  };
  return { svc, room, step };
};

describe('PokerRoomService', () => {
  it('chia 2 lá mỗi người; chỉ thấy bài tẩy của mình', () => {
    const { svc, room } = mk();
    svc.updateSettings(room, { blinds: 2, buyIn: 2000 });
    svc.startGame(room);
    const s = room.match!.state;
    expect(s.hole.every((h) => h.length === 2)).toBe(true);
    expect(s.blinds).toEqual({ sb: 25, bb: 50 });
    const snap = svc.snapshotFor(room, 'a')!;
    expect(snap.hole[0]).toEqual(s.hole[0]);
    expect(snap.hole.slice(1).every((h) => h === null)).toBe(true);
    expect(JSON.stringify(snap)).not.toContain(JSON.stringify(s.deck));
  });

  it('chạy 40 ván liền (máy + người hết giờ): tổng chip = tổng mua vào, lãi/lỗ tổng = 0, xoay nút chia', () => {
    const { svc, room, step } = mk();
    svc.startGame(room);
    const dealers = new Set<number>();
    while (room.match!.state.handNo < 40) {
      dealers.add(room.match!.state.dealer);
      expect(step()).toBe(true);
      const m = room.match!;
      const total =
        m.state.stacks.reduce((a, b) => a + b, 0) +
        m.state.contrib.reduce((a, b) => a + b, 0) * (m.state.done ? 0 : 1);
      expect(total).toBe(m.buyIns.reduce((a, b) => a + b, 0));
    }
    expect(dealers.size).toBeGreaterThan(2);
    const snap = svc.snapshotFor(room, 'a')!;
    expect(snap.scores.reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('người hết giờ: Xem nếu được, không thì Bỏ bài; thao tác sai bị từ chối', () => {
    const { svc, room } = mk(0);
    svc.startGame(room);
    const m = room.match!;
    const who = m.players[m.state.toAct];
    const other = who === 'a' ? 'b' : 'a';
    expect(
      svc.act(room, other, { action: { kind: 'call' }, seq: m.seq }).ok,
    ).toBe(false);
    expect(
      svc.act(room, who, { action: { kind: 'dance' }, seq: m.seq }).ok,
    ).toBe(false);
    expect(
      svc.act(room, who, { action: { kind: 'call' }, seq: m.seq - 1 }).ok,
    ).toBe(false);
    // hai người: nút (mù nhỏ) phải theo hoặc bỏ -> hết giờ thì bỏ bài
    const plan = svc.plan(room, [0, 0])!;
    expect(plan.run()).toBe(true);
    expect(room.match!.state.done).toBe(true);
    expect(room.status).toBe('finished');
  });
});
