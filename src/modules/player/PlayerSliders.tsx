import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { formatDisplayTime } from '../../utils/lrc';
import { formatPlaybackTime, useProgressScrub, useVolumeControl } from './playerShared';

interface ProgressBarProps {
  currentTime: number;
  duration: number;
  disabled?: boolean;
  onSeek: (timeSec: number) => void;
  ariaLabel?: string;
  className?: string;
}

/**
 * 分层 4px 细轨道进度条：
 * 原生 <input type="range"> 透明叠放在视觉轨道之上，绝不直接给 16px input 涂背景色。
 */
export function ProgressBar({
  currentTime,
  duration,
  disabled = false,
  onSeek,
  ariaLabel = '播放进度',
  className = '',
}: ProgressBarProps) {
  const {
    displayTime,
    progressPercent,
    isSeeking,
    handlePointerDown,
    handleMouseDown,
    handleTouchStart,
    handlePointerUp,
    handleMouseUp,
    handleTouchEnd,
    handleChange,
  } = useProgressScrub({ currentTime, duration, onSeek });

  const safeMax = duration > 0 ? duration : 0;
  const safeValue = safeMax > 0 ? Math.min(displayTime, safeMax) : 0;
  const isInteractive = !disabled && safeMax > 0;

  return (
    <div
      className={`flex items-center gap-2.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400 ${className}`}
    >
      <span
        data-testid="progress-current-time"
        className={`w-10 text-right transition-colors ${
          isSeeking ? 'accent-text font-semibold' : ''
        }`}
      >
        {formatPlaybackTime(displayTime)}
      </span>

      <div className="group relative flex h-4 flex-1 items-center">
        <div
          className={`relative w-full overflow-hidden rounded-full transition-[height] ${
            isSeeking ? 'h-1.5' : 'h-1 group-hover:h-1.5'
          }`}
          style={{ background: 'var(--track-bg)' }}
        >
          <div
            className="h-full rounded-full transition-none"
            style={{ width: `${progressPercent}%`, background: 'var(--accent)' }}
          />
        </div>

        <div
          className={`pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow ring-2 ring-black/15 transition-none ${
            isSeeking
              ? 'scale-110 opacity-100'
              : 'scale-75 opacity-0 group-hover:scale-100 group-hover:opacity-100'
          }`}
          style={{ left: `${progressPercent}%` }}
        />

        <input
          type="range"
          min={0}
          max={safeMax}
          step={0.1}
          value={safeValue}
          disabled={!isInteractive}
          aria-label={ariaLabel}
          onPointerDown={handlePointerDown}
          onMouseDown={handleMouseDown}
          onTouchStart={handleTouchStart}
          onPointerUp={handlePointerUp}
          onMouseUp={handleMouseUp}
          onTouchEnd={handleTouchEnd}
          onChange={handleChange}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
      </div>

      <span data-testid="progress-duration-time" className="w-10">
        {formatDisplayTime(duration)}
      </span>
    </div>
  );
}

interface VolumeControlProps {
  volume: number;
  onVolumeChange: (volume: number) => void;
  widthClass?: string;
  className?: string;
}

/**
 * 分层 4px 细轨道音量条（含一键静音/恢复切换）
 */
export function VolumeControl({
  volume,
  onVolumeChange,
  widthClass = 'w-20',
  className = '',
}: VolumeControlProps) {
  const { isMuted, volumePercent, toggleMute, handleVolumeChange } = useVolumeControl(
    volume,
    onVolumeChange,
  );

  const VolumeIcon = isMuted ? VolumeX : volume <= 0.5 ? Volume1 : Volume2;

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <button
        type="button"
        onClick={toggleMute}
        aria-label={isMuted ? '取消静音' : '静音'}
        title={isMuted ? '点击恢复音量' : '点击静音'}
        className="rounded-lg p-1 text-slate-600 transition hover:bg-black/10 dark:text-slate-300 dark:hover:bg-white/10"
      >
        <VolumeIcon className="h-4 w-4" />
      </button>

      <div className={`group relative flex h-4 items-center ${widthClass}`}>
        <div
          className="relative h-1 w-full overflow-hidden rounded-full transition-[height] group-hover:h-1.5"
          style={{ background: 'var(--track-bg)' }}
        >
          <div
            className="h-full rounded-full transition-none"
            style={{ width: `${volumePercent}%`, background: 'var(--accent)' }}
          />
        </div>

        <div
          className="pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white opacity-0 shadow ring-1 ring-black/15 transition-none group-hover:scale-110 group-hover:opacity-100"
          style={{ left: `${volumePercent}%` }}
        />

        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          aria-label="音量调节"
          onChange={(e) => handleVolumeChange(Number(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>
    </div>
  );
}
