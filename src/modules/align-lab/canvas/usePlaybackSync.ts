import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from 'react';
import { safeClamp, safeFinite } from '../alignEngine';
import type { AuditionTrackMode, DragState, VisibleTimeWindow } from '../types';

export interface UsePlaybackSyncParams {
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  playheadRef: RefObject<HTMLDivElement | null>;
  viewportWidthRef: MutableRefObject<number>;
  pxPerSec: number;
  pxPerSecRef: MutableRefObject<number>;
  maxTimeBoundRef: MutableRefObject<number>;
  dragStateRef: MutableRefObject<DragState | null>;
  isPanningRef: MutableRefObject<boolean>;
  isScrubbingPlayheadRef: MutableRefObject<boolean>;
  activeTimeSec: number;
  effectiveIsPlaying: boolean;
  effectiveSeekVersion: number;
  auditionTrackMode: AuditionTrackMode;
  selectedSongId: string | null;
  onDrawCanvases: () => void;
}

export interface UsePlaybackSyncResult {
  visibleWindow: VisibleTimeWindow;
  followPlayhead: boolean;
  setFollowPlayhead: Dispatch<SetStateAction<boolean>>;
  followPlayheadRef: MutableRefObject<boolean>;
  smoothTimeRef: MutableRefObject<number>;
  playClockRef: MutableRefObject<{ baseTime: number; perfNow: number }>;
  smoothCatchUpRef: MutableRefObject<boolean>;
  scrollLeftRef: MutableRefObject<number>;
  isProgrammaticScrollRef: MutableRefObject<boolean>;
  lastAutoScrollTargetRef: MutableRefObject<number | null>;
  updatePlayheadDom: (timeSec: number, pps?: number) => void;
  syncVisibleWindowIfNeeded: (currentScrollLeft: number, force?: boolean) => void;
  cancelSmoothScroll: () => void;
  startSmoothScrollTo: (targetScroll: number) => void;
}

export function usePlaybackSync({
  scrollContainerRef,
  playheadRef,
  viewportWidthRef,
  pxPerSec,
  pxPerSecRef,
  maxTimeBoundRef,
  dragStateRef,
  isPanningRef,
  isScrubbingPlayheadRef,
  activeTimeSec,
  effectiveIsPlaying,
  effectiveSeekVersion,
  auditionTrackMode,
  selectedSongId,
  onDrawCanvases,
}: UsePlaybackSyncParams): UsePlaybackSyncResult {
  const [followPlayhead, setFollowPlayhead] = useState<boolean>(true);
  const [visibleWindow, setVisibleWindow] = useState<VisibleTimeWindow>({
    startSec: 0,
    endSec: 20,
  });

  const playbackRafRef = useRef<number | null>(null);
  const smoothScrollRafRef = useRef<number | null>(null);
  const smoothCatchUpRef = useRef<boolean>(false);
  const scrollLeftRef = useRef<number>(0);
  const visibleWindowRef = useRef<VisibleTimeWindow>({ startSec: 0, endSec: 20 });
  const followPlayheadRef = useRef<boolean>(followPlayhead);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const lastAutoScrollTargetRef = useRef<number | null>(null);
  const playClockRef = useRef<{ baseTime: number; perfNow: number }>({
    baseTime: 0,
    perfNow: 0,
  });
  const smoothTimeRef = useRef<number>(0);
  const prevClockSyncRef = useRef<{
    effectiveIsPlaying: boolean;
    seekVersion: number;
    songId: string | null;
    trackMode: AuditionTrackMode;
  }>({
    effectiveIsPlaying: false,
    seekVersion: 0,
    songId: null,
    trackMode: 'original',
  });

  const onDrawCanvasesRef = useRef<() => void>(onDrawCanvases);
  onDrawCanvasesRef.current = onDrawCanvases;

  useEffect(() => {
    followPlayheadRef.current = followPlayhead;
  }, [followPlayhead]);

  const updatePlayheadDom = useCallback(
    (timeSec: number, pps = pxPerSecRef.current) => {
      const node = playheadRef.current;
      if (!node) return;
      const x = Math.max(0, safeFinite(timeSec, 0) * pps);
      node.style.transform = `translate3d(${x}px, 0, 0)`;
    },
    [playheadRef, pxPerSecRef],
  );

  const syncVisibleWindowIfNeeded = useCallback(
    (currentScrollLeft: number, force = false) => {
      const el = scrollContainerRef.current;
      const viewWidth = Math.max(1, el?.clientWidth || viewportWidthRef.current);
      const pps = pxPerSecRef.current;
      const viewStartSec = Math.max(0, currentScrollLeft / pps);
      const viewEndSec = (currentScrollLeft + viewWidth) / pps;
      const guardSec = Math.max(1.5, 160 / pps);
      const cur = visibleWindowRef.current;

      const needsUpdate =
        force ||
        viewStartSec < cur.startSec ||
        (viewStartSec > 0 && viewStartSec < cur.startSec + guardSec) ||
        viewEndSec > cur.endSec - guardSec;

      if (!needsUpdate) return;

      const overscanSec = Math.max(8, (viewWidth / pps) * 1.5);
      const nextWindow = {
        startSec: Math.max(0, viewStartSec - overscanSec),
        endSec: viewEndSec + overscanSec,
      };
      visibleWindowRef.current = nextWindow;
      setVisibleWindow(nextWindow);
    },
    [pxPerSecRef, scrollContainerRef, viewportWidthRef],
  );

  const cancelSmoothScroll = useCallback(() => {
    if (smoothScrollRafRef.current !== null) {
      cancelAnimationFrame(smoothScrollRafRef.current);
      smoothScrollRafRef.current = null;
    }
  }, []);

  const startSmoothScrollTo = useCallback(
    (targetScroll: number) => {
      const el = scrollContainerRef.current;
      if (!el) return;
      cancelSmoothScroll();
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      const clampedTarget = safeClamp(targetScroll, 0, maxScroll);
      const startScroll = el.scrollLeft;
      const distance = clampedTarget - startScroll;

      if (Math.abs(distance) < 1) {
        isProgrammaticScrollRef.current = true;
        lastAutoScrollTargetRef.current = clampedTarget;
        el.scrollLeft = clampedTarget;
        scrollLeftRef.current = clampedTarget;
        syncVisibleWindowIfNeeded(clampedTarget);
        onDrawCanvasesRef.current();
        return;
      }

      const durationMs = 280;
      const startTime = performance.now();

      const step = (now: number) => {
        const container = scrollContainerRef.current;
        if (!container) {
          smoothScrollRafRef.current = null;
          return;
        }
        const progress = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - progress, 3);
        const next = startScroll + distance * eased;

        isProgrammaticScrollRef.current = true;
        lastAutoScrollTargetRef.current = next;
        container.scrollLeft = next;
        scrollLeftRef.current = next;
        syncVisibleWindowIfNeeded(next);
        onDrawCanvasesRef.current();

        if (progress < 1) {
          smoothScrollRafRef.current = requestAnimationFrame(step);
        } else {
          smoothScrollRafRef.current = null;
        }
      };

      smoothScrollRafRef.current = requestAnimationFrame(step);
    },
    [cancelSmoothScroll, scrollContainerRef, syncVisibleWindowIfNeeded],
  );

  // Sync high-precision interpolation clock with store time & play/seek state
  useEffect(() => {
    if (isScrubbingPlayheadRef.current) {
      updatePlayheadDom(smoothTimeRef.current, pxPerSec);
      return;
    }

    const now = performance.now();
    const prev = prevClockSyncRef.current;
    const currentSongKey = selectedSongId;
    const hardSync =
      !effectiveIsPlaying ||
      !prev.effectiveIsPlaying ||
      prev.seekVersion !== effectiveSeekVersion ||
      prev.songId !== currentSongKey ||
      prev.trackMode !== auditionTrackMode;

    if (hardSync) {
      playClockRef.current = { baseTime: activeTimeSec, perfNow: now };
      smoothTimeRef.current = activeTimeSec;
      updatePlayheadDom(activeTimeSec, pxPerSec);
    } else {
      const predicted =
        playClockRef.current.baseTime + (now - playClockRef.current.perfNow) / 1000;
      const diff = activeTimeSec - predicted;
      if (Math.abs(diff) > 0.35) {
        playClockRef.current = { baseTime: activeTimeSec, perfNow: now };
        smoothTimeRef.current = activeTimeSec;
      } else {
        const blended = Math.max(0, predicted + diff * 0.2);
        playClockRef.current = { baseTime: blended, perfNow: now };
      }
      updatePlayheadDom(smoothTimeRef.current, pxPerSec);
    }

    prevClockSyncRef.current = {
      effectiveIsPlaying,
      seekVersion: effectiveSeekVersion,
      songId: currentSongKey,
      trackMode: auditionTrackMode,
    };
  }, [
    activeTimeSec,
    effectiveIsPlaying,
    effectiveSeekVersion,
    auditionTrackMode,
    selectedSongId,
    pxPerSec,
    isScrubbingPlayheadRef,
    updatePlayheadDom,
  ]);

  // 60fps interpolated playhead + synchronized scroll follower during playback
  useEffect(() => {
    if (!effectiveIsPlaying) {
      if (playbackRafRef.current !== null) {
        cancelAnimationFrame(playbackRafRef.current);
        playbackRafRef.current = null;
      }
      return undefined;
    }

    const tick = () => {
      if (!isScrubbingPlayheadRef.current) {
        const { baseTime, perfNow } = playClockRef.current;
        const smoothTime = safeClamp(
          baseTime + (performance.now() - perfNow) / 1000,
          0,
          maxTimeBoundRef.current,
        );
        smoothTimeRef.current = smoothTime;
        updatePlayheadDom(smoothTime, pxPerSecRef.current);
      }

      if (
        followPlayheadRef.current &&
        !isPanningRef.current &&
        !isScrubbingPlayheadRef.current &&
        dragStateRef.current === null
      ) {
        const el = scrollContainerRef.current;
        if (el && el.clientWidth > 0) {
          const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
          const playheadX = smoothTimeRef.current * pxPerSecRef.current;
          const desired = safeClamp(
            playheadX - el.clientWidth * 0.45,
            0,
            maxScroll,
          );
          const diff = desired - el.scrollLeft;

          if (Math.abs(diff) > 0.05) {
            let next: number;
            if (smoothCatchUpRef.current || Math.abs(diff) > 36) {
              if (Math.abs(diff) < 1.5) {
                next = desired;
                smoothCatchUpRef.current = false;
              } else {
                next = el.scrollLeft + diff * 0.2;
              }
            } else {
              next = desired;
            }

            isProgrammaticScrollRef.current = true;
            lastAutoScrollTargetRef.current = next;
            el.scrollLeft = next;
            scrollLeftRef.current = next;
            syncVisibleWindowIfNeeded(next);
          }
        }
      }

      onDrawCanvasesRef.current();
      playbackRafRef.current = requestAnimationFrame(tick);
    };

    playbackRafRef.current = requestAnimationFrame(tick);
    return () => {
      if (playbackRafRef.current !== null) {
        cancelAnimationFrame(playbackRafRef.current);
        playbackRafRef.current = null;
      }
    };
  }, [
    dragStateRef,
    effectiveIsPlaying,
    isPanningRef,
    isScrubbingPlayheadRef,
    maxTimeBoundRef,
    pxPerSecRef,
    scrollContainerRef,
    syncVisibleWindowIfNeeded,
    updatePlayheadDom,
  ]);

  // Cancel pending playback & smooth-scroll RAFs on unmount
  useEffect(() => {
    return () => {
      if (playbackRafRef.current !== null) {
        cancelAnimationFrame(playbackRafRef.current);
        playbackRafRef.current = null;
      }
      if (smoothScrollRafRef.current !== null) {
        cancelAnimationFrame(smoothScrollRafRef.current);
        smoothScrollRafRef.current = null;
      }
    };
  }, []);

  return {
    visibleWindow,
    followPlayhead,
    setFollowPlayhead,
    followPlayheadRef,
    smoothTimeRef,
    playClockRef,
    smoothCatchUpRef,
    scrollLeftRef,
    isProgrammaticScrollRef,
    lastAutoScrollTargetRef,
    updatePlayheadDom,
    syncVisibleWindowIfNeeded,
    cancelSmoothScroll,
    startSmoothScrollTo,
  };
}
