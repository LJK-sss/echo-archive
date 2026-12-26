import { useEffect, useRef, useState } from 'react';
import { useAI } from '../../services/intelligence';
import { X, RotateCcw, Play } from 'lucide-react';
import { moods } from './metadata';
import { useMusicStore } from '../../store/useMusicStore';
import { useLearning } from '../../services/learning';
import {
  apply,
  get,
  stopAfterCurrent,
  keys,
  labels,
  report,
  run,
  set,
  split,
  trusted,
  useJob,
  type Key,
  type Row,
} from '../../services/organize';
import type { Song } from '../../types/music';
const btn =
  'rounded-full border border-slate-400/30 px-3 py-2 text-sm hover:bg-slate-400/15 disabled:opacity-40';
const primary =
  'accent-btn rounded-full px-4 py-2 text-sm text-white disabled:opacity-40';
const groups = ['整理与训练', '验证集', '测试集'];
function changed(r: Row, k: Key) {
  return !!r.result?.[k] && JSON.stringify(r.original[k]) !== JSON.stringify(r.result[k]);
}
function Review({ r }: { r: Row }) {
  const [chosen, pick] = useState<Key[]>([]);
  const [tags, change] = useState<string[]>(
    r.group ? (r.truth ?? []) : (r.result?.moods ?? []),
  );
  const blind = !!r.group && !r.truth;
  return (
    <article className="rounded-2xl border border-slate-400/20 p-4 space-y-3">
      <button
        className="flex w-full items-center gap-2 py-2 text-left font-bold hover:opacity-75"
        onClick={() => useMusicStore.getState().playSong(r.id)}
      >
        <Play size={16} />
        {r.title} · {r.original.artist}
      </button>
      {r.applied ? (
        <div>
          已写入 ·{' '}
          {keys
            .filter((k) => r.applied?.[k])
            .map((k) => labels[k])
            .join('、')}{' '}
          <button
            className={btn}
            onClick={() => {
              if (!apply(r.id, undefined, true)) alert('资料已变动，未覆盖后续修改。');
            }}
          >
            撤销
          </button>
        </div>
      ) : !r.result ? (
        <p>{r.error ? (r.failure ?? '请求失败') : '等待处理'}</p>
      ) : (
        <>
          {!blind && (
            <div className="space-y-2">
              <p className="text-xs opacity-80">
                {r.cached ? '已复用建议' : '模型建议'} · {r.lookupState || '未联网核对'}
                {r.web ? ' · 已请求联网搜索' : ''}
              </p>
              {r.reference && (
                <a
                  className="block underline"
                  target="_blank"
                  rel="noreferrer"
                  href={
                    r.reference.apple
                      ? 'https://music.apple.com/us/song/' + r.reference.id
                      : 'https://musicbrainz.org/recording/' + r.reference.id
                  }
                >
                  {r.reference.apple ? 'Apple Music' : 'MusicBrainz'} ·{' '}
                  {r.reference.basis}匹配 ·{' '}
                  {[r.reference.album, r.reference.year, ...r.reference.tags]
                    .filter(Boolean)
                    .join(' / ')}
                </a>
              )}
              {keys
                .filter((k) => (r.group ? r.result?.[k] : changed(r, k)))
                .map((k) => (
                  <label key={k} className="flex items-start gap-3 break-words">
                    {!r.group && (
                      <input
                        className="mt-1"
                        type="checkbox"
                        checked={chosen.includes(k)}
                        onChange={() =>
                          pick(
                            chosen.includes(k)
                              ? chosen.filter((x) => x !== k)
                              : [...chosen, k],
                          )
                        }
                      />
                    )}
                    <b className="shrink-0">{labels[k]}</b>
                    <span>
                      {String(r.original[k] || '') || '—'} → {String(r.result?.[k])}{' '}
                      {trusted(r, k)
                        ? ' · 双重匹配'
                        : r.file?.[k] &&
                            String(r.file[k]) &&
                            String(r.file[k]) !== String(r.result?.[k])
                          ? ' · 与文件冲突'
                          : k === 'year' &&
                              r.reference?.year &&
                              r.reference.year !== r.result?.year
                            ? ' · 与目录冲突'
                            : ' · 待核对'}
                      {r.file?.[k] && String(r.file[k]) && (
                        <small className="block opacity-70">
                          文件记录 · {String(r.file[k])}
                        </small>
                      )}
                    </span>
                  </label>
                ))}
              {!Object.keys(r.result).length && '模型未给出可靠建议'}
            </div>
          )}
          {r.result.moods && !r.truth && (
            <>
              <h4 className="font-bold">
                {blind ? '先听歌，独立标注情绪' : '调整情绪建议'} · 最多 3 项
              </h4>
              <div className="flex flex-wrap gap-2">
                {moods.map((m) => (
                  <button
                    key={m}
                    aria-pressed={tags.includes(m)}
                    className={tags.includes(m) ? primary : btn}
                    onClick={() => {
                      change(
                        tags.includes(m)
                          ? tags.filter((t) => t !== m)
                          : [...tags, m].slice(0, 3),
                      );
                      if (!r.group && !chosen.includes('moods'))
                        pick([...chosen, 'moods']);
                    }}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </>
          )}
          {r.truth ? (
            <p>独立标注 · {r.truth.join(' / ')}</p>
          ) : blind ? (
            r.result.moods ? (
              <button
                className={primary}
                disabled={!tags.length}
                onClick={() =>
                  set({
                    rows: get().rows.map((x) =>
                      x.id === r.id ? { ...x, truth: tags } : x,
                    ),
                  })
                }
              >
                锁定标注并查看建议
              </button>
            ) : (
              '缺少模型情绪结果，不计入对照'
            )
          ) : (
            <button
              className={primary}
              disabled={!chosen.length || (chosen.includes('moods') && !tags.length)}
              onClick={() => {
                if (
                  !apply(
                    r.id,
                    Object.fromEntries(
                      chosen.map((k) => [k, k === 'moods' ? tags : r.result?.[k]]),
                    ),
                  )
                )
                  alert('资料有变化，已跳过。');
              }}
            >
              确认写入所选字段
            </button>
          )}
        </>
      )}
    </article>
  );
}
export function Organizer({
  selection,
  close,
}: {
  selection: Song[];
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const job = useJob();
  const enabled = useLearning((s) => s.enabled);
  const [fields, choose] = useState<Key[]>(keys);
  const catalog = useAI((s) => s.catalog);
  const [network, setNetwork] = useState(!!catalog);
  const experiment = useAI((s) => s.experiment);
  const [refresh, setRefresh] = useState(false);
  const [group, tab] = useState(0);

  const [api, config] = useState('');
  const [msg, note] = useState('');
  const [page, seek] = useState(0);
  const { rows, running } = job;
  useEffect(() => {
    ref.current?.showModal();
    fetch('/api/organize')
      .then((r) => r.json())
      .then((d) => {
        if (d.model && d.host) config(d.model + ' · ' + d.host);
      })
      .catch(() => {});
  }, []);
  const failed = rows.filter((r) => r.error).length,
    done = rows.filter((r) => r.result).length;
  const pending = rows.length - done - failed;
  const causes = new Map<string, number>();
  for (const row of rows)
    if (row.error) {
      const cause = row.failure ?? '旧记录未保存原因';
      causes.set(cause, (causes.get(cause) ?? 0) + 1);
    }
  const list = rows.filter(
    (r) =>
      r.group === group && (group !== 0 || r.applied || keys.some((k) => changed(r, k))),
  );
  const saved = rows.filter((r) => r.applied).length;
  const eligible = rows.filter(
    (r) => !r.group && !r.applied && r.result && keys.some((k) => trusted(r, k)),
  ).length;
  const suggestions = rows.filter(
    (r) => !r.group && !r.applied && keys.some((k) => changed(r, k)),
  ).length;
  const experimentActive = rows.some((r) => r.group);
  const stats = report(group ? rows : [], job.weak, group);
  function download() {
    const data = {
      batch: job.batch,
      created: new Date().toISOString(),
      group: groups[group],
      weak: job.weak,
      attempts: job.attempts,
      fields: job.fields,
      ...stats,
      rows: rows.map((r) => ({
        id: r.id,
        group: groups[r.group],
        ms: r.ms,
        error: r.error,
        weight: r.example?.weight,
        truth: r.truth,
      })),
    };
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
    );
    link.download =
      'EchoArchive-' + groups[group] + '-' + job.batch.slice(0, 8) + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  }
  const n = rows.length ? pending : selection.length;
  function start(retry = false) {
    const size = retry ? failed : n;
    if (
      !confirm(
        ((rows.length ? job.network && catalog !== false : network)
          ? '将记住联网选择，可在设置中关闭。资料缺失或冲突时，将歌名、歌手等资料发送至 MusicBrainz，未匹配时发送至 Apple 音乐目录核对录音，向支持搜索的通义模型请求联网搜索，可能额外计费。'
          : '') +
          '向 ' +
          api +
          ' 发送 ' +
          size +
          ' 首歌的歌名、歌手、专辑、每首最多 600 字符歌词和音频特征摘要，优先使用有效缓存，未命中才请求模型，可能产生费用。继续吗？',
      )
    )
      return;
    if (!rows.length) {
      useAI.setState({ catalog: network, experiment: false });
      const batch = split(selection);
      set({
        network,
        refresh,
        rows: experiment ? batch : batch.map((r) => ({ ...r, group: 0 })),
        fields,
        batch: crypto.randomUUID(),
        attempts: 0,
        weak: false,
      });
    }
    note('');
    void run(retry, api);
  }
  return (
    <dialog
      ref={ref}
      onCancel={close}
      aria-label="智能整理"
      className="glass-modal m-auto w-[min(94vw,42rem)] rounded-3xl text-inherit backdrop:bg-black/60"
    >
      <div className="flex max-h-[87dvh] flex-col text-sm">
        <header className="flex items-center justify-between px-6 py-4 border-b border-slate-400/20">
          <h2 className="text-xl font-bold">
            智能整理 · {rows.length || selection.length} 首
          </h2>
          <button aria-label="关闭智能整理" className={btn} onClick={close}>
            <X size={18} />
          </button>
        </header>
        <div className="overflow-y-auto space-y-4 p-5">
          {!rows.length ? (
            <>
              <p>
                AI 会检查歌手、专辑、年份、语种、曲风、人声和情绪。你确认后才会修改曲库。
              </p>
              {experiment && (
                <p>实验室已启用本批对照实验，请选择至少 3 组歌曲并保留情绪。</p>
              )}
              <label className="block">
                <input
                  type="checkbox"
                  checked={network}
                  onChange={(e) => setNetwork(e.target.checked)}
                />{' '}
                按需联网核对 · 仅在资料缺失或冲突时查询音乐目录
              </label>
              <details className="space-y-3 rounded-2xl bg-slate-400/10 p-4">
                <summary className="cursor-pointer font-semibold">
                  高级选项{experiment ? ' · 对照实验已开启' : ''}
                </summary>
                <h3 className="font-bold">要检查哪些资料</h3>
                <div className="flex flex-wrap gap-2">
                  {keys.map((k) => (
                    <button
                      key={k}
                      aria-pressed={fields.includes(k)}
                      className={fields.includes(k) ? primary : btn}
                      onClick={() =>
                        choose(
                          fields.includes(k)
                            ? fields.filter((x) => x !== k)
                            : [...fields, k],
                        )
                      }
                    >
                      {labels[k]}
                    </button>
                  ))}
                </div>
                <label className="block">
                  <input
                    type="checkbox"
                    checked={refresh}
                    onChange={(e) => setRefresh(e.target.checked)}
                  />{' '}
                  忽略缓存，重新分析
                </label>{' '}
              </details>
              {!fields.length && <p>请在高级选项中至少选一项资料。</p>}
            </>
          ) : (
            <>
              <div className="flex flex-wrap gap-2 items-center justify-between">
                <b>
                  已分析 {done} · 失败 {failed} · 剩余 {pending}
                </b>
                <button
                  disabled={running}
                  className={btn}
                  onClick={() => {
                    if (
                      confirm(
                        '清除本批进度、报告和撤销记录？已写入的曲库与学习记录保留。',
                      )
                    ) {
                      set({ rows: [], attempts: 0 });
                      tab(0);
                      seek(0);
                      note('');
                    }
                  }}
                >
                  重新选歌
                </button>
              </div>
              <div
                aria-hidden="true"
                className="flex h-2 overflow-hidden rounded-full bg-slate-400/20"
              >
                <span
                  className="bg-emerald-500"
                  style={{ width: (done / rows.length) * 100 + '%' }}
                />
                <span
                  className="bg-rose-400"
                  style={{ width: (failed / rows.length) * 100 + '%' }}
                />
              </div>
              <p className="text-sm">
                有建议 {suggestions} 首 · 已修改 {saved} 首。
                {running && '关闭窗口后仍会继续。'}
              </p>
              <details open={failed > 0} className="space-y-2 text-xs opacity-80">
                <summary className="cursor-pointer py-1">查看处理详情</summary>
                {failed > 0 && (
                  <p className="text-xs opacity-80">
                    {[...causes]
                      .map(([reason, n]) => reason + ' ' + n + ' 首')
                      .join(' · ')}
                  </p>
                )}
                {experimentActive && (
                  <p className="text-sm">
                    本批开启了对照实验。只有「整理与训练」组可写入曲库，验证集和测试集留作盲评。
                  </p>
                )}
                <p>
                  已复用 {rows.filter((r) => r.cached).length} 首 · 成功项平均{' '}
                  {Math.round(
                    rows.reduce((s, r) => s + (r.ms || 0), 0) / Math.max(done, 1),
                  )}{' '}
                  ms / 首 · 刷新后可续跑
                </p>
              </details>
            </>
          )}
          {(n > 0 || failed > 0) && (
            <div className="space-y-3 rounded-xl bg-slate-400/10 p-4">
              <p className="text-xs opacity-80">
                {!api
                  ? '模型暂不可用，请检查服务配置。'
                  : '未命中缓存时调用 AI，可能产生费用。不会上传音频。'}
              </p>
              <div className="flex gap-2">
                {running ? (
                  <button
                    className={btn}
                    onClick={() => {
                      stopAfterCurrent();
                      note('当前请求结束后暂停');
                    }}
                  >
                    暂停
                  </button>
                ) : (
                  <>
                    {!!n && (
                      <button
                        className={primary}
                        disabled={
                          !api ||
                          (!rows.length &&
                            (!fields.length ||
                              (experiment &&
                                (!fields.includes('moods') ||
                                  new Set(
                                    selection.map((s) =>
                                      (s.artist + s.title)
                                        .toLowerCase()
                                        .replace(/\s/g, ''),
                                    ),
                                  ).size < 3))))
                        }
                        onClick={() => start()}
                      >
                        {rows.length ? '继续整理' : '开始整理'}
                      </button>
                    )}
                    {!!failed && (
                      <button className={btn} disabled={!api} onClick={() => start(true)}>
                        重试失败项
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
          <p role="status" className="accent-text font-semibold empty:hidden">
            {msg}
          </p>
          {!!rows.length && (
            <>
              {experimentActive && (
                <details className="space-y-2">
                  <summary className="cursor-pointer text-sm font-semibold">
                    实验分组{group ? ' · ' + groups[group] : ' · 仅显示可整理的歌曲'}
                  </summary>
                  <div className="flex flex-wrap gap-2">
                    {groups.map((name, i) => (
                      <button
                        key={name}
                        className={i === group ? primary : btn}
                        onClick={() => {
                          tab(i);
                          seek(0);
                        }}
                      >
                        {name} · {rows.filter((x) => x.group === i).length}
                      </button>
                    ))}
                  </div>
                </details>
              )}
              {!group ? (
                <>
                  <p>
                    {eligible
                      ? '一键补全只填空缺，保留已有资料。'
                      : suggestions
                        ? '建议与现有资料不同，请勾选想修改的内容。'
                        : running
                          ? '正在检查歌曲…'
                          : saved
                            ? '本批修改可撤销。'
                            : '暂无可采纳的修改。'}
                    {!enabled && '偏好学习已关闭。'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {!!eligible && (
                      <button
                        className={primary}
                        disabled={running}
                        onClick={() => {
                          if (
                            confirm(
                              '只补充 AI 与文件一致的空缺资料，情绪需单独确认，已有内容不变。继续吗？',
                            )
                          )
                            note('已补齐 ' + apply() + ' 首');
                        }}
                      >
                        一键补全 · {eligible} 首
                      </button>
                    )}
                    {enabled &&
                      rows.some((r) => !r.group && !r.applied && r.result?.moods) && (
                        <button
                          className={eligible ? btn : primary}
                          disabled={running}
                          onClick={() => {
                            if (
                              confirm(
                                '补充或更新自动生成的情绪标签，并用于本地偏好学习。保留手动标签，跳过实验保留曲目。继续吗？',
                              )
                            )
                              note(
                                '已采纳 ' +
                                  apply(undefined, undefined, false, true) +
                                  ' 首',
                              );
                          }}
                        >
                          批量采纳情绪标签
                        </button>
                      )}
                    {!!saved && (
                      <button
                        className={btn}
                        disabled={running}
                        onClick={() => {
                          if (
                            confirm(
                              '撤销本批写入及对应学习记录？已再次编辑的曲目会跳过。',
                            )
                          )
                            note('已撤销 ' + apply(undefined, undefined, true) + ' 首');
                        }}
                      >
                        <RotateCcw className="inline" size={14} /> 撤销本批
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <h3 className="font-bold">
                    四组对照 · 训练 {stats.trained} 首 · 已评估 {stats.count} 首
                  </h3>
                  <label>
                    <input
                      type="checkbox"
                      checked={job.weak}
                      onChange={(e) => set({ weak: e.target.checked })}
                    />{' '}
                    实验额外使用未确认的训练集模型情绪 · 权重 0.1，仅本报告
                  </label>
                  <button className={btn} disabled={!stats.count} onClick={download}>
                    导出实验报告 JSON
                  </button>
                  {stats.count > 0 &&
                    stats.metrics.map((m) => (
                      <div key={m.label}>
                        <div className="flex justify-between gap-2">
                          <b>{m.label}</b>
                          <span>
                            F1 {m.f1.toFixed(3)} · 需调整 {Math.round(m.change * 100)}%
                          </span>
                        </div>
                        <div className="mt-1 h-2 rounded-full bg-slate-400/15">
                          <div
                            className="h-full rounded-full bg-[var(--accent)]"
                            style={{ width: m.f1 * 100 + '%' }}
                          />
                        </div>
                      </div>
                    ))}
                  <p>
                    仅用本批训练集重算。需调整指标签集合有差异，非实际修改次数。先完成训练与验证，再查看测试集。
                  </p>
                </>
              )}
              {list.slice(page * 10, page * 10 + 10).map((r) => (
                <Review key={r.id + !!r.result + !!r.applied} r={r} />
              ))}
              {list.length > 10 && (
                <div className="flex justify-between">
                  <button className={btn} disabled={!page} onClick={() => seek(page - 1)}>
                    上一页
                  </button>
                  {page + 1} / {Math.ceil(list.length / 10)}
                  <button
                    className={btn}
                    disabled={(page + 1) * 10 >= list.length}
                    onClick={() => seek(page + 1)}
                  >
                    下一页
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
