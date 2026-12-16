import { useEffect, useRef, useState } from 'react';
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
        <p>{r.error ? '请求失败' : '等待处理'}</p>
      ) : (
        <>
          {!blind && (
            <div className="space-y-2">
              <p className="text-xs opacity-80">
                模型建议 · {r.lookupState || '未联网核对'}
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
                .filter((k) => r.result?.[k])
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
  const [network, setNetwork] = useState(false);
  const [experiment, mode] = useState(false);
  const [group, tab] = useState(0);
  const [price, cost] = useState('');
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
  const list = rows.filter((r) => r.group === group);
  const experimentActive = rows.some((r) => r.group);
  const stats = report(rows, job.weak, group);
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
        ((rows.length ? job.network : network)
          ? '将歌名和歌手发送至 MusicBrainz，未匹配时发送至 Apple 音乐目录核对录音，向支持搜索的通义模型请求联网搜索，可能额外计费。'
          : '') +
          '向 ' +
          api +
          ' 发送 ' +
          size +
          ' 首歌的歌名、歌手、专辑、每首最多 600 字符歌词和音频特征摘要，每首一次请求。可能产生费用。继续吗？',
      )
    )
      return;
    if (!rows.length) {
      const batch = split(selection);
      set({
        network,
        rows: experiment ? batch : batch.map((r) => ({ ...r, group: 0 })),
        fields,
        batch: crypto.randomUUID(),
        attempts: 0,
        weak: false,
      });
    }
    note('');
    void run(retry);
  }
  return (
    <dialog
      ref={ref}
      onCancel={close}
      aria-label="智能整理"
      className="glass-modal m-auto w-[min(94vw,50rem)] rounded-3xl text-inherit backdrop:bg-black/60"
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
              <p>默认整理当前列表，勾选歌曲后只整理所选。先生成建议，审核后写入。</p>
              <h3 className="font-bold">需要核对的字段</h3>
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
                  checked={network}
                  onChange={(e) => setNetwork(e.target.checked)}
                />{' '}
                联网核对 · MusicBrainz、Apple 音乐目录与通义搜索
              </label>
              <label className="block">
                <input
                  type="checkbox"
                  checked={experiment}
                  onChange={(e) => mode(e.target.checked)}
                />{' '}
                对照实验 · 按歌手和歌名去重分组，约 70% 训练、15% 验证、15% 测试
              </label>
              {experiment && (
                <p>
                  至少 3 组歌曲并勾选情绪。验证和测试曲目仅用于盲标，不会写入曲库或训练。
                </p>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <b>
                  已完成 {done} · 失败 {failed} · 剩余 {pending}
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
                  新一批
                </button>
              </div>
              <progress
                className="w-full accent-current"
                max={rows.length}
                value={done + failed}
              />
              <p>
                已尝试 {job.attempts} 次 · 成功项平均{' '}
                {Math.round(
                  rows.reduce((s, r) => s + (r.ms || 0), 0) / Math.max(done, 1),
                )}{' '}
                ms / 首 · 关闭窗口后继续，刷新后可续跑
              </p>
            </>
          )}
          {(n > 0 || failed > 0) && (
            <div className="space-y-3 rounded-xl bg-slate-400/10 p-4">
              <p>{api || '等待模型配置'} · 按首请求，费用以服务商账单为准</p>
              <label>
                预估单价{' '}
                <input
                  className="w-24 rounded-lg bg-slate-500/15 p-2"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="元 / 首"
                  value={price}
                  onChange={(e) => cost(e.target.value)}
                />{' '}
                {price && Number(price) >= 0
                  ? '预计 ¥' + ((n + failed) * Number(price)).toFixed(4)
                  : '可选'}
              </label>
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
                        {rows.length ? '继续整理' : '开始模型增强'}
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
          <p role="status">{msg}</p>
          {!!rows.length && (
            <>
              {experimentActive && (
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
              )}
              {!group ? (
                <>
                  <p>
                    批量仅补空，要求文件信息或本地情绪与模型一致。已有值需逐项勾选才能替换。文件与模型都可能出错，请核实年份及专辑。
                    {!enabled && '偏好学习已关闭。'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      className={btn}
                      disabled={running}
                      onClick={() => {
                        if (confirm('仅写入双重匹配的空字段。其余字段请先逐首审核。'))
                          note('已补齐 ' + apply() + ' 首');
                      }}
                    >
                      批量补齐双重匹配项
                    </button>
                    <button
                      className={btn}
                      disabled={running || !enabled || !job.fields.includes('moods')}
                      onClick={() => {
                        if (
                          confirm(
                            '将模型情绪写入尚未审核的曲目并以 0.3 权重学习（目录匹配时 0.4）。仅替换自动情绪或空值，跳过人工标签和验证、测试曲目。继续吗？',
                          )
                        )
                          note(
                            '已采纳 ' + apply(undefined, undefined, false, true) + ' 首',
                          );
                      }}
                    >
                      批量采纳模型情绪
                    </button>
                    <button
                      className={btn}
                      disabled={running}
                      onClick={() => {
                        if (
                          confirm('撤销本批写入及对应学习记录？已再次编辑的曲目会跳过。')
                        )
                          note('已撤销 ' + apply(undefined, undefined, true) + ' 首');
                      }}
                    >
                      <RotateCcw className="inline" size={14} /> 撤销本批
                    </button>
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
