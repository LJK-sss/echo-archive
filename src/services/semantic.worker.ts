import mjs from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url';
import * as ort from 'onnxruntime-web/wasm';
import wasm from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url';
import { accessArchivedAudio } from '../utils/archivedAudio';
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = {
  mjs: new URL(mjs, self.location.href).href,
  wasm: new URL(wasm, self.location.href).href,
};
async function load() {
  const vocab = await fetch('/semantic/vocab.txt').then((r) => r.text());
  const dict = new Map(vocab.split(/\r?\n/).map((t, i) => [t, i]));
  if (!dict.has('[CLS]')) throw Error();
  const session = await ort.InferenceSession.create('/semantic/model.onnx', {
    executionProviders: ['wasm'],
  });
  return { dict, session };
}
let model: ReturnType<typeof load> | undefined;
// Chinese BERT BasicTokenizer + greedy WordPiece for non-Han words.
function tokenize(text: string, dict: Map<string, number>) {
  const ids = [dict.get('[CLS]')!];
  for (const word of text
    .normalize('NFKC')
    .toLowerCase()
    .match(/\p{Script=Han}|[a-z0-9]+|[^\s]/gu) ?? []) {
    const pieces: number[] = [];
    for (let start = 0; start < word.length;) {
      let end = word.length;
      while (end > start && !dict.has((start ? '##' : '') + word.slice(start, end)))
        end--;
      if (end === start) {
        pieces.splice(0, pieces.length, dict.get('[UNK]')!);
        break;
      }
      pieces.push(dict.get((start ? '##' : '') + word.slice(start, end))!);
      start = end;
    }
    ids.push(...pieces);
  }
  return [...ids.slice(0, 301), dict.get('[SEP]')!];
}
async function embed(text: string) {
  const { dict, session } = await (model ??= load());
  const ids = tokenize(text, dict);
  const feeds: Record<string, ort.Tensor> = {};
  for (const name of session.inputNames) {
    const values =
      name === 'input_ids' ? ids : ids.map(() => (name === 'attention_mask' ? 1 : 0));
    feeds[name] = new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [
      1,
      ids.length,
    ]);
  }
  const output = await session.run(feeds);
  const tensor = output.last_hidden_state ?? output[session.outputNames[0]];
  const cls = (tensor.data as Float32Array).slice(0, tensor.dims[tensor.dims.length - 1]);
  const length = Math.hypot(...cls);
  if (!length || !Number.isFinite(length)) throw Error();
  return cls.map((x) => x / length);
}
const key = 'dj:bge-75c43b0:v1';
self.onmessage = async ({ data }: { data: { query: string; texts: string[] } }) => {
  try {
    const cache = await accessArchivedAudio<Map<string, Float32Array>>('readonly', (s) =>
      s.get(key),
    ).catch(() => undefined);
    const next = new Map<string, Float32Array>();
    const query = await embed(data.query);
    const scores: number[] = [];
    for (const text of data.texts) {
      const v = cache?.get(text) ?? (await embed(text));
      next.set(text, v);
      scores.push(query.reduce((a, x, i) => a + x * v[i], 0));
    }
    await accessArchivedAudio('readwrite', (s) => s.put(next, key)).catch(
      () => undefined,
    );
    self.postMessage(scores);
  } catch {
    self.postMessage(null);
  }
};
