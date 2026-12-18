import { useMemo } from 'react';
import { useMusicStore } from '../../store/useMusicStore';
import { useLearning } from '../../services/learning';
import {
  buildEvaluation,
  EVAL_MIN_PAIRED,
  RULES_VERSION,
  type SliceStats,
} from '../../services/evaluation';

const fmt = (n: number) => n.toFixed(2);
const pct = (n: number) => Math.round(n * 100) + '%';
const time = (ms?: number) =>
  ms === undefined
    ? '—'
    : ms < 1000
      ? Math.round(ms) + ' 毫秒'
      : (ms / 1000).toFixed(1) + ' 秒';

function Slice({ title, stats }: { title: string; stats: SliceStats }) {
  return (
    <p>
      {title}（{stats.n} 首）· 平均 F1 基础 {fmt(stats.baseF1)} / 个性化{' '}
      {fmt(stats.personalF1)} · 胜 {stats.win} / 平 {stats.tie} / 负 {stats.loss} · 需修改{' '}
      {pct(stats.editRate)}
      {stats.avgMs !== undefined ? ' · 耗时 ' + time(stats.avgMs) : ''}
    </p>
  );
}

export function EvaluationReport() {
  const examples = useLearning((s) => s.examples);
  const songs = useMusicStore((s) => s.songs);
  const report = useMemo(
    () =>
      buildEvaluation(
        examples,
        songs.map((s) => ({
          id: s.id,
          title: s.title,
          artist: s.artist,
          album: s.album,
          genres: s.genres,
        })),
      ),
    [examples, songs],
  );
  return (
    <section className="glass-panel space-y-4 rounded-2xl p-5 text-sm">
      <h3 className="font-bold">独立评估 · 反馈前冻结预测</h3>
      <p>
        反馈共 {report.total} 条 · 反馈前已冻结 {report.frozen} 条 · 盲测可配对{' '}
        {report.paired.length} 首（规则版本 {RULES_VERSION}）
      </p>
      {report.nonBlind.length > 0 && (
        <div className="space-y-1">
          <h4 className="font-semibold">
            展示推荐后的采纳/修改（非盲测，单列不计入配对）
          </h4>
          {report.nonBlind.map((item) => (
            <p key={item.source} className="text-xs opacity-80">
              {item.label} {item.n} 次 · 与当时建议一致 {item.agree} 次 · 平均 F1{' '}
              {fmt(item.avgF1)}
            </p>
          ))}
        </div>
      )}
      {report.excluded.length > 0 && (
        <p className="text-xs opacity-80">
          未计入盲测：
          {report.excluded
            .map((item, i) => (i ? ' · ' : '') + item.label + ' ' + item.count)
            .join('')}
          。这些记录仍保留，只是不用于配对结论。
        </p>
      )}
      {!report.summary ? (
        <p className="text-xs opacity-75">
          还没有可用于盲测的听后标注。听歌到五成后弹出的卡片里保存的标签，会用展示前冻结的两份预测来对照。
        </p>
      ) : (
        <>
          <h4 className="font-semibold">
            盲测配对 · 个性化建议 vs 基础建议 · {report.paired.length} 首
          </h4>
          {report.enough ? (
            <div className="space-y-2">
              <Slice title="全部样本" stats={report.summary} />
              {report.timeSplit && (
                <>
                  <Slice title="按时间切分 · 前半" stats={report.timeSplit.early} />
                  <Slice title="按时间切分 · 后半" stats={report.timeSplit.late} />
                </>
              )}
              <div className="text-xs opacity-85">
                <p className="font-semibold opacity-100">按歌手分布</p>
                {report.artists.slice(0, 5).map((g) => (
                  <p key={g.key}>
                    {g.key} ×{g.stats.n} · 胜 {g.stats.win} / 平 {g.stats.tie} / 负{' '}
                    {g.stats.loss} · 基础 {fmt(g.stats.baseF1)} / 个性化{' '}
                    {fmt(g.stats.personalF1)}
                  </p>
                ))}
                <p className="mt-2 font-semibold opacity-100">按曲风分布</p>
                {report.genres.slice(0, 5).map((g) => (
                  <p key={g.key}>
                    {g.key} ×{g.stats.n} · 胜 {g.stats.win} / 平 {g.stats.tie} / 负{' '}
                    {g.stats.loss} · 基础 {fmt(g.stats.baseF1)} / 个性化{' '}
                    {fmt(g.stats.personalF1)}
                  </p>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-1 text-xs opacity-75">
              <p>
                样本还少（只有 {report.paired.length} 首，至少 {EVAL_MIN_PAIRED}{' '}
                首才给平均分与胜负结论）。当前只作记录：
              </p>
              <Slice title="样本概况" stats={report.summary} />
            </div>
          )}
        </>
      )}
      {report.customTags.length > 0 && (
        <p className="text-xs opacity-80">
          词表外标签 {report.customTags.length} 个（
          {report.customTags.slice(0, 5).join('、')}
          ）：已原样保留，不参与预设标签打分与 F1 对照。
        </p>
      )}
      <p className="text-xs opacity-75">
        指标下降时先依次检查：覆盖（冻结与盲测样本是否被重复反馈、批量采纳、版本标记筛掉）、标签词表（是否有词表外标签）、阈值（基础分需
        ≥2、只取前三）与模型偏差（歌手/曲风分布是否集中）。关闭上方「本地学习」即停用个性化，推荐回到基础建议。小样本只说明当前记录，不承诺会变好。
      </p>
    </section>
  );
}
