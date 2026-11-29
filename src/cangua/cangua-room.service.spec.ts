import { CaNguaRoomService } from './cangua-room.service';
import { ROLL_ANIM_MS } from './shared/game';

const mk = (bots = 2) => {
  const svc = new CaNguaRoomService();
  let seed = 3;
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
  return { svc, room, step, tick: (ms: number) => (clock += ms) };
};

describe('CaNguaRoomService', () => {
  it('máy / hết giờ đi thay tới hết ván; người thắng +1 và lắc trước ván sau', () => {
    const { svc, room, step } = mk();
    for (let g = 0; g < 5; g++) {
      svc.startGame(room);
      let k = 0;
      while (room.status === 'playing' && step())
        if (++k > 20000) throw new Error('ván không kết thúc');
      expect(room.match!.state.phase).toBe('over');
    }
    expect(Object.values(room.scores).reduce((a, b) => a + b, 0)).toBe(5);
    const w = room.lastWinner!;
    svc.startGame(room);
    expect(room.match!.players[room.match!.state.turn]).toBe(w);
  });

  it('chờ hoạt cảnh: vừa lắc xong chưa cho đi ngay; nước đi chỉ gửi cho người tới lượt', () => {
    const { svc, room, tick } = mk(0);
    svc.updateSettings(room, { oneOrSix: true });
    svc.startGame(room);
    const m = room.match!;
    const me = m.players[m.state.turn];
    const other = me === 'a' ? 'b' : 'a';
    expect(svc.act(room, other, { kind: 'roll', seq: m.seq }).ok).toBe(false);
    // ép lắc ra đôi 6 để có nước đi
    svc.rng = () => 0.99;
    expect(svc.act(room, me, { kind: 'roll', seq: m.seq }).ok).toBe(true);
    expect(m.state.dice).toEqual([6, 6]);
    expect(m.readyAt).toBeGreaterThanOrEqual(svc.now() + ROLL_ANIM_MS);
    const horse = m.state.moves[0].horse;
    const early = svc.act(room, me, {
      kind: 'move',
      horse,
      die: 6,
      seq: m.seq,
    });
    expect(early.ok ? '' : early.error).toMatch(/hoạt cảnh/);
    expect(svc.snapshotFor(room, me)!.moves.length).toBeGreaterThan(0);
    expect(svc.snapshotFor(room, other)!.moves).toEqual([]);
    tick(ROLL_ANIM_MS + 200);
    expect(
      svc.act(room, me, { kind: 'move', horse, die: 6, seq: m.seq }).ok,
    ).toBe(true);
  });
});
