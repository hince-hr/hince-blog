import { put, list, del } from '@vercel/blob';

// 공개 스토어는 get(useCache:false)로도 CDN 캐시를 못 피함(실측 x-vercel-cache: HIT).
// 그래서 floorplan-84a와 같은 방식: 저장마다 새 파일명 → 읽을 땐 list()로 최신 파일. 새 URL은 캐시된 적이 없음.
const PREFIX = 'posts/';
const KEEP = 5;

async function versions() {
  const { blobs } = await list({ prefix: PREFIX });
  return blobs.sort((a, b) => b.pathname.localeCompare(a.pathname));  // 파일명 = 타임스탬프, 최신이 앞
}

export async function readPosts() {
  const [latest] = await versions();
  if (!latest) return [];
  const r = await fetch(latest.url);
  if (!r.ok) throw new Error(`posts 읽기 실패 (HTTP ${r.status})`);
  return r.json();
}

// ponytail: 목록 전체를 통째로 덮어씀. 관리자 두 명이 동시에 저장하면 한쪽이 유실될 수 있음 — 관리자가 늘면 글별 파일로 분리
export async function writePosts(posts) {
  posts.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  await put(`${PREFIX}${Date.now()}.json`, JSON.stringify(posts), {
    access: 'public',
    contentType: 'application/json',
    addRandomSuffix: false,
  });
  const old = (await versions()).slice(KEEP);  // 실수 복구용으로 최근 5개만 보관
  if (old.length) await del(old.map(b => b.url));
}
