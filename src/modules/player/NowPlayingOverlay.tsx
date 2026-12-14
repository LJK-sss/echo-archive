import {
  ChevronDown,
  FileText,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMusicStore } from '../../store/useMusicStore';
import { findActiveLrcIndex, parseLrc } from '../../utils/lrc';
import { ProgressBar, VolumeControl } from './PlayerSliders';
import { PLAY_MODE_META, useAudioDuration } from './playerShared';

function isInteractiveElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON';
}

export function NowPlayingOverlay() {
  const isNowPlayingOpen = useMusicStore((s) => s.isNowPlayingOpen);
  const currentSong = useMusicStore((s) => s.currentSong);
  const queue = useMusicStore((s) => s.queue);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const playMode = useMusicStore((s) => s.playMode);
  const currentTime = useMusicStore((s) => s.currentTime);
  const volume = useMusicStore((s) => s.volume);

  const closeNowPlaying = useMusicStore((s) => s.closeNowPlaying);
  const togglePlay = useMusicStore((s) => s.togglePlay);
  const nextSong = useMusicStore((s) => s.nextSong);
  const prevSong = useMusicStore((s) => s.prevSong);
  const cyclePlayMode = useMusicStore((s) => s.cyclePlayMode);
  const seek = useMusicStore((s) => s.seek);
  const setVolume = useMusicStore((s) => s.setVolume);
  const openLyricsModal = useMusicStore((s) => s.openLyricsModal);

  const [entered, setEntered] = useState(false);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const effectiveDuration = useAudioDuration(currentSong?.durationSec ?? 0);

  const lines = useMemo(
    () => (currentSong ? parseLrc(currentSong.lrcRaw) : []),
    [currentSong],
  );
  const activeIdx = findActiveLrcIndex(lines, currentTime);

  // 平滑展开入场动画
  useEffect(() => {
    if (!isNowPlayingOpen) {
      setEntered(false);
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      setEntered(true);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isNowPlayingOpen]);

  // 键盘快捷键：Esc 收起浮层，Space 播放/暂停（避开输入框、按钮及上层歌词弹窗）
  useEffect(() => {
    if (!isNowPlayingOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (useMusicStore.getState().lyricsModalSongId !== null) {
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        closeNowPlaying();
        return;
      }

      if (e.key === ' ' || e.code === 'Space') {
        if (
          isInteractiveElement(e.target) ||
          isInteractiveElement(document.activeElement)
        ) {
          return;
        }
        e.preventDefault();
        togglePlay();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isNowPlayingOpen, closeNowPlaying, togglePlay]);

  // 歌词当前句变化时自动平滑居中滚动
  useEffect(() => {
    if (!isNowPlayingOpen || activeIdx < 0) return;
    const activeEl = lineRefs.current[activeIdx];
    activeEl?.scrollIntoView?.({
      behavior: 'smooth',
      block: 'center',
    });
  }, [activeIdx, currentSong?.id, isNowPlayingOpen]);

  if (!isNowPlayingOpen || !currentSong) return null;

  const ModeIcon =
    playMode === 'single' ? Repeat1 : playMode === 'shuffle' ? Shuffle : Repeat;
  const modeMeta = PLAY_MODE_META[playMode];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="全屏沉浸式播放浮层"
      className={`glass-modal fixed inset-0 z-50 flex flex-col overflow-hidden transition-all duration-300 ease-out ${
        entered ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'
      }`}
    >
      {/* 当前歌曲专属氛围光晕 */}
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div
          className="aura-orb absolute -left-24 top-10 h-[420px] w-[420px] rounded-full blur-[120px]"
          style={{
            background: `radial-gradient(circle, ${currentSong.aura.c1} 0%, transparent 70%)`,
          }}
        />
        <div
          className="aura-orb absolute -right-24 bottom-10 h-[460px] w-[460px] rounded-full blur-[120px]"
          style={{
            background: `radial-gradient(circle, ${currentSong.aura.c2} 0%, transparent 70%)`,
          }}
        />
      </div>

      {/* 顶部栏：状态徽标 + 歌词校对入口 + 向下收起 */}
      <header className="flex shrink-0 items-center justify-between px-6 py-4 sm:px-10">
        <div className="flex flex-wrap items-center gap-2">
          <span className="accent-soft-bg accent-text inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-xs font-semibold">
            {isPlaying && (
              <span className="flex h-3 items-end gap-[2px]" aria-hidden="true">
                <span
                  className="eq-1 h-3 w-[2px] rounded-full"
                  style={{ background: 'var(--accent)' }}
                />
                <span
                  className="eq-2 h-3 w-[2px] rounded-full"
                  style={{ background: 'var(--accent)' }}
                />
                <span
                  className="eq-3 h-3 w-[2px] rounded-full"
                  style={{ background: 'var(--accent)' }}
                />
              </span>
            )}
            <span>{isPlaying ? '正在播放 · 沉浸模式' : '已暂停 · 沉浸模式'}</span>
          </span>
          <span className="hidden rounded-full bg-black/5 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-white/10 dark:text-slate-300 sm:inline-flex">
            {currentSong.language}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openLyricsModal(currentSong.id)}
            className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white/60 px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-white/90 dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/20"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>校对歌词</span>
          </button>

          <button
            type="button"
            onClick={closeNowPlaying}
            aria-label="收起全屏播放浮层"
            title="收起 (Esc)"
            className="rounded-full border border-black/10 bg-white/60 p-2 text-slate-700 transition hover:bg-black/10 dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/20"
          >
            <ChevronDown className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* 双栏沉浸主体（小屏单列可滚动，大屏左右双栏居陈） */}
      <div className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 grid-cols-1 gap-8 overflow-y-auto px-6 pb-8 pt-2 lg:grid-cols-2 lg:items-center lg:gap-12 lg:overflow-hidden lg:px-10">
        {/* 左栏：大封面 + 曲目信息 + 完整播控 + 进度拖动锁 + 音量 */}
        <div className="flex flex-col items-center gap-5 text-center">
          <div className="relative">
            <div
              className={`absolute -inset-4 -z-10 rounded-[2rem] bg-gradient-to-br opacity-45 blur-2xl transition-transform duration-700 ${
                currentSong.coverGradient
              } ${isPlaying ? 'scale-105' : 'scale-95'}`}
            />
            <div
              className={`relative flex h-56 w-56 items-center justify-center overflow-hidden rounded-3xl bg-gradient-to-br text-white shadow-2xl ring-1 ring-white/25 transition-transform duration-500 sm:h-72 sm:w-72 ${
                currentSong.coverGradient
              } ${isPlaying ? 'scale-100' : 'scale-95'}`}
            >
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.35),transparent_55%)]" />
              <div className="flex h-24 w-24 items-center justify-center rounded-full border border-white/30 bg-black/20 backdrop-blur-md">
                <Music2 className="h-10 w-10 text-white/95" />
              </div>
            </div>
          </div>

          <div className="max-w-md space-y-1.5">
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              {currentSong.title}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {currentSong.artist} · {currentSong.album} · {currentSong.year}
            </p>
            {currentSong.moods.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                {currentSong.moods.map((mood) => (
                  <span
                    key={mood}
                    className="rounded-full bg-black/5 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-white/10 dark:text-slate-300"
                  >
                    #{mood}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="w-full max-w-md space-y-4">
            <ProgressBar
              currentTime={currentTime}
              duration={effectiveDuration}
              onSeek={seek}
              ariaLabel="全屏播放进度"
              className="w-full"
            />

            <div className="flex items-center justify-center gap-4 sm:gap-5">
              <button
                type="button"
                onClick={cyclePlayMode}
                title={modeMeta.tooltip}
                aria-label={`全屏切换播放模式：${modeMeta.label}`}
                className={`rounded-full p-2 transition hover:bg-black/10 dark:hover:bg-white/10 ${
                  playMode === 'sequence'
                    ? 'text-slate-600 dark:text-slate-300'
                    : 'accent-soft-bg accent-text'
                }`}
              >
                <ModeIcon className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={prevSong}
                disabled={queue.length === 0}
                aria-label="全屏上一首"
                title="上一首"
                className="rounded-full p-2.5 text-slate-700 transition hover:bg-black/10 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-white/10"
              >
                <SkipBack className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? '全屏暂停' : '全屏播放'}
                title={isPlaying ? '暂停 (Space)' : '播放 (Space)'}
                className="accent-btn flex h-14 w-14 items-center justify-center rounded-full text-white transition hover:scale-105 active:scale-95"
              >
                {isPlaying ? (
                  <Pause className="h-6 w-6 fill-current" />
                ) : (
                  <Play className="h-6 w-6 translate-x-[1px] fill-current" />
                )}
              </button>

              <button
                type="button"
                onClick={() => nextSong(false)}
                disabled={queue.length === 0}
                aria-label="全屏下一首"
                title="下一首"
                className="rounded-full p-2.5 text-slate-700 transition hover:bg-black/10 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-white/10"
              >
                <SkipForward className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={() => openLyricsModal(currentSong.id)}
                title="打开歌词工作台"
                aria-label="打开歌词工作台"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-black/15 text-xs font-semibold text-slate-700 transition hover:bg-black/5 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/10"
              >
                词
              </button>
            </div>

            <div className="flex justify-center">
              <VolumeControl
                volume={volume}
                onVolumeChange={setVolume}
                widthClass="w-32"
              />
            </div>
          </div>
        </div>

        {/* 右栏：大字居中高亮同步滚动歌词（点击歌词行即 seek 跳转） */}
        <div className="flex min-h-[260px] flex-col justify-center lg:h-full lg:max-h-[68vh]">
          {lines.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-black/5 bg-black/5 px-6 py-16 text-center dark:border-white/10 dark:bg-white/5">
              <Music2 className="mb-3 h-8 w-8 text-slate-400" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                暂无同步歌词
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                可打开歌词工作台补充或校准时间轴
              </p>
              <button
                type="button"
                onClick={() => openLyricsModal(currentSong.id)}
                className="accent-btn mt-4 rounded-full px-4 py-1.5 text-xs font-semibold text-white"
              >
                去歌词工作台编辑
              </button>
            </div>
          ) : (
            <div
              data-testid="overlay-lyrics-container"
              className="max-h-[52vh] space-y-3 overflow-y-auto px-2 py-12 text-center lg:max-h-[64vh]"
            >
              {lines.map((line, i) => {
                const isActive = i === activeIdx;
                return (
                  <button
                    key={`${line.timeSec}-${i}`}
                    ref={(el) => {
                      lineRefs.current[i] = el;
                    }}
                    type="button"
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => seek(line.timeSec)}
                    className={`block w-full rounded-2xl px-4 py-2.5 transition-all duration-300 ${
                      isActive
                        ? 'accent-text scale-105 text-xl font-bold sm:text-2xl'
                        : 'text-base font-medium text-slate-500 hover:bg-black/5 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-white sm:text-lg'
                    }`}
                  >
                    {line.text}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
