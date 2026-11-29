import { LotoRoomService } from './loto-room.service';
import { findLine } from './shared/game';
import { speechMs, VOICE_LEAD_MS, VOICE_TAIL_MS } from './shared/pace';

const mk = (bots = 3) => {
  const svc = new LotoRoomService();
  let seed = 5;
  svc.rng = () =>
    (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
  let clock = 1_000_000;
  svc.now = () => clock;
  const room = svc.create({ userId: 'a', name: 'An', socketId: 's1' });
  svc.addPlayer(room, { userId: 'b', name: 'Bình', socketId: 's2' });
  for (let i = 0; i < bots; i++) svc.addBot(room, 'fast');
  /** Chạy việc kế tiếp, cho đồng hồ nhảy tới giờ của việc đó */
  const step = () => {
    const p = svc.plan(room);
    if (!p) return false;
    clock += p.wait;
    expect(p.run()).toBe(true);
    return true;
  };
  return { svc, room, step };
};

describe('LotoRoomService', () => {
  it('chia tờ theo cài đặt; mỗi người chỉ thấy tờ của mình', () => {
    const { svc, room } = mk();
    svc.updateSettings(room, { tickets: 3, bet: 20 });
    svc.startGame(room);
    const s = room.match!.state;
    expect(s.tickets.map((t) => t.length)).toEqual([3, 3, 3, 3, 3]);
    const snap = svc.snapshotFor(room, 'a')!;
    expect(snap.tickets).toEqual(s.tickets[0]);
    expect(snap.ticketCounts).toEqual([3, 3, 3, 3, 3]);
    expect(snap.bet).toBe(20);
    expect(JSON.stringify(snap)).not.toContain(JSON.stringify(s.tickets[1]));
    expect(JSON.stringify(snap)).not.toContain(JSON.stringify(s.bag));
  });

  it('rao số theo nhịp, máy tự kinh, chốt sổ, chia hũ (tổng xu = 0)', () => {
    const { svc, room, step } = mk();
    for (let g = 0; g < 15; g++) {
      svc.startGame(room);
      let n = 0;
      while (room.status === 'playing' && step())
        if (++n > 500) throw new Error('ván không kết thúc');
      expect(room.status).toBe('finished');
      const s = room.match!.state;
      expect(s.phase).toBe('over');
      expect(s.winners.length).toBeGreaterThan(0);
      for (const w of s.winners) expect(room.match!.bots[w.seat]).toBeTruthy();
    }
    const total = Object.values(room.scores).reduce((x, y) => x + y, 0);
    expect(total).toBe(0);
  });

  it('người kinh sai bị phạt; kinh đúng thì vào danh sách thắng', () => {
    const { svc, room, step } = mk(0);
    svc.startGame(room);
    const r = svc.kinh(room, 'a');
    expect(r.ok).toBe(false);
    expect(svc.snapshotFor(room, 'a')!.blockedFor).toBe(3);
    // rao tới khi 'a' đủ hàng (không có máy nên không ai kinh trước)
    while (!findLine(room.match!.state, 0)) step();
    expect(svc.kinh(room, 'a').ok).toBe(true);
    expect(room.match!.state.phase).toBe('closing');
    expect(svc.snapshotFor(room, 'b')!.closeAt).not.toBeNull();
    step();
    expect(room.status).toBe('finished');
    expect(room.scores.a).toBeGreaterThan(0);
    expect(room.scores.a + room.scores.b).toBe(0);
  });
  it('server chọn câu đọc cho mỗi số và chỉ rao số kế khi đã đọc xong', () => {
    const { svc, room } = mk(0);
    svc.updateSettings(room, { speed: 'fast' });
    svc.startGame(room);
    let clock = 0;
    svc.now = () => clock;
    room.match!.nextCallAt = 0;
    for (let k = 0; k < 20; k++) {
      const m = room.match!;
      if (m.state.phase !== 'playing') break;
      clock = m.nextCallAt;
      const since = m.state.evId;
      expect(svc.plan(room)!.run()).toBe(true);
      const fresh = m.state.events.filter((e) => e.id > since);
      const call = fresh.find((e) => e.kind === 'call')!;
      expect(call.voice).toEqual([`num-${call.number}`]);
      const spoken = fresh.reduce((a, e) => a + speechMs(e.voice ?? []), 0);
      expect(m.nextCallAt - clock).toBeGreaterThanOrEqual(
        VOICE_LEAD_MS + spoken + VOICE_TAIL_MS,
      );
      const snap = svc.snapshotFor(room, 'a')!;
      expect(snap.events.find((e) => e.id === call.id)!.voice).toEqual(
        call.voice,
      );
    }
  });
});
