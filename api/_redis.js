// Upstash Redis REST — 의존성 없이 pipeline 한 번으로 여러 명령 실행
export async function redis(cmds) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('통계 저장소가 연결되지 않았습니다 (Upstash).');
  const r = await fetch(`${url}/pipeline`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error(`통계 저장소 오류 (HTTP ${r.status})`);
  return (await r.json()).map(x => { if (x.error) throw new Error(x.error); return x.result; });
}

// 한국 시간 기준 날짜/시
export const kst = (ms = Date.now()) => new Date(ms + 9 * 3600e3);
export const day = (ms) => kst(ms).toISOString().slice(0, 10);
