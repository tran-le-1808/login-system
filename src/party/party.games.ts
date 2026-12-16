import { dautriEngine } from './engines/dautri';
import { duaxeEngine } from './engines/duaxe';
import { duoihinhEngine } from './engines/duoihinh';
import { kelacEngine } from './engines/kelac';
import { noichuEngine } from './engines/noichu';
import { createPartyGateway } from './party.gateway';

/** Nối Chữ Bom — sự kiện nb:* */
export const NoiChuGateway = createPartyGateway({
  prefix: 'nb',
  label: 'NoiChuBom',
  engine: noichuEngine,
  quick: { size: 8, startAt: 4, fillMs: 8000 },
});

/** Đấu Trí Siêu Tốc — sự kiện dt:* */
export const DauTriGateway = createPartyGateway({
  prefix: 'dt',
  label: 'DauTri',
  engine: dautriEngine,
  quick: { size: 10, startAt: 4, fillMs: 8000 },
});

/** Ai Là Kẻ Lạc? — sự kiện kl:* */
export const KeLacGateway = createPartyGateway({
  prefix: 'kl',
  label: 'KeLac',
  engine: kelacEngine,
  quick: { size: 8, startAt: 5, fillMs: 10000 },
});

/** Đua Xe Đồ Chơi 3D — sự kiện rc:* (vị trí xe gửi ~12 lần/giây) */
export const DuaXeGateway = createPartyGateway({
  prefix: 'rc',
  label: 'DuaXe',
  engine: duaxeEngine,
  quick: { size: 4, startAt: 2, fillMs: 6000 },
  actPerSec: 60,
});

/** Đuổi Hình Bắt Chữ — sự kiện dh:* */
export const DuoiHinhGateway = createPartyGateway({
  prefix: 'dh',
  label: 'DuoiHinh',
  engine: duoihinhEngine,
  quick: { size: 10, startAt: 4, fillMs: 8000 },
});
