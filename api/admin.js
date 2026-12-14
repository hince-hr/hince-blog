import { put, del, list } from '@vercel/blob';
import { readPosts, writePosts } from './_store.js';
import { redis, day } from './_redis.js';

const CATEGORIES = ['interview', 'lunch', 'town', 'life', 'brand'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch { return {}; }
}

// 타이밍 공격 방지용 상수시간 비교
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function guessCategory(text) {
  if (/lunch\s*&\s*learn|런치\s*앤\s*런/i.test(text)) return 'lunch';
  if (/town\s*hall|타운홀/i.test(text)) return 'town';
  if (/interview|인터뷰/i.test(text)) return 'interview';
  return 'life';
}

/* 링크드인 공개 게시물 페이지의 구조화 데이터(ld+json)에서 본문·날짜·이미지를 읽음 */
export async function fetchLinkedInPost(url) {
  const id = url.match(/activity[-:](\d{15,25})/)?.[1];
  if (!/^https:\/\/([a-z]{2,3}\.)?(www\.)?(linkedin\.com|lnkd\.in)\//.test(url)) throw new Error('링크드인 게시물 링크가 아닙니다.');
  const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'ko-KR,ko;q=0.9' }, redirect: 'follow' });
  const html = await res.text();
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    let d;
    try { d = JSON.parse(m[1]); } catch { continue; }
    if (!/Posting$/.test(d['@type'] || '')) continue;
    const activity = id || d['@id']?.match(/(\d{15,25})/)?.[1] || html.match(/urn:li:activity:(\d{15,25})/)?.[1];
    if (!activity) break;
    return {
      activity,
      text: (d.articleBody || d.text || '').replace(/\r/g, '').trim(),
      date: d.datePublished || new Date().toISOString(),
      images: [].concat(d.image || []).map(i => i.url).filter(Boolean),
      url: res.url,
    };
  }
  throw new Error(`게시물 내용을 읽지 못했습니다 (HTTP ${res.status}). 공개 게시물인지 확인해 주세요.`);
}

/* 본문 속 링크(lnkd.in 단축주소, 채용 페이지 등)와 해시태그 줄을 지움 — 채용은 블로그 버튼, 원문은 'LinkedIn에서 보기'로 충분.
   줄(<br>) 단위로 링크를 뺀 뒤, 글자가 없는 줄(➡️ 같은 이모지만 남은 줄)과 해시태그만 있는 줄은 삭제 */
export function cleanHtml(html) {
  const text = s => s.replace(/<[^>]+>/g, '').replace(/&#?\w+;/g, ' ').trim();
  const A = /<a [^>]*>[\s\S]*?<\/a>/g;
  return html
    .replace(/<p>([\s\S]*?)<\/p>/g, (_, inner) => {
      const lines = inner.split(/<br\s*\/?>/)
        .filter(l => !(/<a /.test(l) && !/[\p{L}\p{N}]/u.test(text(l.replace(A, '')))))  // 링크 줄 (➡️ 링크)
        .map(l => l.replace(A, ''))
        .filter(l => text(l) && !/^(#[^\s#]+\s*)+$/u.test(text(l)));                // 빈 줄, 해시태그 줄
      return lines.length ? `<p>${lines.join('<br>').trim()}</p>` : '';
    })
    .replace(A, '');
}

const excerptOf = html => (html.match(/<p>([\s\S]*?)<\/p>/)?.[1] || '').replace(/<br>/g, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 140);

/* 첫 줄 = 제목 */
export function textToPost(text) {
  const [first = '', ...rest] = text.split('\n');
  const paras = rest.join('\n').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const html = cleanHtml(paras.map(p => `<p>${esc(p).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}">${u}</a>`).replace(/\n/g, '<br>')}</p>`).join(''));
  return {
    title: first.trim() || '제목 없음',
    excerpt: excerptOf(html),
    html,
  };
}

async function importPost(url, category) {
  const posts = await readPosts();
  const li = await fetchLinkedInPost(url);
  const id = `li-${li.activity}`;
  if (posts.some(p => p.id === id)) throw Object.assign(new Error('이미 게시된 글입니다.'), { status: 409 });

  // 링크드인 이미지 URL에 의존하지 않도록 우리 Blob으로 복사
  const images = await Promise.all(li.images.map(async (src, i) => {
    const r = await fetch(src, { headers: { 'user-agent': UA } });
    if (!r.ok) throw new Error(`이미지 ${i + 1} 다운로드 실패 (HTTP ${r.status})`);
    const type = r.headers.get('content-type') || 'image/jpeg';
    const blob = await put(`images/${id}/${i}.${type.split('/')[1]?.split(';')[0] || 'jpg'}`, Buffer.from(await r.arrayBuffer()), {
      access: 'public', contentType: type, addRandomSuffix: true,  // 삭제 후 재가져오기 시 같은 경로면 CDN이 404를 캐시함
    });
    return blob.url;
  }));

  const { title, excerpt, html } = textToPost(li.text);
  const post = {
    id, title, excerpt,
    category: CATEGORIES.includes(category) ? category : guessCategory(li.text),
    date: li.date.slice(0, 10),
    cover: images[0] || '',
    html: html + images.map(src => `<img src="${src}" alt="" loading="lazy" />`).join(''),
    source: li.url,
  };
  posts.push(post);
  await writePosts(posts);
  return post;
}

const START = '2026-10-15';  // 새 블로그 통계 시작일. 그 이전은 legacy 해시(구 블로그 누적)
const hash = arr => { const o = {}; for (let i = 0; i < (arr || []).length; i += 2) o[arr[i]] = +arr[i + 1]; return o; };

/* 일별 기록을 그대로 내려주고 합계·비교는 화면에서 계산 */
async function stats(range) {
  const today = Date.parse(day());
  const n = range === 'all' ? Math.min(Math.floor((today - Date.parse(START)) / 864e5) + 1, 400) : Math.min(Math.max(+range || 30, 1), 180);
  const dates = k => Array.from({ length: n }, (_, i) => new Date(today - (k * n + n - 1 - i) * 864e5).toISOString().slice(0, 10));
  const cur = dates(0), prev = range === 'all' ? [] : dates(1);
  const out = await redis([
    ...cur.map(d => ['HGETALL', `d:${d}`]),
    ...prev.map(d => ['HGETALL', `d:${d}`]),
    ['PFCOUNT', ...cur.map(d => `u:${d}`)],
    prev.length ? ['PFCOUNT', ...prev.map(d => `u:${d}`)] : ['ECHO', '0'],
    ['HGETALL', 'legacy'],
  ]);
  return {
    days: cur.map((d, i) => ({ d, ...hash(out[i]) })),
    prev: prev.map((d, i) => ({ d, ...hash(out[cur.length + i]) })),
    uniq: +out.at(-3), uniqPrev: +out.at(-2),
    legacy: range === 'all' ? hash(out.at(-1)) : null,
  };
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');

  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) return res.status(500).json({ error: '서버 설정 누락 (ADMIN_PASSWORD)' });
  if (!safeEqual(req.headers['x-admin-password'] || '', expected)) {
    await new Promise(r => setTimeout(r, 400)); // 무차별 대입 완화
    return res.status(401).json({ error: '비밀번호가 틀렸습니다.' });
  }

  try {
    const body = { ...req.query, ...readBody(req) };

    if (req.method === 'GET' && body.stats) return res.status(200).json(await stats(body.stats));
    if (req.method === 'GET') return res.status(200).json(await readPosts());

    if (req.method === 'POST') return res.status(200).json(await importPost(String(body.url || '').trim(), body.category));

    if (req.method === 'PATCH') {
      const posts = await readPosts();
      const post = posts.find(p => p.id === body.id);
      if (!post) return res.status(404).json({ error: '글을 찾을 수 없습니다.' });
      if (CATEGORIES.includes(body.category)) post.category = body.category;
      if (typeof body.title === 'string' && body.title.trim()) post.title = body.title.trim();
      if (typeof body.source === 'string' && /^https:\/\/([a-z]{2,3}\.)?(www\.)?linkedin\.com\//.test(body.source.trim())) post.source = body.source.trim();
      if (typeof body.html === 'string' && body.html.trim()) {  // 관리자 본문 수정 — 공개 페이지에 그대로 나가므로 위험한 태그/속성 제거
        post.html = body.html
          .replace(/<(script|style|iframe|object|embed|form)\b[\s\S]*?(<\/\1>|$)/gi, '')
          .replace(/\s+on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
          .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=""');
        post.excerpt = excerptOf(post.html);
        if (post.cover && !post.html.includes(`src="${post.cover}"`)) post.cover = post.html.match(/<img[^>]*src="([^"]+)"/)?.[1] || '';  // 대표 사진을 지웠으면 다음 사진으로
      }
      if (typeof body.cover === 'string' && post.html.includes(`src="${body.cover}"`)) post.cover = body.cover;  // 본문에 있는 사진만 허용
      await writePosts(posts);
      return res.status(200).json(post);
    }

    if (req.method === 'DELETE') {
      const posts = await readPosts();
      const rest = posts.filter(p => p.id !== body.id);
      if (rest.length === posts.length) return res.status(404).json({ error: '글을 찾을 수 없습니다.' });
      await writePosts(rest);
      const { blobs } = await list({ prefix: `images/${body.id}/` });
      if (blobs.length) await del(blobs.map(b => b.url));
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'method not allowed' });
  } catch (e) {
    return res.status(e.status || 500).json({ error: String(e?.message || e) });
  }
}
