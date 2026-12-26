import { summary, useDjUsage } from '../../services/djUsage';
import { accessArchivedAudio } from '../../utils/archivedAudio';
import { useAI, today, disclosure } from '../../services/intelligence';
import { resetVectors } from '../../services/semantic';
import { useLearning, f1, type Example } from '../../services/learning';
import { ASK_SAMPLE_MIN, EMPTY_ASK_STATS } from '../../services/feedbackBudget';
import { useMusicStore } from '../../store/useMusicStore';

const SOURCE_LABEL: Record<NonNullable<Example['source']>, string> = {
  listen: '听后标注',
  edit: '主动修改',
  accept: '逐首采纳',
  batch: '批量采纳',
};

export function Preferences() {
  const { enabled, examples, reminders, reminderMode, plays, askStats } = useLearning();
  const ai = useAI();
  const ask = { ...EMPTY_ASK_STATS, ...(askStats ?? {}) };
  return (
    <div className="text-sm">
      {' '}
      <div className="flex flex-wrap items-center gap-4 border-t border-slate-400/20 py-4">
        <h3 className="w-full font-bold text-base">智能设置</h3>
        <button
          className="accent-text"
          onClick={async () => {
            try {
              await accessArchivedAudio('readwrite', (s) => {
                s.delete(IDBKeyRange.bound('organize:v1:', 'organize:v1:\uffff'));
                return s.delete('mood:cloud:v1');
              });
              useMusicStore
                .getState()
                .showToast('success', '已清空整理和情绪分析缓存，歌曲标签保留');
            } catch {
              useMusicStore.getState().showToast('error', '清空缓存失败');
            }
          }}
        >
          清空分析缓存
        </button>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={!!ai.cloud}
            onChange={(e) => {
              useAI.setState({ cloud: e.target.checked && confirm(disclosure) });
            }}
          />{' '}
          自动云端分析
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={ai.semantic}
            onChange={(e) => {
              if (!e.target.checked) resetVectors();
              useAI.setState({ semantic: e.target.checked });
            }}
          />{' '}
          本地语义匹配
        </label>
        <label className="flex items-center gap-2">
          每日上限{' '}
          <select
            className="rounded-lg bg-slate-800 p-2 text-white"
            value={ai.limit}
            onChange={(e) => useAI.setState({ limit: Number(e.target.value) })}
          >
            {[10, 50, 100, 300].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <p className="w-full text-xs opacity-80">
          今日自动调用 {ai.day === today() ? ai.used : 0} / {ai.limit}{' '}
          次，点歌和情绪分析共享。首次语义匹配需加载本地模型和运行库。关闭本地学习后不使用点歌记忆。
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-4 border-t border-slate-400/20 py-4">
        <h3 className="w-full font-bold text-base">个人偏好学习</h3>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={reminders !== false}
            onChange={(e) => useLearning.setState({ reminders: e.target.checked })}
          />
          听后提醒
        </label>
        {reminders !== false && (
          <div
            role="group"
            aria-label="听后提醒频率"
            className="inline-flex gap-1 rounded-xl border border-slate-400/40 bg-slate-500/10 p-1"
          >
            {(['each', 'sample'] as const).map((mode) => {
              const active = (reminderMode ?? 'each') === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg px-3 font-semibold transition hover:bg-slate-400/20 aria-pressed:bg-indigo-700 aria-pressed:text-white focus-visible:outline-offset-2"
                  onClick={() => useLearning.setState({ reminderMode: mode })}
                >
                  {active && <span aria-hidden="true">✓</span>}
                  {mode === 'each' ? '逐首提醒' : '智能抽样'}
                </button>
              );
            })}
          </div>
        )}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={enabled}
            onChange={() => useLearning.setState({ enabled: !enabled })}
          />
          本地学习
        </label>
        <button
          className="accent-text disabled:opacity-40"
          disabled={!ask.shown}
          onClick={() => {
            if (confirm('清空听后提问的计数？已保存的歌曲标签和学习记录不受影响。'))
              useLearning.setState({ askStats: undefined });
          }}
        >
          清空提问统计
        </button>
        <button
          className="accent-text disabled:opacity-40"
          disabled={!examples.length && !Object.keys(plays ?? {}).length && !ask.shown}
          onClick={() => {
            if (confirm('清空个人学习记录、提问统计和权重？已保存的歌曲标签会保留。'))
              useLearning.setState({ examples: [], plays: {}, askStats: undefined });
          }}
        >
          重置学习
        </button>
      </div>
      <p className="text-xs opacity-75">
        实际听满一半才提醒，拖动跳过不计。人工标注过的歌和实验保留组不问，同一首 7
        天内不重复。后台或弹窗打开时暂缓，只保留最近一首。
        {reminderMode === 'sample'
          ? '智能抽样优先询问分歧大的歌曲，其余约抽取四分之一。12 小时内避开相同歌手或曲风，每次至少间隔 5 分钟，每个标签页最多 3 次。'
          : '逐首提醒包括批量采纳过的歌曲。'}
      </p>
    </div>
  );
}
export function LearningReport() {
  const usage = summary(useDjUsage());
  const ai = useAI();
  const { examples, askStats } = useLearning();
  const songs = useMusicStore((s) => s.songs);
  const titleOf = (id: string) => songs.find((s) => s.id === id)?.title ?? '已移除的歌曲';
  const ask = { ...EMPTY_ASK_STATS, ...(askStats ?? {}) };
  const recent = examples.slice(-3).reverse();
  const personal = examples.filter((e) => e.source === 'listen');
  const paired = personal.filter((e) => e.prior);
  const pairs = examples.filter(
    (e) => e.hybrid && e.source !== 'batch' && e.source !== 'listen',
  );
  const average = (field: 'prior' | 'prediction') =>
    (
      paired.reduce((sum, e) => sum + f1(e[field] ?? [], e.actual), 0) / paired.length
    ).toFixed(2);
  const independentChange = paired.reduce(
    (n, e) => n + Number(f1(e.prediction, e.actual) < 1),
    0,
  );
  const edited = examples.filter((e) => e.source === 'edit').length;
  const accepted = examples.filter((e) => e.source === 'accept').length;
  const changed = examples.filter((e) => f1(e.prediction, e.actual) < 1);
  return (
    <section className="glass-panel space-y-4 rounded-2xl p-5 text-sm">
      <h4 className="font-semibold">今日点歌与调用</h4>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['点歌次数', usage.total],
          ['记忆命中率', usage.rate],
          ['云端解析成功', usage.cloud],
          ['手动调整次数', usage.corrected],
        ].map(([name, value]) => (
          <div className="rounded-2xl bg-slate-400/10 p-3" key={name}>
            <span className="text-xs opacity-75">{name}</span>
            <strong className="mt-1 block text-xl tabular-nums">{value}</strong>
          </div>
        ))}
      </div>
      <p>
        本地记忆 {usage.exact} 次 · 语义复用 {usage.semantic} 次 · 仅本地 {usage.local} 次
        · 解析回退 {usage.fallback} 次
      </p>
      <p className="text-xs opacity-75">
        命中率按两类记忆命中次数占已完成点歌的比例计算。今日点歌与情绪分析共使用自动调用额度{' '}
        {ai.day === today() ? ai.used : 0} / {ai.limit}，含失败尝试，不代表实际账单。
      </p>
      <h4 className="font-semibold">听后提问 · 共显示 {ask.shown} 次</h4>
      <p>
        跳过 {ask.skipped} 次 · 确认 {ask.confirmed} 次 · 修改 {ask.modified} 次 ·
        关闭提醒 {ask.dismissed} 次
      </p>
      {ask.shown > 0 && ask.shown < ASK_SAMPLE_MIN ? (
        <p className="text-xs opacity-75">
          样本还少（只有 {ask.shown} 次），这些数字只作记录，暂不据此下结论。
        </p>
      ) : null}
      <h4 className="font-semibold">
        最近变化 · 最近 {recent.length} 条 / 共 {examples.length} 条反馈
      </h4>
      {recent.length ? (
        <ul className="space-y-1 text-xs">
          {recent.map((e) => (
            <li key={e.id + e.source + e.actual.join()} className="leading-5">
              {e.source ? SOURCE_LABEL[e.source] : '反馈'} · 《{titleOf(e.id)}》 ·
              {f1(e.prediction, e.actual) < 1
                ? `预测 ${e.prediction.join('/') || '无'} → 你的选择 ${e.actual.join('/') || '无'}`
                : '与预测一致'}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs opacity-75">还没有反馈记录。</p>
      )}
      {examples.length > 0 && examples.length < ASK_SAMPLE_MIN ? (
        <p className="text-xs opacity-75">
          反馈样本还少（{examples.length} 条），不足以说明长期效果。
        </p>
      ) : null}
      <p>
        最近 {examples.length} 次反馈 · 标签有差异 {changed.length} 次 · 听后标注{' '}
        {personal.length} 次
      </p>
      <p>
        主动修改 {edited} 次 · 逐首采纳 {accepted} 次 · 批量采纳{' '}
        {examples.filter((e) => e.source === 'batch').length} 次
      </p>
      {paired.length > 0 && (
        <p>
          听后自选与个性化预测有差异 {independentChange} / {paired.length} 次
        </p>
      )}
      <p className="text-xs opacity-75">
        仅在此浏览器学习。主动修改或确认标签后，影响后续推荐。关闭时暂停记录和个性化排序。
      </p>
      <h4 className="font-semibold">听后标注 · {paired.length} 首可对比</h4>
      <p>
        {paired.length
          ? '标注前的推荐与本人选择的平均 F1 · 基础 ' +
            average('prior') +
            ' / 个性化 ' +
            average('prediction')
          : '正常听歌即可。保存听后标签时，会用保存前的建议做对比。'}
      </p>
      <p className="text-xs opacity-75">
        只统计有基础评分的听后标注，使用反馈前的权重重算。批量采纳和跳过不计入。听满五成只影响点歌排序，不代表喜欢或特定情绪。
      </p>
      <h4 className="font-semibold">
        采纳记录回顾 · 标签一致度 F1 · {pairs.length} 次模型增强反馈
      </h4>
      {pairs.length ? (
        <div className="flex flex-wrap gap-4">
          {(['baseline', 'hybrid', 'prediction'] as const).map((key, i) => (
            <span key={key}>
              {['本地', '混合', '混合＋偏好'][i]} ·
              {(
                pairs.reduce((sum, e) => sum + f1(e[key] ?? [], e.actual), 0) /
                pairs.length
              ).toFixed(2)}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs opacity-75">
          确认模型增强标签后，可比较三种方法与最终标签的吻合程度。
        </p>
      )}
    </section>
  );
}
