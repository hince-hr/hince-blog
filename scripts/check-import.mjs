// 실행: node scripts/check-import.mjs  — 링크드인 파싱이 깨지면 실패
import assert from 'node:assert';
import { fetchLinkedInPost, textToPost, cleanHtml } from '../api/admin.js';

const t = textToPost("[제목] ✨\n\n첫 문단 it's\n\n서퍼를 기다립니다. 🏄\n➡️ https://lnkd.in/x\n\n#hince #힌스");
assert.equal(t.title, '[제목] ✨');
assert.equal(t.html, '<p>첫 문단 it&#39;s</p><p>서퍼를 기다립니다. 🏄</p>', '링크 줄·해시태그는 빠져야 함');
assert.equal(t.excerpt, "첫 문단 it's");
assert.equal(cleanHtml('<p>👉 <a href="https://x.com">https://x.com</a></p><p>#a #b </p><p>본문 &#39;#1&#39;</p>'), '<p>본문 &#39;#1&#39;</p>');

const url = process.argv[2] || 'https://www.linkedin.com/posts/vivawave_hince-%ED%9E%8C%EC%8A%A4-%EB%B9%84%EB%B0%94%EC%9B%A8%EC%9D%B4%EB%B8%8C-activity-7515229960303702016-jyNf';
const li = await fetchLinkedInPost(url);
assert.ok(li.text.length > 100 && li.images.length > 0 && li.activity);
const p = textToPost(li.text);
console.log('ok', li.activity, li.date, li.images.length + ' images |', p.title, '|', p.excerpt.slice(0, 40));
