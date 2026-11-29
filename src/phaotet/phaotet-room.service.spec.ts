import { PhaoTetRoomService } from './phaotet-room.service';
import { kindOf } from './shared/game';

const mk = (bots = 2) => {
  const svc = new PhaoTetRoomService();
  let seed = 9;
  svc.rng = () =>
    (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
  const room = svc.create({ userId: 'a', name: 'An', socketId: 's1' });
  svc.addPlayer(room, { userId: 'b', name: 'Bình', socketId: 's2' });
  for (let i = 0; i < bots; i++) svc.addBot(room, 'hard');
  return { svc, room };
};

/** Chạy hết các việc tự động (máy / hết giờ / hết thời gian can) cho tới hết ván */
const runToEnd = (
  svc: PhaoTetRoomService,
  room: ReturnType<typeof mk>['room'],
) => {
  let steps = 0;
  for (;;) {
    const plan = svc.plan(room, [0, 0]);
    if (!plan) break;
    expect(plan.run()).toBe(true);
    if (++steps > 3000) throw new Error('ván không kết thúc');
  }
};

describe('PhaoTetRoomService', () => {
  it('chia 7 lá mỗi người; mỗi người chỉ thấy bài của mình', () => {
    const { svc, room } = mk();
    svc.startGame(room);
    const s = room.match!.state;
    expect(s.hands.map((h) => h.length)).toEqual([7, 7, 7, 7]);
    const snap = svc.snapshotFor(room, 'a')!;
    expect(snap.mySeat).toBe(0);
    expect(snap.hand).toEqual(s.hands[0]);
    expect(snap.counts).toEqual([7, 7, 7, 7]);
    expect(snap.bombs).toBe(3);
    expect(JSON.stringify(snap)).not.toContain(JSON.stringify(s.hands[1]));
    expect(JSON.stringify(snap)).not.toContain(JSON.stringify(s.pile));
  });

  it('máy / hết giờ đánh thay tới hết ván; người thắng +1 và đi trước ván sau', () => {
    const { svc, room } = mk();
    for (let g = 0; g < 10; g++) {
      svc.startGame(room);
      runToEnd(svc, room);
      expect(room.status).toBe('finished');
      const m = room.match!;
      expect(m.state.alive.filter(Boolean)).toHaveLength(1);
    }
    const total = Object.values(room.scores).reduce((x, y) => x + y, 0);
    expect(total).toBe(10);
    const winner = room.lastWinner!;
    svc.startGame(room);
    expect(room.match!.players[room.match!.state.turn]).toBe(winner);
  });

  it('Can: kiểm tra reactId; Can lên Can đảo lại; hết thời gian thì thực hiện', () => {
    const { svc, room } = mk(0);
    svc.startGame(room);
    const m = room.match!;
    const s = m.state;
    // dựng tay bài: người đi có Bói, người kia có Can
    const pool = [...s.pile];
    const boi = pool.find((c) => kindOf(c) === 'boi');
    const can = [...s.hands.flat(), ...pool].find((c) => kindOf(c) === 'can');
    if (boi === undefined || can === undefined) return;
    const turn = s.turn;
    const other = 1 - turn;
    const strip = (c: number) => {
      s.pile = s.pile.filter((x) => x !== c);
      s.hands = s.hands.map((h) => h.filter((x) => x !== c));
    };
    strip(boi);
    strip(can);
    s.hands[turn].push(boi);
    s.hands[other].push(can);
    const ids = [m.players[turn], m.players[other]];
    const seq = m.seq;
    expect(svc.act(room, ids[0], { kind: 'play', cards: [boi], seq }).ok).toBe(
      true,
    );
    expect(m.state.phase).toBe('react');
    expect(svc.snapshotFor(room, ids[1])!.canCan).toBe(true);
    expect(svc.snapshotFor(room, ids[1])!.reactDeadline).not.toBeNull();
    const rid = m.state.reactId;
    expect(svc.act(room, ids[1], { kind: 'can', reactId: rid - 1 }).ok).toBe(
      false,
    );
    expect(svc.act(room, ids[1], { kind: 'can', reactId: rid }).ok).toBe(true);
    expect(m.state.pending!.cancelled).toBe(true);
    const plan = svc.plan(room, [0, 0])!;
    expect(plan.run()).toBe(true);
    expect(m.state.phase).toBe('play');
    expect(m.state.events.at(-1)!.kind).toBe('nullified');
  });

  it('người rời giữa ván: máy đánh thay tới hết', () => {
    const { svc, room } = mk(1);
    svc.startGame(room);
    svc.replaceWithBot(room, 'b');
    expect(room.match!.names.some((n) => n.includes('máy đánh thay'))).toBe(
      true,
    );
    runToEnd(svc, room);
    expect(room.status).toBe('finished');
  });
});
