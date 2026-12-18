import type { Song } from '../types/music';
import type { Example } from './learning';
import { detectEditions, editionLabel } from '../utils/edition';
import { moods as presetMoods } from '../modules/library/metadata';

// 评分规则或特征口径变化时更新，便于区分不同版本的冻结预测。
export const RULES_VERSION = 'mood-rules-2';
// 少于这个数量的盲测配对样本只展示计数，不下结论。
export const EVAL_MIN_PAIRED = 5;

export type FrozenPrediction = {
  baseline: string[];
  personal: string[];
  at: number;
  rules: string;
  model: number;
};

export type Outcome = 'win' | 'tie' | 'loss';

export type PairedSample = {
  example: Example;
  baseF1: number;
  personalF1: number;
  outcome: Outcome;
  /** 个性化预测与本人最终选择不完全一致 */
  edited: boolean;
  elapsedMs?: number;
  artist: string;
  genre: string;
  at: number;
};

export type SliceStats = {
  n: number;
  baseF1: number;
  personalF1: number;
  win: number;
  tie: number;
  loss: number;
  editRate: number;
  avgMs?: number;
};

export type GroupStat = { key: string; stats: SliceStats };

export type EvaluationReport = {
  total: number;
  frozen: number;
  paired: PairedSample[];
  enough: boolean;
  summary?: SliceStats;
  timeSplit?: { early: SliceStats; late: SliceStats };
  artists: GroupStat[];
  genres: GroupStat[];
  excluded: { reason: string; label: string; count: number }[];
  nonBlind: { source: string; label: string; n: number; agree: number; avgF1: number }[];
  customTags: string[];
};

const SOURCE_LABEL: Record<string, string> = {
  listen: '听后标注',
  edit: '主动修改',
  accept: '逐首采纳',
  batch: '批量采纳',
};

function tagsF1(a: string[], b: string[]) {
  const hit = a.filter((t) => b.includes(t)).length;
  return (2 * hit) / Math.max(1, a.length + b.length);
}

function average(values: number[]) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

export function summarize(list: PairedSample[]): SliceStats {
  const times = list.flatMap((s) => (s.elapsedMs === undefined ? [] : [s.elapsedMs]));
  return {
    n: list.length,
    baseF1: average(list.map((s) => s.baseF1)),
    personalF1: average(list.map((s) => s.personalF1)),
    win: list.filter((s) => s.outcome === 'win').length,
    tie: list.filter((s) => s.outcome === 'tie').length,
    loss: list.filter((s) => s.outcome === 'loss').length,
    editRate: list.length ? list.filter((s) => s.edited).length / list.length : 0,
    avgMs: times.length ? average(times) : undefined,
  };
}

// 仅统计在反馈之前已经冻结了基础与个性化两份预测的听后标注。
export function buildEvaluation(
  examples: Example[],
  songs: Pick<Song, 'id' | 'title' | 'artist' | 'genres' | 'album'>[],
): EvaluationReport {
  const byId = new Map(songs.map((s) => [s.id, s]));
  const idCount = new Map<string, number>();
  const nameIds = new Map<string, Set<string>>();
  for (const s of songs) {
    const key = s.artist + '|' + s.title.trim().toLowerCase();
    if (!nameIds.has(key)) nameIds.set(key, new Set());
    nameIds.get(key)!.add(s.id);
  }
  for (const e of examples) idCount.set(e.id, (idCount.get(e.id) ?? 0) + 1);

  const paired: PairedSample[] = [];
  const nonBlind = new Map<string, Example[]>();
  const excludedCount = new Map<string, { label: string; count: number }>();
  const exclude = (reason: string, label: string) => {
    const prev = excludedCount.get(reason);
    excludedCount.set(reason, { label, count: (prev?.count ?? 0) + 1 });
  };
  const seenBlind = new Set<string>();

  for (const e of examples) {
    const source = e.source ?? 'edit';
    if (source !== 'listen') {
      nonBlind.set(source, [...(nonBlind.get(source) ?? []), e]);
      continue;
    }
    const frozen = e.frozen;
    const at = e.at ?? frozen?.at ?? 0;
    if (
      !frozen ||
      !Array.isArray(frozen.baseline) ||
      !Array.isArray(frozen.personal) ||
      frozen.at > at
    ) {
      exclude('unfrozen', '反馈前未冻结预测');
      continue;
    }
    if (seenBlind.has(e.id)) {
      exclude('duplicate', '同一首歌重复反馈');
      continue;
    }
    seenBlind.add(e.id);
    if (e.batchAdopted) {
      exclude('batch', '曾批量采纳');
      continue;
    }
    const song = byId.get(e.id);
    const editions = song ? detectEditions(song.title, song.album) : [];
    if (editions.length) {
      exclude('edition', '版本标记（' + editionLabel(editions) + '）');
      continue;
    }
    if (song) {
      const key = song.artist + '|' + song.title.trim().toLowerCase();
      if ((nameIds.get(key)?.size ?? 0) > 1) {
        exclude('sameName', '同名多版本');
        continue;
      }
    }
    const baseF1 = tagsF1(frozen.baseline, e.actual);
    const personalF1 = tagsF1(frozen.personal, e.actual);
    const outcome: Outcome =
      Math.abs(personalF1 - baseF1) < 1e-9 ? 'tie' : personalF1 > baseF1 ? 'win' : 'loss';
    paired.push({
      example: e,
      baseF1,
      personalF1,
      outcome,
      edited: personalF1 < 1 - 1e-9,
      elapsedMs: e.elapsedMs ?? Math.max(0, at - frozen.at),
      artist: song?.artist ?? '已移除的歌曲',
      genre: song?.genres?.[0] || '未标注',
      at: frozen.at,
    });
  }

  const sortGroups = (keyOf: (s: PairedSample) => string): GroupStat[] => {
    const groups = new Map<string, PairedSample[]>();
    for (const s of paired) groups.set(keyOf(s), [...(groups.get(keyOf(s)) ?? []), s]);
    return [...groups.entries()]
      .map(([key, list]) => ({ key, stats: summarize(list) }))
      .sort((a, b) => b.stats.n - a.stats.n || a.key.localeCompare(b.key));
  };

  const sorted = [...paired].sort((a, b) => a.at - b.at);
  const timeSplit =
    sorted.length >= EVAL_MIN_PAIRED * 2
      ? {
          early: summarize(sorted.slice(0, Math.floor(sorted.length / 2))),
          late: summarize(sorted.slice(Math.floor(sorted.length / 2))),
        }
      : undefined;

  const customTags = [
    ...new Set(
      paired.flatMap((p) => p.example.actual).filter((t) => !presetMoods.includes(t)),
    ),
  ];

  return {
    total: examples.length,
    frozen: examples.filter((e) => e.frozen).length,
    paired,
    enough: paired.length >= EVAL_MIN_PAIRED,
    summary: paired.length ? summarize(paired) : undefined,
    timeSplit,
    artists: sortGroups((s) => s.artist),
    genres: sortGroups((s) => s.genre),
    excluded: [...excludedCount.entries()].map(([reason, v]) => ({
      reason,
      label: v.label,
      count: v.count,
    })),
    nonBlind: [...nonBlind.entries()].map(([source, list]) => ({
      source,
      label: SOURCE_LABEL[source] ?? '其他反馈',
      n: list.length,
      agree: list.filter((e) => tagsF1(e.prediction, e.actual) >= 1 - 1e-9).length,
      avgF1: average(list.map((e) => tagsF1(e.prediction, e.actual))),
    })),
    customTags,
  };
}
