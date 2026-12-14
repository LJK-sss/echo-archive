import {
  type ChangeEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { PlayMode } from '../../types/music';

export const PLAY_MODE_META: Record<PlayMode, { label: string; tooltip: string }> = {
  sequence: {
    label: '列表循环',
    tooltip: '播放模式：列表循环（点击切换）',
  },
  single: {
    label: '单曲循环',
    tooltip: '播放模式：单曲循环（点击切换）',
  },
  shuffle: {
    label: '随机播放',
    tooltip: '播放模式：随机播放（点击切换）',
  },
};

/**
 * 格式化当前播放时间为 mm:ss，未播放或非法值时兜底返回 00:00
 */
export function formatPlaybackTime(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) {
    return '00:00';
  }
  const minutes = Math.floor(totalSec / 60);
  const seconds = Math.floor(totalSec % 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * 播放器运行时协同状态：
 * 1) 使用引用计数跟踪进度条拖动锁，避免底栏与全屏浮层拖动时被 <audio> timeupdate/50ms 定时器回弹；
 * 2) 同步 <audio> 真实元数据时长，优先于占位 metadata 时长（如本地导入 durationSec=0 的音频）。
 */
class PlayerRuntime {
  private seekingCount = 0;
  private audioDuration = 0;
  private durationListeners = new Set<() => void>();

  enterSeek(): void {
    this.seekingCount += 1;
  }

  leaveSeek(): void {
    this.seekingCount = Math.max(0, this.seekingCount - 1);
  }

  isSeeking(): boolean {
    return this.seekingCount > 0;
  }

  setAudioDuration(duration: number): void {
    const normalized = Number.isFinite(duration) && duration > 0 ? duration : 0;
    if (this.audioDuration === normalized) return;
    this.audioDuration = normalized;
    this.durationListeners.forEach((listener) => listener());
  }

  getAudioDuration(): number {
    return this.audioDuration;
  }

  subscribeDuration = (listener: () => void): (() => void) => {
    this.durationListeners.add(listener);
    return () => {
      this.durationListeners.delete(listener);
    };
  };

  resetForTest(): void {
    this.seekingCount = 0;
    this.audioDuration = 0;
    this.durationListeners.forEach((listener) => listener());
  }
}

export const playerRuntime = new PlayerRuntime();

/**
 * 订阅 <audio> 解析到的真实时长，若尚未就绪则回退到歌曲元数据 durationSec
 */
export function useAudioDuration(fallbackDurationSec: number): number {
  const audioDuration = useSyncExternalStore(
    playerRuntime.subscribeDuration,
    () => playerRuntime.getAudioDuration(),
    () => 0,
  );
  return audioDuration > 0 ? audioDuration : Math.max(0, fallbackDurationSec);
}

interface UseProgressScrubOptions {
  currentTime: number;
  duration: number;
  onSeek: (timeSec: number) => void;
}

/**
 * 共享进度条拖动锁 Hook：
 * 拖拽期间锁定局部预览时间，松手后再触发唯一一次 seek() 提交。
 */
export function useProgressScrub({
  currentTime,
  duration,
  onSeek,
}: UseProgressScrubOptions) {
  const [isSeeking, setIsSeeking] = useState(false);
  const [seekPreviewTime, setSeekPreviewTime] = useState(currentTime);

  const isSeekingRef = useRef(false);
  const seekPreviewTimeRef = useRef(currentTime);
  const hasChangedRef = useRef(false);
  const onSeekRef = useRef(onSeek);
  onSeekRef.current = onSeek;

  const startSeek = useCallback(() => {
    if (isSeekingRef.current) return;
    isSeekingRef.current = true;
    hasChangedRef.current = false;
    seekPreviewTimeRef.current = currentTime;
    setIsSeeking(true);
    setSeekPreviewTime(currentTime);
    playerRuntime.enterSeek();
  }, [currentTime]);

  const commitSeek = useCallback(() => {
    if (!isSeekingRef.current) return;
    isSeekingRef.current = false;
    setIsSeeking(false);
    playerRuntime.leaveSeek();
    if (hasChangedRef.current) {
      hasChangedRef.current = false;
      onSeekRef.current(seekPreviewTimeRef.current);
    }
  }, []);

  useEffect(() => {
    if (!isSeeking) return;
    const handleWindowRelease = () => {
      commitSeek();
    };
    window.addEventListener('pointerup', handleWindowRelease);
    window.addEventListener('mouseup', handleWindowRelease);
    window.addEventListener('touchend', handleWindowRelease);
    window.addEventListener('pointercancel', handleWindowRelease);

    return () => {
      window.removeEventListener('pointerup', handleWindowRelease);
      window.removeEventListener('mouseup', handleWindowRelease);
      window.removeEventListener('touchend', handleWindowRelease);
      window.removeEventListener('pointercancel', handleWindowRelease);
    };
  }, [isSeeking, commitSeek]);

  // 组件卸载时若仍处于拖拽中，务必释放全局拖拽锁，防止泄漏
  useEffect(() => {
    return () => {
      if (isSeekingRef.current) {
        isSeekingRef.current = false;
        playerRuntime.leaveSeek();
      }
    };
  }, []);

  const handleChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const nextVal = Number(e.target.value);
    if (!Number.isFinite(nextVal)) return;

    if (isSeekingRef.current) {
      hasChangedRef.current = true;
      seekPreviewTimeRef.current = nextVal;
      setSeekPreviewTime(nextVal);
      return;
    }

    onSeekRef.current(nextVal);
  }, []);

  const displayTime = isSeeking ? seekPreviewTime : currentTime;
  const clampedDisplayTime =
    duration > 0
      ? Math.min(duration, Math.max(0, displayTime))
      : Math.max(0, displayTime);
  const progressPercent =
    duration > 0 ? Math.min(100, Math.max(0, (clampedDisplayTime / duration) * 100)) : 0;

  return {
    displayTime: clampedDisplayTime,
    progressPercent,
    isSeeking,
    handlePointerDown: startSeek,
    handleMouseDown: startSeek,
    handleTouchStart: startSeek,
    handlePointerUp: commitSeek,
    handleMouseUp: commitSeek,
    handleTouchEnd: commitSeek,
    handleChange,
  };
}

/**
 * 共享音量控制与一键静音恢复 Hook
 */
export function useVolumeControl(volume: number, setVolume: (v: number) => void) {
  const lastNonZeroVolumeRef = useRef(volume > 0.001 ? volume : 0.75);

  useEffect(() => {
    if (volume > 0.001) {
      lastNonZeroVolumeRef.current = volume;
    }
  }, [volume]);

  const isMuted = volume <= 0.001;

  const toggleMute = useCallback(() => {
    if (isMuted) {
      setVolume(lastNonZeroVolumeRef.current || 0.75);
    } else {
      lastNonZeroVolumeRef.current = volume > 0.001 ? volume : 0.75;
      setVolume(0);
    }
  }, [isMuted, volume, setVolume]);

  const handleVolumeChange = useCallback(
    (nextVal: number) => {
      if (!Number.isFinite(nextVal)) return;
      const clamped = Math.min(1, Math.max(0, nextVal));
      if (clamped > 0.001) {
        lastNonZeroVolumeRef.current = clamped;
      }
      setVolume(clamped);
    },
    [setVolume],
  );

  return {
    isMuted,
    volumePercent: Math.round(Math.min(100, Math.max(0, volume * 100))),
    toggleMute,
    handleVolumeChange,
  };
}
