import { GiuthanhRoomService } from './giuthanh-room.service';

const u = (id: string) => ({ userId: id, name: id, socketId: `s-${id}` });

describe('GiuthanhRoomService', () => {
  let svc: GiuthanhRoomService;
  beforeEach(() => {
    svc = new GiuthanhRoomService();
  });

  it('tạo phòng, khách vào, tối đa 2 người', () => {
    const room = svc.create(u('a'));
    expect(room.code).toHaveLength(5);
    expect(svc.get(room.code)).toBe(room);
    expect(svc.addPlayer(room, u('b'))).toBe(true);
    expect(svc.addPlayer(room, u('c'))).toBe(false);
    expect(svc.getRoomOfUser('b')).toBe(room);
    expect(svc.guest(room)?.userId).toBe('b');
  });

  it('chỉ bắt đầu khi đủ 2 người và khách sẵn sàng', () => {
    const room = svc.create(u('a'));
    expect(svc.startBlocker(room)).toBe('Cần đủ 2 người');
    svc.addPlayer(room, u('b'));
    expect(svc.startBlocker(room)).toBe('Đối thủ chưa sẵn sàng');
    svc.setReady(room, 'b', true);
    expect(svc.startBlocker(room)).toBeNull();
    svc.start(room);
    expect(room.status).toBe('playing');
  });

  it('chủ phòng rời: người còn lại thành chủ, phòng về chờ', () => {
    const room = svc.create(u('a'));
    svc.addPlayer(room, u('b'));
    svc.setReady(room, 'b', true);
    svc.start(room);
    expect(svc.removeUser(room, 'a')).toBe(false);
    expect(room.hostId).toBe('b');
    expect(room.status).toBe('lobby');
    expect(svc.getRoomOfUser('a')).toBeUndefined();
  });

  it('phòng ghép nhanh: khách sẵn sàng sẵn; có người rời thì giải tán', () => {
    const room = svc.create(u('a'), true);
    svc.addPlayer(room, u('b'));
    expect(svc.startBlocker(room)).toBeNull();
    expect(svc.removeUser(room, 'b')).toBe(true);
    expect(svc.get(room.code)).toBeUndefined();
    expect(svc.getRoomOfUser('a')).toBeUndefined();
  });

  it('mã phòng được chuẩn hoá', () => {
    expect(svc.normalizeCode('  ab12c ')).toBe('AB12C');
    expect(svc.normalizeCode(42)).toBe('');
  });
});
