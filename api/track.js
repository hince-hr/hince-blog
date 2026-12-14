import { redis, kst, day } from './_redis.js';

const TTL = 60 * 60 * 24 * 400;  // 일별 기록은 400일 보관
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|vercel/i;
const ID = /^(nt|li)-[\w-]{1,40}$/;
const AP_FROM = ['nav', 'reader', 'article', 'join'];
const CATS = ['all', 'interview', 'lunch', 'town', 'life', 'brand'];

/* 들어온 곳 분류: utm_source 가 있으면 그걸 우선 */
export function source(referrer, utm) {
  const s = String(utm || '').toLowerCase() || (() => { try { return new URL(referrer).hostname; } catch { return ''; } })();
  if (!s) return 'direct';
  if (/linkedin|lnkd\.in/.test(s)) return 'linkedin';
  if (/greetinghr|careers?\.team|career|vivawave|hince/.test(s)) return 'careers';
  if (/google|naver|daum|bing|yahoo|duckduckgo/.test(s)) return 'search';
  if (/instagram|facebook|threads|twitter|x\.com|t\.co|youtube/.test(s)) return 'sns';
  if (/kakao|slack|teams|notion|mail/.test(s)) return 'messenger';
  return 'other';
}

export function device(ua) {
  if (/iPad|Tablet/i.test(ua)) return 'tablet';
  return /Mobi|Android|iPhone/i.test(ua) ? 'mobile' : 'pc';
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  const ua = req.headers['user-agent'] || '';
  if (BOT.test(ua)) return res.status(204).end();

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
  if (!b || typeof b !== 'object') return res.status(400).end();

  // ponytail: 공개 엔드포인트라 마음먹고 조작하면 숫자를 부풀릴 수 있음. 문제되면 IP별 rate limit 추가
  const d = day(), key = `d:${d}`, id = ID.test(b.id) ? b.id : '';
  const inc = (f, n = 1) => ['HINCRBY', key, f, n];
  const cmds = [];
  if (b.t === 'visit') {
    cmds.push(inc('visit'), inc(`dev:${device(ua)}`), inc(`ref:${source(b.ref, b.utm)}`), inc(`h:${kst().getUTCHours()}`));
    if (b.new) cmds.push(inc('new'));
    if (/^[a-z0-9]{6,24}$/.test(b.u)) cmds.push(['PFADD', `u:${d}`, b.u], ['EXPIRE', `u:${d}`, TTL]);
  } else if (b.t === 'view' && id) {
    cmds.push(inc('view'), inc(`v:${id}`));
  } else if (b.t === 'read' && id) {
    const sec = Math.min(Math.max(Math.round(+b.sec || 0), 0), 1800);
    if (sec) cmds.push(inc(`sec:${id}`, sec));
  } else if (b.t === 'done' && id) {
    cmds.push(inc(`done:${id}`));
  } else if (b.t === 'apply') {
    cmds.push(inc('apply'), inc(`ap:${AP_FROM.includes(b.from) ? b.from : 'etc'}`));
    if (id) cmds.push(inc(`apid:${id}`));
  } else if (b.t === 'filter' && CATS.includes(b.cat)) {
    cmds.push(inc(`f:${b.cat}`));
  }
  if (!cmds.length) return res.status(400).end();
  cmds.push(['EXPIRE', key, TTL]);
  try { await redis(cmds); } catch (e) { console.error(e); }
  return res.status(204).end();
}
