import { readPosts } from './_store.js';

export default async function handler(req, res) {
  try {
    const posts = await readPosts();
    // 관리자에서 게시 후 최대 30초 안에 블로그에 반영
    res.setHeader('cache-control', 'public, s-maxage=30, stale-while-revalidate=300');
    res.status(200).json(posts);
  } catch (e) {
    res.setHeader('cache-control', 'no-store');
    res.status(500).json({ error: String(e?.message || e) });
  }
}
