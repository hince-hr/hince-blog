// 유입 경로·기기 분류 체크: node scripts/check-track.mjs
import assert from 'node:assert';
import { source, device } from '../api/track.js';
assert.equal(source('https://www.linkedin.com/feed/', ''), 'linkedin');
assert.equal(source('https://vivawave.career.greetinghr.com/ko/o/1', ''), 'careers');
assert.equal(source('https://search.naver.com/x', ''), 'search');
assert.equal(source('', 'kakao'), 'messenger');
assert.equal(source('', ''), 'direct');
assert.equal(source('not a url', ''), 'direct');
assert.equal(device('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile'), 'mobile');
assert.equal(device('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'pc');
console.log('ok');
