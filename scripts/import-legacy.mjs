// 구 블로그(Cloudflare Worker KV) 통계를 새 Redis로 옮김. 다시 돌려도 같은 결과(HSET).
// 사용: KV_REST_API_URL=… KV_REST_API_TOKEN=… node scripts/import-legacy.mjs
import { redis } from '../api/_redis.js';

const START = '2026-10-15';  // api/admin.js 와 같아야 함
const old = await (await fetch('https://hince-proxy.iaseo.workers.dev/views')).json();
const nt = uuid => `nt-${uuid.replaceAll('-', '')}`;
const avg = id => { const c = +old[`duration:${id}:count`] || 0; return c ? +old[`duration:${id}:total`] / c : 0; };

// 1) 전체 누적 → legacy 해시 ('전체 기간'에서만 더해짐)
const legacy = {
  view: 0, apply: +old['careers:total'] || 0, 'ap:nav': +old['careers:from:nav'] || 0,
  'dev:pc': +old['device:pc'] || 0, 'dev:mobile': +old['device:mobile'] || 0,
  'ref:careers': +old['ref:careers'] || 0, 'ref:direct': +old['ref:direct'] || 0, 'ref:other': +old['ref:other'] || 0,
};
for (const [k, v] of Object.entries(old)) {
  const id = k.match(/^view:(.+)$/)?.[1];
  if (!id) continue;
  legacy.view += +v;
  legacy[`v:${nt(id)}`] = +v;
  legacy[`sec:${nt(id)}`] = Math.round(avg(id) * v);
}

// 2) 날짜별 기록 → d:<날짜> (새 블로그 시작 전 날짜만). old=1 은 '끝까지 읽음' 계산에서 빼라는 표시
const days = {};
for (const [k, v] of Object.entries(old)) {
  let m;
  if ((m = k.match(/^day:(\d{4}-\d\d-\d\d)$/))) (days[m[1]] ||= {}).view = +v;
  else if ((m = k.match(/^day:(\d{4}-\d\d-\d\d):(.+)$/))) Object.assign(days[m[1]] ||= {}, { [`v:${nt(m[2])}`]: +v, [`sec:${nt(m[2])}`]: Math.round(avg(m[2]) * v) });
  else if ((m = k.match(/^careers:day:(\d{4}-\d\d-\d\d)$/))) Object.assign(days[m[1]] ||= {}, { apply: +v, 'ap:nav': +v });
}
const cmds = [['DEL', 'legacy'], ['HSET', 'legacy', ...Object.entries(legacy).flat()]];
for (const [d, f] of Object.entries(days)) {
  if (d >= START) continue;
  cmds.push(['HSET', `d:${d}`, ...Object.entries({ ...f, old: 1 }).flat()], ['EXPIRE', `d:${d}`, 60 * 60 * 24 * 400]);
}
await redis(cmds);
console.log(`legacy: 조회 ${legacy.view}, 채용 클릭 ${legacy.apply} / 날짜별 ${Object.keys(days).filter(d => d < START).length}일`);
