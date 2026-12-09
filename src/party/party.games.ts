import { dautriEngine } from './engines/dautri';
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
