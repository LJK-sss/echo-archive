import { accessArchivedAudio } from '../utils/archivedAudio';
import { genreAliases } from '../modules/library/catalog';
import { describe, type Plan } from '../utils/djIntent';
import type { Song } from '../types/music';
import { useAI } from './intelligence';
import { useLearning } from './learning';
let worker: Worker | undefined;
let cancel: (() => void) | undefined;
export function resetVectors() {
  cancel?.();
  worker?.terminate();
  worker = undefined;
  void accessArchivedAudio('readwrite', (s) => s.delete('dj:bge-75c43b0:v1')).catch(
    () => undefined,
  );
}
function compare(query: string, texts: string[]) {
  cancel?.();
  return new Promise<number[]>((resolve, reject) => {
    const w = (worker ??= new Worker(new URL('./semantic.worker.ts', import.meta.url), {
      type: 'module',
    }));
    const timer = setTimeout(() => cancel?.(), 15000);
    function finish(scores?: number[]) {
      clearTimeout(timer);
      cancel = undefined;
      if (scores) resolve(scores);
      else {
        w.terminate();
        worker = undefined;
        reject(Error());
      }
    }
    cancel = () => finish();
    w.onerror = () => finish();
    w.onmessage = (e) => finish(e.data);
    w.postMessage({ query, texts });
  });
}
export function constrained(q: string, songs: Song[]) {
  const text = q.normalize('NFKC').toLowerCase();
  return (
    /不|没|无|别|除|只|禁|拒|换|避|非|少|除了|而|[0-9]|年代|语|英文|中文|日文|粤|伴奏|纯音|人声|器乐|翻唱|现场|版本|专辑|歌手|类似|《|》|[a-z]/i.test(
      text.replace(/ddl/g, ''),
    ) ||
    Object.values(genreAliases)
      .flat()
      .some((g) => text.includes(g)) ||
    songs.some((s) =>
      [s.title, s.artist, s.album, s.language, ...(s.genres ?? [])].some(
        (t) => t && text.includes(t.toLowerCase()),
      ),
    )
  );
}
export function bestMatch(plans: Plan[], scores: number[]) {
  const rows = plans
    .map((plan, i) => ({ plan, score: scores[i] }))
    .sort((a, b) => b.score - a.score);
  const best = rows[0];
  if (!best || !Number.isFinite(best.score) || best.score < 0.86) return;
  if (
    rows.some(
      (r) => best.score - r.score < 0.045 && describe(r.plan) !== describe(best.plan),
    )
  )
    return;
  return best.plan;
}
export async function semanticRecall(
  query: string,
  songs: Song[],
  memory: { text: string; plan: Plan }[],
) {
  const allowed = () => useLearning.getState().enabled && useAI.getState().semantic;
  if (!allowed() || constrained(query, songs)) return;
  const rows = memory.filter(
    (r) =>
      r.plan.moods.length &&
      describe(r.plan) === r.plan.moods.join(' · ') &&
      !constrained(r.text, songs),
  );
  if (!rows.length) return;
  const scores = await compare(
    query,
    rows.map((r) => r.text),
  );
  if (allowed())
    return bestMatch(
      rows.map((r) => r.plan),
      scores,
    );
}
