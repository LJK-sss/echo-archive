import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type PointerEvent as ReactPointerEvent,
  type SetStateAction,
} from 'react';
import {
  AlertTriangle,
  AudioWaveform,
  Crosshair,
  Download,
  Magnet,
  Mic2,
  Music2,
  Pause,
  Pin,
  Play,
  RotateCcw,
  Save,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useMusicStore } from '../../store/useMusicStore';
import type { Song } from '../../types/music';
import { formatDisplayTime, formatLrcTime, serializeLrc } from '../../utils/lrc';
import {
  DEFAULT_PX_PER_SEC,
  MAX_PX_PER_SEC,
  MIN_BLOCK_DURATION,
  MIN_PX_PER_SEC,
  RMS_STEP_SEC,
  buildFallbackRms,
  computeBeforeAfterDeltaMap,
  describeAlignIssue,
  detectEnergyValleys,
  extractRmsFromAudioBuffer,
  findActiveBlockIndex,
  findBestSnapTime,
  formatShiftDeltaSec,
  getBlockIssueSeverity,
  resolveCssVarColor,
  roundTwo,
  safeClamp,
  safeFinite,
} from './alignEngine';
import type {
  AuditionTrackMode,
  DragState,
  LoudnessTrackData,
  TimelineBlock,
  VisibleTimeWindow,
} from './types';

const RULER_HEIGHT = 36;
const WAVE_HEIGHT = 92;
const LYRIC_HEIGHT = 76;
const TOTAL_TRACK_HEIGHT = RULER_HEIGHT + WAVE_HEIGHT + LYRIC_HEIGHT * 2;

export interface MultiTrackCanvasProps {
  selectedSong: Song | null;
  blocks: TimelineBlock[];
  beforeBlocks?: TimelineBlock[] | null;
  onBlocksChange: Dispatch<SetStateAction<TimelineBlock[]>>;
  onBlockDragEnd?: (blockId: string) => void;
  onToggleBlockExcluded?: (blockId: string) => void;
  canLockAnchor?: boolean;
  anchorLockBlockId?: string | null;
  lockedBlockIds?: Set<string>;
  lockedLineNumber?: number | null;
  onToggleAnchorLock?: (blockId: string) => void;
  onWriteBack?: () => void;
  activeBlockIndex: number;
  activeTimeSec: number;
  isSelectedPlaying: boolean;
  effectiveDurationSec: number;
  timelineDurationSec: number;
  scrollResetToken: number;
  onDecodedDurationChange: (durationSec: number) => void;
  onAuditionAt: (targetSec: number) => void;
  vocalsAudioUrl?: string | null;
  auditionTrackMode?: AuditionTrackMode;
  onAuditionTrackModeChange?: (mode: AuditionTrackMode) => void;
  isTrackPlaying?: boolean;
  onToggleTrackPlay?: () => void;
  onScrubTrackTo?: (targetSec: number) => void;
  externalSeekVersion?: number;
}

export function MultiTrackCanvas({
  selectedSong,
  blocks,
  beforeBlocks = null,
  onBlocksChange,
  onBlockDragEnd,
  onToggleBlockExcluded,
  canLockAnchor = false,
  anchorLockBlockId = null,
  lockedBlockIds,
  lockedLineNumber = null,
  onToggleAnchorLock,
  onWriteBack,
  activeBlockIndex,
  activeTimeSec,
  isSelectedPlaying,
  effectiveDurationSec,
  timelineDurationSec,
  scrollResetToken,
  onDecodedDurationChange,
  onAuditionAt,
  vocalsAudioUrl = null,
  auditionTrackMode = 'original',
  onAuditionTrackModeChange,
  isTrackPlaying,
  onToggleTrackPlay,
  onScrubTrackTo,
  externalSeekVersion = 0,
}: MultiTrackCanvasProps) {
  const currentSongId = useMusicStore((s) => s.currentSongId);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const theme = useMusicStore((s) => s.theme);
  const stylePreset = useMusicStore((s) => s.stylePreset);
  const seekVersion = useMusicStore((s) => s.seekVersion);
  const playSong = useMusicStore((s) => s.playSong);
  const togglePlay = useMusicStore((s) => s.togglePlay);
  const seek = useMusicStore((s) => s.seek);
  const loadTrackPaused = useMusicStore((s) => s.loadTrackPaused);
  const updateSongLyrics = useMusicStore((s) => s.updateSongLyrics);
  const showToast = useMusicStore((s) => s.showToast);

  const effectiveIsPlaying =
    isTrackPlaying !== undefined ? isTrackPlaying : isSelectedPlaying && isPlaying;
  const effectiveSeekVersion = seekVersion + externalSeekVersion;

  const [pxPerSec, setPxPerSec] = useState<number>(DEFAULT_PX_PER_SEC);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [followPlayhead, setFollowPlayhead] = useState<boolean>(true);
  const [showVocalOverlay, setShowVocalOverlay] = useState<boolean>(true);
  const [isDecodingVocals, setIsDecodingVocals] = useState<boolean>(false);

  // When beforeBlocks is non-null, AI alignment has run:
  // top track ("对轴前") is read-only reference, bottom track ("对轴后") is editable.
  // Before alignment (beforeBlocks === null):
  // top track ("对轴前") is editable original lyrics, bottom track ("对轴后（未对轴）") is empty.
  const hasAligned = beforeBlocks !== null;

  const [loudnessTrack, setLoudnessTrack] = useState<LoudnessTrackData>(() => ({
    rmsFrames: buildFallbackRms('init', 30),
    vocalRmsFrames: null,
    rmsSource: 'fallback',
    decodedDurationSec: 0,
  }));

  const [viewportWidth, setViewportWidth] = useState<number>(760);
  const [visibleWindow, setVisibleWindow] = useState<VisibleTimeWindow>({
    startSec: 0,
    endSec: 20,
  });
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [snapGuideSec, setSnapGuideSec] = useState<number | null>(null);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [isScrubbingPlayhead, setIsScrubbingPlayhead] = useState<boolean>(false);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const rulerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const playheadRef = useRef<HTMLDivElement | null>(null);

  const activeAudioCtxRef = useRef<AudioContext | null>(null);
  const vocalAudioCtxRef = useRef<AudioContext | null>(null);
  const drawRafRef = useRef<number | null>(null);
  const playbackRafRef = useRef<number | null>(null);
  const smoothScrollRafRef = useRef<number | null>(null);
  const smoothCatchUpRef = useRef<boolean>(false);
  const scrollLeftRef = useRef<number>(0);
  const visibleWindowRef = useRef<VisibleTimeWindow>({ startSec: 0, endSec: 20 });
  const viewportWidthRef = useRef<number>(viewportWidth);
  viewportWidthRef.current = viewportWidth;
  const pxPerSecRef = useRef<number>(pxPerSec);
  pxPerSecRef.current = pxPerSec;
  const dragStateRef = useRef<DragState | null>(dragState);
  dragStateRef.current = dragState;
  const followPlayheadRef = useRef<boolean>(followPlayhead);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const lastAutoScrollTargetRef = useRef<number | null>(null);
  const isZoomingRef = useRef<boolean>(false);
  const pendingZoomScrollRef = useRef<{ anchorTimeSec: number; localX: number } | null>(
    null,
  );
  const isPanningRef = useRef<boolean>(false);
  const isScrubbingPlayheadRef = useRef<boolean>(false);
  const panCleanupRef = useRef<(() => void) | null>(null);
  const scrubCleanupRef = useRef<(() => void) | null>(null);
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

  useEffect(() => {
    followPlayheadRef.current = followPlayhead;
  }, [followPlayhead]);

  const maxTimeBound =
    effectiveDurationSec > 0 ? effectiveDurationSec : timelineDurationSec;
  const maxTimeBoundRef = useRef<number>(maxTimeBound);
  maxTimeBoundRef.current = maxTimeBound;
  const selectedSongRef = useRef<Song | null>(selectedSong);
  selectedSongRef.current = selectedSong;
  const currentSongIdRef = useRef<string | null>(currentSongId);
  currentSongIdRef.current = currentSongId;
  const effectiveIsPlayingRef = useRef<boolean>(effectiveIsPlaying);
  effectiveIsPlayingRef.current = effectiveIsPlaying;

  const effectiveTimelineDurationSec = useMemo(() => {
    if (!hasAligned || !beforeBlocks || beforeBlocks.length === 0) {
      return timelineDurationSec;
    }
    const maxBeforeEnd = beforeBlocks.reduce(
      (maxEnd, block) => Math.max(maxEnd, safeFinite(block.endSec, 0)),
      0,
    );
    return Math.max(timelineDurationSec, maxBeforeEnd);
  }, [hasAligned, beforeBlocks, timelineDurationSec]);

  const totalWidth = useMemo(
    () =>
      Math.max(
        viewportWidth,
        Math.ceil(effectiveTimelineDurationSec * pxPerSec) + 120,
      ),
    [viewportWidth, effectiveTimelineDurationSec, pxPerSec],
  );

  const energyValleysSec = useMemo(
    () =>
      detectEnergyValleys(
        loudnessTrack.vocalRmsFrames ?? loudnessTrack.rmsFrames,
      ),
    [loudnessTrack.vocalRmsFrames, loudnessTrack.rmsFrames],
  );

  const updatePlayheadDom = useCallback(
    (timeSec: number, pps = pxPerSecRef.current) => {
      const node = playheadRef.current;
      if (!node) return;
      const x = Math.max(0, safeFinite(timeSec, 0) * pps);
      node.style.transform = `translate3d(${x}px, 0, 0)`;
    },
    [],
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
    [],
  );

  // Reset scroll & drag state when parent switches songs
  useEffect(() => {
    if (scrollResetToken === 0) return;
    setDragState(null);
    setSnapGuideSec(null);
    if (scrollContainerRef.current) {
      isProgrammaticScrollRef.current = true;
      lastAutoScrollTargetRef.current = 0;
      scrollContainerRef.current.scrollLeft = 0;
      scrollLeftRef.current = 0;
      syncVisibleWindowIfNeeded(0, true);
    }
  }, [scrollResetToken, syncVisibleWindowIfNeeded]);

  // Decode audio via AudioContext and extract 25ms RMS frames
  useEffect(() => {
    const audioUrl = selectedSong?.audioUrl ?? '';
    const seed = selectedSong?.id || selectedSong?.title || 'empty';
    const fallbackDuration = safeFinite(selectedSong?.durationSec ?? 0, 30);
    const fallbackFrames = buildFallbackRms(seed, fallbackDuration);

    onDecodedDurationChange(0);

    if (!audioUrl || selectedSong?.isDemoBrokenAudio) {
      setLoudnessTrack((prev) => ({
        ...prev,
        rmsFrames: fallbackFrames,
        rmsSource: 'fallback',
        decodedDurationSec: 0,
      }));
      return undefined;
    }

    let cancelled = false;
    const controller = new AbortController();

    const closeActiveContext = async () => {
      const ctx = activeAudioCtxRef.current;
      activeAudioCtxRef.current = null;
      if (ctx && ctx.state !== 'closed') {
        try {
          await ctx.close();
        } catch {
          // Ignore close errors during teardown
        }
      }
    };

    const decodeAudio = async () => {
      await closeActiveContext();
      try {
        const response = await fetch(audioUrl, { signal: controller.signal });
        if (!response.ok) throw new Error('Audio fetch failed');
        const buffer = await response.arrayBuffer();
        if (cancelled) return;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) throw new Error('AudioContext unsupported');

        const ctx = new AudioCtx();
        activeAudioCtxRef.current = ctx;

        const audioBuffer = await ctx.decodeAudioData(buffer);
        if (cancelled) return;

        const { rmsFrames, durationSec } = extractRmsFromAudioBuffer(audioBuffer);
        if (!cancelled) {
          setLoudnessTrack((prev) => ({
            ...prev,
            rmsFrames,
            rmsSource: 'pcm',
            decodedDurationSec: durationSec,
          }));
          onDecodedDurationChange(durationSec);
        }
      } catch {
        if (!cancelled) {
          setLoudnessTrack((prev) => ({
            ...prev,
            rmsFrames: fallbackFrames,
            rmsSource: 'fallback',
            decodedDurationSec: 0,
          }));
        }
      } finally {
        await closeActiveContext();
      }
    };

    void decodeAudio();

    return () => {
      cancelled = true;
      controller.abort();
      void closeActiveContext();
    };
  }, [
    selectedSong?.audioUrl,
    selectedSong?.id,
    selectedSong?.title,
    selectedSong?.durationSec,
    selectedSong?.isDemoBrokenAudio,
    onDecodedDurationChange,
  ]);

  // Decode separated vocals WAV via AudioContext to populate vocalRmsFrames
  useEffect(() => {
    if (!vocalsAudioUrl) {
      setIsDecodingVocals(false);
      setLoudnessTrack((prev) =>
        prev.vocalRmsFrames ? { ...prev, vocalRmsFrames: null } : prev,
      );
      return undefined;
    }

    let cancelled = false;
    const controller = new AbortController();

    const closeVocalContext = async () => {
      const ctx = vocalAudioCtxRef.current;
      vocalAudioCtxRef.current = null;
      if (ctx && ctx.state !== 'closed') {
        try {
          await ctx.close();
        } catch {
          // Ignore close errors during teardown
        }
      }
    };

    const decodeVocals = async () => {
      await closeVocalContext();
      setIsDecodingVocals(true);
      try {
        const response = await fetch(vocalsAudioUrl, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Vocals fetch failed');
        const buffer = await response.arrayBuffer();
        if (cancelled) return;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) throw new Error('AudioContext unsupported');

        const ctx = new AudioCtx();
        vocalAudioCtxRef.current = ctx;

        const audioBuffer = await ctx.decodeAudioData(buffer);
        if (cancelled) return;

        const { rmsFrames } = extractRmsFromAudioBuffer(audioBuffer);
        if (!cancelled) {
          setLoudnessTrack((prev) => ({
            ...prev,
            vocalRmsFrames: rmsFrames,
          }));
          setShowVocalOverlay(true);
        }
      } catch {
        if (!cancelled) {
          setLoudnessTrack((prev) => ({
            ...prev,
            vocalRmsFrames: null,
          }));
        }
      } finally {
        if (!cancelled) {
          setIsDecodingVocals(false);
        }
        await closeVocalContext();
      }
    };

    void decodeVocals();

    return () => {
      cancelled = true;
      controller.abort();
      void closeVocalContext();
    };
  }, [vocalsAudioUrl]);

  // Measure horizontal scroll viewport width cleanly with ResizeObserver
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return undefined;

    const updateWidth = () => {
      if (el.clientWidth > 0) {
        setViewportWidth(el.clientWidth);
        viewportWidthRef.current = el.clientWidth;
        syncVisibleWindowIfNeeded(el.scrollLeft, true);
      }
    };
    updateWidth();

    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [syncVisibleWindowIfNeeded]);

  // Draw Track 1 (Ruler) and Track 2 (25ms RMS Envelope Canvas) strictly for visible viewport
  const drawVisibleCanvases = useCallback(() => {
    const el = scrollContainerRef.current;
    const width = Math.max(1, el?.clientWidth ?? viewportWidth);
    const currentScrollLeft = el ? el.scrollLeft : scrollLeftRef.current;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

    const accent = resolveCssVarColor(panelRef.current, '--accent', '#f43f5e');
    const isDark = theme === 'dark';

    // Track 1: Time Ruler Canvas
    const rulerCanvas = rulerCanvasRef.current;
    if (rulerCanvas) {
      const targetW = Math.floor(width * dpr);
      const targetH = Math.floor(RULER_HEIGHT * dpr);
      if (rulerCanvas.width !== targetW || rulerCanvas.height !== targetH) {
        rulerCanvas.width = targetW;
        rulerCanvas.height = targetH;
      }
      const ctx = rulerCanvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, RULER_HEIGHT);

        const startSec = Math.max(0, currentScrollLeft / pxPerSec);
        const endSec = (currentScrollLeft + width) / pxPerSec;

        const majorStep = pxPerSec >= 130 ? 1 : pxPerSec >= 75 ? 2 : 5;
        const subStep = majorStep === 1 ? 0.1 : majorStep === 2 ? 0.5 : 1;
        const firstSub = Math.floor(startSec / subStep) * subStep;

        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textBaseline = 'top';

        for (let t = firstSub; t <= endSec + subStep; t = Number((t + subStep).toFixed(2))) {
          if (t < 0) continue;
          const x = t * pxPerSec - currentScrollLeft;
          if (x < -30 || x > width + 30) continue;

          const isMajor =
            Math.abs(t % majorStep) < 0.001 ||
            Math.abs((t % majorStep) - majorStep) < 0.001;
          const isHalf = !isMajor && Math.abs((t * 2) % 1) < 0.01;

          ctx.strokeStyle = isMajor
            ? isDark
              ? 'rgba(241, 245, 249, 0.45)'
              : 'rgba(15, 23, 42, 0.4)'
            : isHalf
              ? isDark
                ? 'rgba(241, 245, 249, 0.24)'
                : 'rgba(15, 23, 42, 0.22)'
              : isDark
                ? 'rgba(241, 245, 249, 0.12)'
                : 'rgba(15, 23, 42, 0.12)';

          const tickTop = isMajor ? 16 : isHalf ? 23 : 28;
          const crispX = dpr > 1 ? Math.round(x * dpr) / dpr : Math.round(x) + 0.5;
          ctx.beginPath();
          ctx.moveTo(crispX, tickTop);
          ctx.lineTo(crispX, RULER_HEIGHT);
          ctx.lineWidth = 1;
          ctx.stroke();

          if (isMajor) {
            ctx.fillStyle = isDark
              ? 'rgba(226, 232, 240, 0.78)'
              : 'rgba(30, 41, 59, 0.78)';
            ctx.fillText(formatDisplayTime(t), x + 3, 4);
          }
        }
        ctx.restore();
      }
    }

    // Track 2: Audio Loudness Mirrored Waveform + Top Envelope Curve
    const waveCanvas = waveCanvasRef.current;
    if (waveCanvas) {
      const targetW = Math.floor(width * dpr);
      const targetH = Math.floor(WAVE_HEIGHT * dpr);
      if (waveCanvas.width !== targetW || waveCanvas.height !== targetH) {
        waveCanvas.width = targetW;
        waveCanvas.height = targetH;
      }
      const ctx = waveCanvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, WAVE_HEIGHT);

        const centerY = WAVE_HEIGHT * 0.52;
        const maxAmp = WAVE_HEIGHT * 0.44;
        const playheadLocalX = smoothTimeRef.current * pxPerSec - currentScrollLeft;

        // Subtle centerline
        ctx.strokeStyle = isDark
          ? 'rgba(255, 255, 255, 0.08)'
          : 'rgba(15, 23, 42, 0.08)';
        ctx.beginPath();
        ctx.moveTo(0, Math.round(centerY) + 0.5);
        ctx.lineTo(width, Math.round(centerY) + 0.5);
        ctx.lineWidth = 1;
        ctx.stroke();

        const frames = loudnessTrack.rmsFrames;
        const vocalFrames = showVocalOverlay
          ? loudnessTrack.vocalRmsFrames ?? null
          : null;
        const hasVocalOverlay = Boolean(vocalFrames && vocalFrames.length > 0);
        const totalFrames = frames.length;
        const stepPx = 2;
        const playedPts: Array<{ x: number; y: number }> = [];
        const unplayedPts: Array<{ x: number; y: number }> = [];

        const sampleFromFrames = (
          source: Float32Array,
          worldX: number,
        ): number => {
          const len = source.length;
          if (len === 0) return 0;
          const t0 = Math.max(0, worldX / pxPerSec);
          const t1 = Math.max(t0, (worldX + stepPx) / pxPerSec);
          const idx0 = Math.floor(t0 / RMS_STEP_SEC);
          const idx1 = Math.floor(t1 / RMS_STEP_SEC);
          if (idx0 >= len) return 0;
          let peak = 0;
          const endIdx = Math.min(len - 1, Math.max(idx0, idx1));
          for (let i = Math.max(0, idx0); i <= endIdx; i += 1) {
            if (source[i] > peak) peak = source[i];
          }
          return peak;
        };

        const sampleWorldAmp = (worldX: number): number => {
          if (totalFrames === 0) return 0.04;
          return sampleFromFrames(frames, worldX);
        };

        // Draw mirrored bars in 2px world-anchored columns to prevent subpixel shimmer during scroll
        const firstWorldX = Math.floor(currentScrollLeft / stepPx) * stepPx;
        const maxWorldX = currentScrollLeft + width;
        for (let worldX = firstWorldX; worldX < maxWorldX; worldX += stepPx) {
          const x = worldX - currentScrollLeft;
          const ampRatio = sampleWorldAmp(worldX);
          if (ampRatio <= 0) continue;
          const h = Math.max(2, ampRatio * maxAmp);
          const isPlayed = x <= playheadLocalX;
          const topY = centerY - h;

          if (isPlayed) {
            ctx.fillStyle = accent;
            ctx.globalAlpha = hasVocalOverlay ? 0.36 : 0.78;
            playedPts.push({ x, y: topY });
          } else {
            ctx.fillStyle = isDark
              ? hasVocalOverlay
                ? 'rgba(241, 245, 249, 0.14)'
                : 'rgba(241, 245, 249, 0.24)'
              : hasVocalOverlay
                ? 'rgba(100, 116, 139, 0.16)'
                : 'rgba(100, 116, 139, 0.28)';
            ctx.globalAlpha = 1;
            if (playedPts.length > 0 && unplayedPts.length === 0) {
              unplayedPts.push(playedPts[playedPts.length - 1]);
            }
            unplayedPts.push({ x, y: topY });
          }

          ctx.fillRect(x, topY, 1.5, h * 2);
        }

        // Top envelope curve for unplayed segment
        if (unplayedPts.length > 1) {
          ctx.globalAlpha = hasVocalOverlay ? 0.55 : 1;
          ctx.strokeStyle = isDark
            ? 'rgba(241, 245, 249, 0.42)'
            : 'rgba(71, 85, 105, 0.45)';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(unplayedPts[0].x, unplayedPts[0].y);
          for (let i = 1; i < unplayedPts.length; i += 1) {
            ctx.lineTo(unplayedPts[i].x, unplayedPts[i].y);
          }
          ctx.stroke();
        }

        // Top envelope curve for played segment
        if (playedPts.length > 1) {
          ctx.globalAlpha = hasVocalOverlay ? 0.55 : 0.95;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(playedPts[0].x, playedPts[0].y);
          for (let i = 1; i < playedPts.length; i += 1) {
            ctx.lineTo(playedPts[i].x, playedPts[i].y);
          }
          ctx.stroke();
        }

        // Overlay pure vocal RMS envelope in high-contrast emerald/cyan when available
        if (vocalFrames && vocalFrames.length > 0) {
          const vocalPlayedPts: Array<{ x: number; y: number }> = [];
          const vocalUnplayedPts: Array<{ x: number; y: number }> = [];

          for (let worldX = firstWorldX; worldX < maxWorldX; worldX += stepPx) {
            const x = worldX - currentScrollLeft;
            const vAmp = sampleFromFrames(vocalFrames, worldX);
            if (vAmp <= 0.045) continue;
            const vh = Math.max(1.5, vAmp * maxAmp);
            const isPlayed = x <= playheadLocalX;
            const topY = centerY - vh;

            if (isPlayed) {
              ctx.fillStyle = isDark
                ? 'rgba(45, 212, 191, 0.72)'
                : 'rgba(13, 148, 136, 0.72)';
              ctx.globalAlpha = 1;
              vocalPlayedPts.push({ x, y: topY });
            } else {
              ctx.fillStyle = isDark
                ? 'rgba(52, 211, 153, 0.45)'
                : 'rgba(16, 185, 129, 0.45)';
              ctx.globalAlpha = 1;
              if (vocalPlayedPts.length > 0 && vocalUnplayedPts.length === 0) {
                vocalUnplayedPts.push(vocalPlayedPts[vocalPlayedPts.length - 1]);
              }
              vocalUnplayedPts.push({ x, y: topY });
            }

            ctx.fillRect(x, topY, 1.5, vh * 2);
          }

          if (vocalUnplayedPts.length > 1) {
            ctx.globalAlpha = 0.92;
            ctx.strokeStyle = isDark ? '#34d399' : '#059669';
            ctx.lineWidth = 1.35;
            ctx.beginPath();
            ctx.moveTo(vocalUnplayedPts[0].x, vocalUnplayedPts[0].y);
            for (let i = 1; i < vocalUnplayedPts.length; i += 1) {
              ctx.lineTo(vocalUnplayedPts[i].x, vocalUnplayedPts[i].y);
            }
            ctx.stroke();
          }

          if (vocalPlayedPts.length > 1) {
            ctx.globalAlpha = 1;
            ctx.strokeStyle = isDark ? '#2dd4bf' : '#0d9488';
            ctx.lineWidth = 1.75;
            ctx.beginPath();
            ctx.moveTo(vocalPlayedPts[0].x, vocalPlayedPts[0].y);
            for (let i = 1; i < vocalPlayedPts.length; i += 1) {
              ctx.lineTo(vocalPlayedPts[i].x, vocalPlayedPts[i].y);
            }
            ctx.stroke();
          }
        }

        ctx.restore();
      }
    }
  }, [
    viewportWidth,
    pxPerSec,
    loudnessTrack.rmsFrames,
    loudnessTrack.vocalRmsFrames,
    showVocalOverlay,
    theme,
    stylePreset,
  ]);

  const scheduleCanvasDraw = useCallback(() => {
    if (drawRafRef.current !== null) return;
    drawRafRef.current = requestAnimationFrame(() => {
      drawRafRef.current = null;
      drawVisibleCanvases();
    });
  }, [drawVisibleCanvases]);

  // Sync high-precision interpolation clock with store time & play/seek state
  useEffect(() => {
    if (isScrubbingPlayheadRef.current) {
      updatePlayheadDom(smoothTimeRef.current, pxPerSec);
      return;
    }

    const now = performance.now();
    const prev = prevClockSyncRef.current;
    const currentSongKey = selectedSong?.id ?? null;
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
    selectedSong?.id,
    pxPerSec,
    updatePlayheadDom,
  ]);

  useEffect(() => {
    if (!effectiveIsPlaying) {
      scheduleCanvasDraw();
    }
  }, [scheduleCanvasDraw, activeTimeSec, totalWidth, effectiveIsPlaying]);

  useEffect(() => {
    scheduleCanvasDraw();
  }, [scheduleCanvasDraw, totalWidth]);

  // Cancel all pending RAFs and global window pointer listeners on unmount
  useEffect(() => {
    return () => {
      if (drawRafRef.current !== null) {
        cancelAnimationFrame(drawRafRef.current);
        drawRafRef.current = null;
      }
      if (playbackRafRef.current !== null) {
        cancelAnimationFrame(playbackRafRef.current);
        playbackRafRef.current = null;
      }
      if (smoothScrollRafRef.current !== null) {
        cancelAnimationFrame(smoothScrollRafRef.current);
        smoothScrollRafRef.current = null;
      }
      panCleanupRef.current?.();
      scrubCleanupRef.current?.();
    };
  }, []);

  // Apply scroll anchor compensation after zoom changes
  useEffect(() => {
    const pending = pendingZoomScrollRef.current;
    const el = scrollContainerRef.current;
    if (!pending || !el) {
      syncVisibleWindowIfNeeded(scrollLeftRef.current, true);
      return;
    }
    pendingZoomScrollRef.current = null;
    isZoomingRef.current = true;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const nextScroll = safeClamp(
      pending.anchorTimeSec * pxPerSec - pending.localX,
      0,
      maxScroll,
    );
    isProgrammaticScrollRef.current = true;
    lastAutoScrollTargetRef.current = nextScroll;
    el.scrollLeft = nextScroll;
    scrollLeftRef.current = nextScroll;
    syncVisibleWindowIfNeeded(nextScroll, true);
    updatePlayheadDom(smoothTimeRef.current, pxPerSec);
    scheduleCanvasDraw();
    const zoomTimer = window.setTimeout(() => {
      isZoomingRef.current = false;
    }, 60);
    return () => {
      window.clearTimeout(zoomTimer);
    };
  }, [pxPerSec, scheduleCanvasDraw, syncVisibleWindowIfNeeded, updatePlayheadDom]);

  // Attach non-passive Ctrl+Wheel zoom listener to timeline viewport
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return undefined;

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const localX = safeClamp(event.clientX - rect.left, 0, el.clientWidth);

      setPxPerSec((prev) => {
        const factor = event.deltaY < 0 ? 1.12 : 0.89;
        const next = safeClamp(
          Math.round(prev * factor),
          MIN_PX_PER_SEC,
          MAX_PX_PER_SEC,
        );
        if (next === prev) return prev;
        const anchorTimeSec = (el.scrollLeft + localX) / prev;
        pendingZoomScrollRef.current = { anchorTimeSec, localX };
        return next;
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, []);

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
        drawVisibleCanvases();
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
        drawVisibleCanvases();

        if (progress < 1) {
          smoothScrollRafRef.current = requestAnimationFrame(step);
        } else {
          smoothScrollRafRef.current = null;
        }
      };

      smoothScrollRafRef.current = requestAnimationFrame(step);
    },
    [cancelSmoothScroll, drawVisibleCanvases, syncVisibleWindowIfNeeded],
  );

  // Keyboard shortcut: Ctrl+Q (scroll left) / Ctrl+E (scroll right) on timeline
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key !== 'q' && key !== 'e') return;

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const el = scrollContainerRef.current;
      if (!el || el.clientWidth <= 0) return;

      event.preventDefault();
      if (followPlayheadRef.current) {
        followPlayheadRef.current = false;
        setFollowPlayhead(false);
      }
      smoothCatchUpRef.current = false;

      const direction = key === 'q' ? -1 : 1;
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      if (event.repeat) {
        cancelSmoothScroll();
        const stepPx = Math.max(120, Math.round(el.clientWidth * 0.28));
        const nextScroll = safeClamp(
          el.scrollLeft + direction * stepPx,
          0,
          maxScroll,
        );
        isProgrammaticScrollRef.current = true;
        lastAutoScrollTargetRef.current = nextScroll;
        el.scrollLeft = nextScroll;
        scrollLeftRef.current = nextScroll;
        syncVisibleWindowIfNeeded(nextScroll);
        drawVisibleCanvases();
      } else {
        const stepPx = Math.max(180, Math.round(el.clientWidth * 0.45));
        startSmoothScrollTo(
          safeClamp(el.scrollLeft + direction * stepPx, 0, maxScroll),
        );
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    cancelSmoothScroll,
    drawVisibleCanvases,
    startSmoothScrollTo,
    syncVisibleWindowIfNeeded,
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

      drawVisibleCanvases();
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
    effectiveIsPlaying,
    drawVisibleCanvases,
    syncVisibleWindowIfNeeded,
    updatePlayheadDom,
  ]);

  const handleTimelineScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    scrollLeftRef.current = el.scrollLeft;

    if (isPanningRef.current) return;

    if (isProgrammaticScrollRef.current || isZoomingRef.current) {
      isProgrammaticScrollRef.current = false;
      return;
    }

    syncVisibleWindowIfNeeded(el.scrollLeft);
    scheduleCanvasDraw();

    if (
      lastAutoScrollTargetRef.current !== null &&
      Math.abs(el.scrollLeft - lastAutoScrollTargetRef.current) <= 2.5
    ) {
      return;
    }

    cancelSmoothScroll();
    smoothCatchUpRef.current = false;
    if (followPlayheadRef.current) {
      followPlayheadRef.current = false;
      setFollowPlayhead(false);
    }
  }, [cancelSmoothScroll, scheduleCanvasDraw, syncVisibleWindowIfNeeded]);

  // Global window pointermove/pointerup/pointercancel + edge auto-scroll for block dragging
  useEffect(() => {
    if (!dragState) return undefined;

    let lastClientX = dragState.startClientX;
    let autoScrollRafId: number | null = null;
    let lastTickTime = performance.now();
    let didMutateBlock = false;

    const applyBlockDrag = (clientX: number) => {
      const el = scrollContainerRef.current;
      const currentScrollLeft = el ? el.scrollLeft : dragState.startScrollLeft;
      const deltaPx =
        clientX - dragState.startClientX + (currentScrollLeft - dragState.startScrollLeft);
      const deltaSec = deltaPx / pxPerSec;

      onBlocksChange((prevBlocks) => {
        const idx = prevBlocks.findIndex((b) => b.id === dragState.blockId);
        if (idx === -1) return prevBlocks;

        const block = prevBlocks[idx];
        let nextBegin = block.beginSec;
        let nextEnd = block.endSec;
        let activeSnap: number | null = null;

        if (dragState.mode === 'resize-left') {
          const maxBegin = dragState.origEnd - MIN_BLOCK_DURATION;
          let candidate = dragState.origBegin + deltaSec;
          if (snapEnabled) {
            const snapCands = [dragState.minBegin, ...energyValleysSec];
            const snapped = findBestSnapTime(
              candidate,
              snapCands,
              dragState.minBegin,
              maxBegin,
            );
            if (snapped !== null) {
              candidate = snapped;
              activeSnap = snapped;
            }
          }
          nextBegin = roundTwo(safeClamp(candidate, dragState.minBegin, maxBegin));
          nextEnd = dragState.origEnd;
        } else if (dragState.mode === 'resize-right') {
          const minEnd = dragState.origBegin + MIN_BLOCK_DURATION;
          let candidate = dragState.origEnd + deltaSec;
          if (snapEnabled) {
            const snapCands = [dragState.maxEnd, ...energyValleysSec];
            const snapped = findBestSnapTime(
              candidate,
              snapCands,
              minEnd,
              dragState.maxEnd,
            );
            if (snapped !== null) {
              candidate = snapped;
              activeSnap = snapped;
            }
          }
          nextBegin = dragState.origBegin;
          nextEnd = roundTwo(safeClamp(candidate, minEnd, dragState.maxEnd));
        } else {
          const span = Math.max(
            MIN_BLOCK_DURATION,
            dragState.origEnd - dragState.origBegin,
          );
          const maxMovableBegin = Math.max(
            dragState.minBegin,
            dragState.maxEnd - span,
          );
          let candidateBegin = dragState.origBegin + deltaSec;

          if (snapEnabled) {
            const leftSnap = findBestSnapTime(
              candidateBegin,
              [dragState.minBegin, ...energyValleysSec],
              dragState.minBegin,
              maxMovableBegin,
            );
            const rightSnap = findBestSnapTime(
              candidateBegin + span,
              [dragState.maxEnd, ...energyValleysSec],
              dragState.minBegin + span,
              dragState.maxEnd,
            );

            const leftDist =
              leftSnap !== null ? Math.abs(leftSnap - candidateBegin) : Infinity;
            const rightDist =
              rightSnap !== null
                ? Math.abs(rightSnap - (candidateBegin + span))
                : Infinity;

            if (leftSnap !== null && leftDist <= rightDist) {
              candidateBegin = leftSnap;
              activeSnap = leftSnap;
            } else if (rightSnap !== null) {
              candidateBegin = rightSnap - span;
              activeSnap = rightSnap;
            }
          }

          nextBegin = roundTwo(
            safeClamp(candidateBegin, dragState.minBegin, maxMovableBegin),
          );
          nextEnd = roundTwo(nextBegin + span);
        }

        setSnapGuideSec(activeSnap);
        if (nextBegin === block.beginSec && nextEnd === block.endSec) {
          return prevBlocks;
        }
        didMutateBlock = true;
        const next = [...prevBlocks];
        next[idx] = { ...block, beginSec: nextBegin, endSec: nextEnd };
        return next;
      });
    };

    const EDGE_ZONE_PX = 84;
    const tickAutoScroll = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTickTime) / 1000));
      lastTickTime = now;

      const el = scrollContainerRef.current;
      if (el && el.clientWidth > 0) {
        const rect = el.getBoundingClientRect();
        let velocityPxPerSec = 0;

        if (lastClientX < rect.left + EDGE_ZONE_PX) {
          const ratio = safeClamp(
            (rect.left + EDGE_ZONE_PX - lastClientX) / EDGE_ZONE_PX,
            0,
            1.8,
          );
          velocityPxPerSec = -Math.min(1150, 180 + ratio * ratio * 440);
        } else if (lastClientX > rect.right - EDGE_ZONE_PX) {
          const ratio = safeClamp(
            (lastClientX - (rect.right - EDGE_ZONE_PX)) / EDGE_ZONE_PX,
            0,
            1.8,
          );
          velocityPxPerSec = Math.min(1150, 180 + ratio * ratio * 440);
        }

        if (velocityPxPerSec !== 0) {
          const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
          const nextScroll = safeClamp(
            el.scrollLeft + velocityPxPerSec * dt,
            0,
            maxScroll,
          );
          if (Math.abs(nextScroll - el.scrollLeft) > 0.25) {
            if (followPlayheadRef.current) {
              followPlayheadRef.current = false;
              setFollowPlayhead(false);
            }
            cancelSmoothScroll();
            smoothCatchUpRef.current = false;
            isProgrammaticScrollRef.current = true;
            lastAutoScrollTargetRef.current = nextScroll;
            el.scrollLeft = nextScroll;
            scrollLeftRef.current = nextScroll;
            syncVisibleWindowIfNeeded(nextScroll);
            drawVisibleCanvases();
            applyBlockDrag(lastClientX);
          }
        }
      }

      autoScrollRafId = requestAnimationFrame(tickAutoScroll);
    };

    autoScrollRafId = requestAnimationFrame(tickAutoScroll);

    const handlePointerMove = (event: PointerEvent) => {
      lastClientX = event.clientX;
      applyBlockDrag(event.clientX);
    };

    const handlePointerUp = () => {
      const finishedBlockId = dragState.blockId;
      const shouldNotifyEdit = didMutateBlock;
      setDragState(null);
      setSnapGuideSec(null);
      if (shouldNotifyEdit) {
        onBlockDragEnd?.(finishedBlockId);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      if (autoScrollRafId !== null) {
        cancelAnimationFrame(autoScrollRafId);
      }
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [
    cancelSmoothScroll,
    dragState,
    drawVisibleCanvases,
    energyValleysSec,
    onBlockDragEnd,
    onBlocksChange,
    pxPerSec,
    snapEnabled,
    syncVisibleWindowIfNeeded,
  ]);

  const handleLocalAuditionAt = useCallback(
    (targetSec: number) => {
      const clamped = roundTwo(safeClamp(targetSec, 0, maxTimeBoundRef.current));
      onAuditionAt(clamped);
      playClockRef.current = { baseTime: clamped, perfNow: performance.now() };
      smoothTimeRef.current = clamped;
      updatePlayheadDom(clamped, pxPerSecRef.current);
      scheduleCanvasDraw();
    },
    [onAuditionAt, scheduleCanvasDraw, updatePlayheadDom],
  );

  const handleToggleFollowPlayhead = useCallback(() => {
    if (followPlayheadRef.current) {
      cancelSmoothScroll();
      smoothCatchUpRef.current = false;
      followPlayheadRef.current = false;
      setFollowPlayhead(false);
      return;
    }

    followPlayheadRef.current = true;
    setFollowPlayhead(true);

    const el = scrollContainerRef.current;
    if (!el || el.clientWidth <= 0) return;

    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const targetScroll = safeClamp(
      smoothTimeRef.current * pxPerSecRef.current - el.clientWidth * 0.45,
      0,
      maxScroll,
    );

    if (effectiveIsPlayingRef.current) {
      smoothCatchUpRef.current = true;
    } else {
      startSmoothScrollTo(targetScroll);
    }
  }, [cancelSmoothScroll, startSmoothScrollTo]);

  const handleCanvasPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      if (event.button !== 0) return;
      const el = scrollContainerRef.current;
      if (!el) return;

      event.preventDefault();
      panCleanupRef.current?.();
      cancelSmoothScroll();
      smoothCatchUpRef.current = false;

      const canvasEl = event.currentTarget;
      const startClientX = event.clientX;
      const startScrollLeft = el.scrollLeft;
      let hasMoved = false;

      const cleanup = () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointercancel', handlePointerUp);
        if (panCleanupRef.current === cleanup) {
          panCleanupRef.current = null;
        }
        isPanningRef.current = false;
        setIsPanning(false);
      };

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const deltaX = moveEvent.clientX - startClientX;
        if (!hasMoved && Math.abs(deltaX) >= 4) {
          hasMoved = true;
          isPanningRef.current = true;
          setIsPanning(true);
          if (followPlayheadRef.current) {
            followPlayheadRef.current = false;
            setFollowPlayhead(false);
          }
        }
        if (hasMoved) {
          const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
          const nextScroll = safeClamp(startScrollLeft - deltaX, 0, maxScroll);
          isProgrammaticScrollRef.current = true;
          lastAutoScrollTargetRef.current = nextScroll;
          el.scrollLeft = nextScroll;
          scrollLeftRef.current = nextScroll;
          syncVisibleWindowIfNeeded(nextScroll);
          drawVisibleCanvases();
        }
      };

      const handlePointerUp = (endEvent: PointerEvent) => {
        const shouldSeek = !hasMoved && endEvent.type === 'pointerup';
        cleanup();
        if (shouldSeek) {
          const rect = canvasEl.getBoundingClientRect();
          if (rect.width > 0) {
            const localX = safeClamp(endEvent.clientX - rect.left, 0, rect.width);
            const targetSec = (el.scrollLeft + localX) / pxPerSecRef.current;
            handleLocalAuditionAt(targetSec);
          }
        }
      };

      panCleanupRef.current = cleanup;
      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointercancel', handlePointerUp);
    },
    [
      cancelSmoothScroll,
      drawVisibleCanvases,
      handleLocalAuditionAt,
      syncVisibleWindowIfNeeded,
    ],
  );

  const handlePlayheadPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();

      scrubCleanupRef.current?.();
      cancelSmoothScroll();
      smoothCatchUpRef.current = false;

      if (
        !onScrubTrackTo &&
        selectedSongRef.current &&
        currentSongIdRef.current !== selectedSongRef.current.id
      ) {
        loadTrackPaused(selectedSongRef.current);
      }

      isScrubbingPlayheadRef.current = true;
      setIsScrubbingPlayhead(true);
      let lastSeekedSec = roundTwo(smoothTimeRef.current);

      const applyScrubFromClientX = (clientX: number, forceSeek = false) => {
        const el = scrollContainerRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0) return;
        const pps = pxPerSecRef.current;
        const rawSec = (el.scrollLeft + (clientX - rect.left)) / pps;
        const clamped = roundTwo(safeClamp(rawSec, 0, maxTimeBoundRef.current));

        smoothTimeRef.current = clamped;
        playClockRef.current = { baseTime: clamped, perfNow: performance.now() };
        updatePlayheadDom(clamped, pps);
        drawVisibleCanvases();

        if (forceSeek || clamped !== lastSeekedSec) {
          lastSeekedSec = clamped;
          if (onScrubTrackTo) {
            onScrubTrackTo(clamped);
          } else {
            seek(clamped);
          }
        }
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointercancel', handlePointerUp);
        if (scrubCleanupRef.current === cleanup) {
          scrubCleanupRef.current = null;
        }
        isScrubbingPlayheadRef.current = false;
        setIsScrubbingPlayhead(false);
      };

      const handlePointerMove = (moveEvent: PointerEvent) => {
        applyScrubFromClientX(moveEvent.clientX, false);
      };

      const handlePointerUp = (endEvent: PointerEvent) => {
        if (endEvent.type === 'pointerup') {
          applyScrubFromClientX(endEvent.clientX, true);
        }
        cleanup();
        playClockRef.current = {
          baseTime: smoothTimeRef.current,
          perfNow: performance.now(),
        };
      };

      scrubCleanupRef.current = cleanup;
      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointercancel', handlePointerUp);
    },
    [
      cancelSmoothScroll,
      drawVisibleCanvases,
      loadTrackPaused,
      onScrubTrackTo,
      seek,
      updatePlayheadDom,
    ],
  );

  const handleZoomStep = useCallback((deltaPx: number) => {
    const el = scrollContainerRef.current;
    setPxPerSec((prev) => {
      const next = safeClamp(prev + deltaPx, MIN_PX_PER_SEC, MAX_PX_PER_SEC);
      if (next === prev) return prev;
      if (el) {
        const centerX = el.clientWidth * 0.45;
        const anchorTimeSec = (el.scrollLeft + centerX) / prev;
        pendingZoomScrollRef.current = { anchorTimeSec, localX: centerX };
      }
      return next;
    });
  }, []);

  const startBlockDrag = useCallback(
    (
      event: ReactPointerEvent<HTMLElement>,
      blockId: string,
      mode: DragState['mode'],
    ) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();

      const idx = blocks.findIndex((b) => b.id === blockId);
      if (idx === -1) return;

      const block = blocks[idx];
      const minBegin = idx > 0 ? blocks[idx - 1].endSec : 0;
      const maxEnd =
        idx < blocks.length - 1
          ? blocks[idx + 1].beginSec
          : Math.max(timelineDurationSec, block.endSec + 12);

      setDragState({
        blockId,
        mode,
        startClientX: event.clientX,
        startScrollLeft: scrollContainerRef.current?.scrollLeft ?? 0,
        origBegin: block.beginSec,
        origEnd: block.endSec,
        minBegin,
        maxEnd,
      });
    },
    [blocks, timelineDurationSec],
  );

  const visibleBlocks = useMemo(() => {
    return blocks.filter(
      (block) =>
        block.id === dragState?.blockId ||
        (block.endSec >= visibleWindow.startSec &&
          block.beginSec <= visibleWindow.endSec),
    );
  }, [blocks, visibleWindow.startSec, visibleWindow.endSec, dragState?.blockId]);

  const visibleBeforeBlocks = useMemo(() => {
    if (!hasAligned || !beforeBlocks) return [];
    return beforeBlocks.filter(
      (block) =>
        block.endSec >= visibleWindow.startSec &&
        block.beginSec <= visibleWindow.endSec,
    );
  }, [hasAligned, beforeBlocks, visibleWindow.startSec, visibleWindow.endSec]);

  const activeBeforeBlockIndex = useMemo(() => {
    if (!hasAligned || !beforeBlocks || beforeBlocks.length === 0) return -1;
    return findActiveBlockIndex(beforeBlocks, activeTimeSec);
  }, [hasAligned, beforeBlocks, activeTimeSec]);

  const beforeAfterDeltaMap = useMemo(() => {
    if (!hasAligned || !beforeBlocks || beforeBlocks.length === 0) {
      return new Map<string, number>();
    }
    return computeBeforeAfterDeltaMap(beforeBlocks, blocks);
  }, [hasAligned, beforeBlocks, blocks]);

  const handleToggleExcluded = useCallback(
    (blockId: string) => {
      if (onToggleBlockExcluded) {
        onToggleBlockExcluded(blockId);
        return;
      }
      onBlocksChange((prev) =>
        prev.map((b) =>
          b.id === blockId ? { ...b, excluded: !b.excluded } : b,
        ),
      );
    },
    [onBlocksChange, onToggleBlockExcluded],
  );

  const activeBlockCount = useMemo(
    () => blocks.filter((b) => !b.excluded).length,
    [blocks],
  );

  const handleExportCurrentLyrics = useCallback(() => {
    if (!selectedSong) return;
    const activeBlocks = blocks.filter((b) => !b.excluded);
    if (activeBlocks.length === 0) {
      showToast('warning', '当前轨道暂无可导出的有效歌词');
      return;
    }
    const standardLrc = serializeLrc(
      activeBlocks.map((b) => ({
        timeSec: Math.max(0, safeFinite(b.beginSec, 0)),
        text: b.text,
      })),
    );
    const safeFileName =
      (selectedSong.title || 'lyrics')
        .replace(/[\\/:*?"<>|]+/g, '_')
        .trim() || 'lyrics';
    const blob = new Blob([standardLrc], { type: 'text/plain;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = `${safeFileName}.lrc`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(objectUrl);
    showToast(
      'success',
      `已导出《${selectedSong.title}》标准 LRC 歌词（共 ${activeBlocks.length} 句）`,
    );
  }, [blocks, selectedSong, showToast]);

  const renderEditableBlocks = () => {
    if (blocks.length === 0) {
      return (
        <div className="flex h-full items-center px-6 text-xs text-slate-400 dark:text-slate-500">
          当前歌曲暂无歌词时间块，请在上方选择带歌词曲目或导入本地 .lrc/.txt 文件
        </div>
      );
    }

    return visibleBlocks.map((block) => {
      const leftPx = block.beginSec * pxPerSec;
      const widthPx = Math.max(28, (block.endSec - block.beginSec) * pxPerSec);
      const isExcluded = Boolean(block.excluded);
      const isDraggingThis = !isExcluded && dragState?.blockId === block.id;
      const isActive =
        !isExcluded &&
        activeBlockIndex >= 0 &&
        blocks[activeBlockIndex]?.id === block.id;
      const issueDescriptors = isExcluded
        ? []
        : (block.issues ?? []).map(describeAlignIssue);
      const issueSeverity = isExcluded
        ? 'none'
        : getBlockIssueSeverity(block.issues);
      const issueTooltip =
        issueDescriptors.length > 0
          ? `\n⚠ 体检异常：${issueDescriptors.map((d) => `${d.label}（${d.detail}）`).join('；')}`
          : '';
      const shiftDeltaSec =
        hasAligned && !isExcluded
          ? beforeAfterDeltaMap.get(block.id)
          : undefined;
      const hasVisibleShiftBadge =
        shiftDeltaSec !== undefined && Math.abs(shiftDeltaSec) >= 0.05;
      const shiftTooltip =
        shiftDeltaSec !== undefined
          ? `\n校准偏移：${formatShiftDeltaSec(shiftDeltaSec)}`
          : '';
      const excludedTooltip = isExcluded
        ? `\n[已去除] ${block.excludedReason || '该句已被手动去除，不参与自动对轴与保存（点击右上角还原）'}`
        : '';
      const isAnchorPinBlock =
        canLockAnchor && !isExcluded && anchorLockBlockId === block.id;
      const isLockedRange =
        canLockAnchor && !isExcluded && Boolean(lockedBlockIds?.has(block.id));
      const lockTooltip = isLockedRange
        ? `\n[已锁定锚点] 第 1～${lockedLineNumber ?? ''} 句保持原时间戳，不参与重跑`
        : '';

      return (
        <div
          key={block.id}
          style={{
            left: `${leftPx}px`,
            width: `${widthPx}px`,
          }}
          onDoubleClick={() => handleLocalAuditionAt(block.beginSec)}
          title={`${formatLrcTime(block.beginSec)} - ${formatLrcTime(block.endSec)} · ${block.text}（双击试听）${lockTooltip}${excludedTooltip}${shiftTooltip}${issueTooltip}`}
          className={`group absolute bottom-2.5 top-2.5 flex items-center overflow-hidden rounded-xl border transition-shadow ${
            isExcluded
              ? 'z-10 border-dashed border-slate-400/60 bg-slate-200/40 opacity-65 hover:opacity-95 dark:border-white/20 dark:bg-white/[0.04]'
              : isDraggingThis
                ? 'z-30 border-rose-400 bg-rose-500/25 shadow-lg ring-2 ring-rose-400/50'
                : issueSeverity === 'error'
                  ? isActive
                    ? 'z-20 border-red-500 bg-red-500/25 shadow-sm ring-1 ring-red-400/70'
                    : 'z-15 border-red-500/85 bg-red-500/15 hover:border-red-500 hover:bg-red-500/20 dark:border-red-400/80 dark:bg-red-500/20'
                  : issueSeverity === 'warning'
                    ? isActive
                      ? 'z-20 border-amber-500 bg-amber-500/25 shadow-sm ring-1 ring-amber-400/70'
                      : 'z-15 border-amber-500/85 bg-amber-500/15 hover:border-amber-500 hover:bg-amber-500/20 dark:border-amber-400/80 dark:bg-amber-500/20'
                    : isActive
                      ? 'accent-soft-bg z-20 border-rose-400/70 shadow-sm'
                      : isLockedRange
                        ? 'z-10 border-indigo-400/65 bg-indigo-500/[0.08] hover:border-indigo-400 dark:border-indigo-400/50 dark:bg-indigo-500/[0.12]'
                        : 'z-10 border-slate-300/80 bg-white/80 hover:border-rose-400/60 hover:bg-white dark:border-white/15 dark:bg-slate-800/80 dark:hover:bg-slate-800'
          }`}
        >
          {/* Left Resize Handle */}
          {!isExcluded && (
            <div
              onPointerDown={(e) => startBlockDrag(e, block.id, 'resize-left')}
              title="拖动左边缘修改入句时间"
              className="flex h-full w-2.5 shrink-0 cursor-ew-resize items-center justify-center bg-slate-900/5 transition group-hover:bg-rose-500/20 dark:bg-white/5"
            >
              <span className="h-5 w-0.5 rounded-full bg-slate-400/70 group-hover:bg-rose-500" />
            </div>
          )}

          {/* Center Move Body */}
          <div
            onPointerDown={(e) => {
              if (!isExcluded) startBlockDrag(e, block.id, 'move');
            }}
            className={`flex min-w-0 flex-1 flex-col justify-center px-2 ${
              isExcluded
                ? 'cursor-pointer pl-2.5 pr-7'
                : isDraggingThis && dragState?.mode === 'move'
                  ? canLockAnchor
                    ? 'cursor-grabbing pr-12'
                    : 'cursor-grabbing pr-6'
                  : canLockAnchor
                    ? 'cursor-grab pr-12'
                    : 'cursor-grab pr-6'
            }`}
          >
            <div className="flex items-center gap-1">
              <span className="truncate font-mono text-[10px] leading-tight text-slate-500 dark:text-slate-400">
                {formatLrcTime(block.beginSec)} - {formatLrcTime(block.endSec)}
              </span>
              {isExcluded && (
                <span className="shrink-0 rounded bg-amber-500/20 px-1 py-0.2 text-[9px] font-bold leading-tight text-amber-700 dark:text-amber-300">
                  已去除
                </span>
              )}
              {hasVisibleShiftBadge && shiftDeltaSec !== undefined && (
                <span
                  title={`相较对轴前偏移 ${formatShiftDeltaSec(shiftDeltaSec)}`}
                  className={`shrink-0 rounded px-1 py-0.2 font-mono text-[9px] font-bold leading-tight ${
                    shiftDeltaSec > 0
                      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      : 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                  }`}
                >
                  {formatShiftDeltaSec(shiftDeltaSec)}
                </span>
              )}
              {issueDescriptors.length > 0 && (
                <span
                  className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.2 text-[9px] font-bold leading-tight ${
                    issueSeverity === 'error'
                      ? 'bg-red-500/20 text-red-700 dark:text-red-300'
                      : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  <AlertTriangle className="h-2.5 w-2.5" />
                  <span className="hidden sm:inline">
                    {issueDescriptors[0].label}
                  </span>
                </span>
              )}
            </div>
            <span
              className={`truncate text-xs font-semibold ${
                isExcluded
                  ? 'text-slate-500 line-through dark:text-slate-400'
                  : 'text-slate-800 dark:text-slate-100'
              }`}
            >
              {block.text}
            </span>
          </div>

          {/* Top-right Action Icons: Anchor Lock Pin + Exclude / Restore */}
          <div
            className={`absolute top-1 z-20 flex items-center gap-0.5 ${
              isExcluded || widthPx < 52 ? 'right-1' : 'right-3'
            }`}
          >
            {canLockAnchor && !isExcluded && onToggleAnchorLock && (
              <button
                type="button"
                aria-pressed={isAnchorPinBlock}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleAnchorLock(block.id);
                }}
                aria-label={
                  isAnchorPinBlock
                    ? `取消锚点锁定：${block.text}`
                    : `锁定锚点至此句：${block.text}`
                }
                title={
                  isAnchorPinBlock
                    ? `已锁定至此句（第 1～${lockedLineNumber ?? ''} 句不改动），再次点击取消锁定`
                    : isLockedRange
                      ? '位于已锁定区间，点击将锁定点移至此句'
                      : '锁定到此句（含本句及之前保持原时间戳，仅重跑后续歌词）'
                }
                className={`flex h-5 w-5 items-center justify-center rounded-md transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                  isAnchorPinBlock
                    ? 'bg-indigo-500/25 text-indigo-700 opacity-100 hover:bg-indigo-500/35 dark:text-indigo-200'
                    : isLockedRange
                      ? 'bg-indigo-500/10 text-indigo-500 opacity-85 hover:bg-indigo-500/20 hover:opacity-100 dark:text-indigo-300'
                      : 'bg-slate-900/5 text-slate-500 opacity-0 hover:bg-indigo-500/20 hover:text-indigo-600 focus-visible:opacity-100 group-hover:opacity-85 dark:bg-white/10 dark:text-slate-300 dark:hover:bg-indigo-500/25 dark:hover:text-indigo-300'
                }`}
              >
                <Pin className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                handleToggleExcluded(block.id);
              }}
              aria-label={isExcluded ? `还原歌词条：${block.text}` : `去除歌词条：${block.text}`}
              title={
                isExcluded
                  ? `还原该歌词条（${block.excludedReason || '重新参与自动对轴、保存与导出'}）`
                  : '去除该歌词条（不参与自动对轴、保存与导出）'
              }
              className={`flex h-5 w-5 items-center justify-center rounded-md transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
                isExcluded
                  ? 'bg-emerald-500/20 text-emerald-700 hover:bg-emerald-500/30 dark:text-emerald-300'
                  : 'bg-slate-900/5 text-slate-500 opacity-70 hover:bg-rose-500/20 hover:text-rose-600 group-hover:opacity-100 dark:bg-white/10 dark:text-slate-300 dark:hover:bg-rose-500/25 dark:hover:text-rose-300'
              }`}
            >
              {isExcluded ? (
                <RotateCcw className="h-3 w-3" />
              ) : (
                <X className="h-3 w-3" />
              )}
            </button>
          </div>

          {/* Right Resize Handle */}
          {!isExcluded && (
            <div
              onPointerDown={(e) => startBlockDrag(e, block.id, 'resize-right')}
              title="拖动右边缘修改结束时间"
              className="flex h-full w-2.5 shrink-0 cursor-ew-resize items-center justify-center bg-slate-900/5 transition group-hover:bg-rose-500/20 dark:bg-white/5"
            >
              <span className="h-5 w-0.5 rounded-full bg-slate-400/70 group-hover:bg-rose-500" />
            </div>
          )}
        </div>
      );
    });
  };

  return (
    <div ref={panelRef} className="glass-panel relative z-10 overflow-hidden rounded-3xl p-4">
      {/* Track Controls Bar */}
      <div className="mb-3 space-y-2.5 border-b border-slate-200/70 pb-3 dark:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (onToggleTrackPlay) {
                  onToggleTrackPlay();
                  return;
                }
                if (!selectedSong) return;
                if (isSelectedPlaying) {
                  togglePlay();
                } else {
                  playSong(selectedSong.id);
                }
              }}
              aria-label={effectiveIsPlaying ? '暂停试听' : '播放试听'}
              title={
                effectiveIsPlaying
                  ? auditionTrackMode === 'vocals'
                    ? '暂停分离人声试听'
                    : '暂停原曲试听'
                  : auditionTrackMode === 'vocals'
                    ? '播放分离人声试听'
                    : '播放原曲试听'
              }
              className="accent-btn flex h-9 w-9 items-center justify-center rounded-full text-white shadow transition hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
            >
              {effectiveIsPlaying ? (
                <Pause className="h-4 w-4" />
              ) : (
                <Play className="h-4 w-4 translate-x-[0.5px]" />
              )}
            </button>

            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-100">
                  {formatLrcTime(activeTimeSec)}
                </span>
                <span className="text-xs text-slate-400">/</span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {formatDisplayTime(effectiveDurationSec)}
                </span>
                {auditionTrackMode === 'vocals' && (
                  <span className="rounded-full bg-teal-500/15 px-2 py-0.5 text-[10px] font-bold text-teal-700 dark:text-teal-300">
                    正在试听分离人声
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {loudnessTrack.rmsSource === 'pcm'
                  ? '25ms PCM 真实包络'
                  : '确定性降级包络'}
                {loudnessTrack.vocalRmsFrames
                  ? ' + 纯人声包络（吸附优先人声波谷）'
                  : isDecodingVocals
                    ? ' · 正在提取人声包络...'
                    : ''}{' '}
                · 支持 Ctrl + 滚轮缩放、Ctrl + Q/E 左右移轨、双击色块试听
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!selectedSong || activeBlockCount === 0}
              onClick={() => {
                if (onWriteBack) {
                  onWriteBack();
                  return;
                }
                if (!selectedSong) return;
                const activeBlocks = blocks.filter((b) => !b.excluded);
                if (activeBlocks.length === 0) return;
                const standardLrc = serializeLrc(
                  activeBlocks.map((b) => ({
                    timeSec: Math.max(0, safeFinite(b.beginSec, 0)),
                    text: b.text,
                  })),
                );
                updateSongLyrics(selectedSong.id, standardLrc);
                showToast(
                  'success',
                  `已将 ${activeBlocks.length} 句校准时间轴写回《${selectedSong.title}》并同步全局播放器`,
                );
              }}
              aria-label="保存当前可编辑轨道歌词并写回曲库"
              title={
                hasAligned
                  ? '保存当前“对轴后”歌词并写回曲库与播放器'
                  : '保存当前“对轴前”原歌词并写回曲库与播放器'
              }
              className="accent-btn inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold text-white shadow transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Save className="h-3.5 w-3.5" />
              <span>保存当前歌词</span>
            </button>
            <button
              type="button"
              disabled={!selectedSong || activeBlockCount === 0}
              onClick={handleExportCurrentLyrics}
              aria-label="导出当前可编辑轨道歌词为 LRC 文件"
              title={
                hasAligned
                  ? '导出当前“对轴后”歌词为标准 .lrc 文件'
                  : '导出当前“对轴前”原歌词为标准 .lrc 文件'
              }
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/75 px-3.5 py-2 text-xs font-bold text-slate-700 shadow-sm transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/15 dark:bg-white/10 dark:text-slate-100 dark:hover:bg-white/15"
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出当前歌词</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Original / Separated Vocals A/B Toggle */}
          {vocalsAudioUrl && onAuditionTrackModeChange && (
            <div
              role="group"
              aria-label="原曲与分离人声试听切换"
              className="inline-flex items-center rounded-xl border border-slate-200/80 bg-white/70 p-0.5 dark:border-white/15 dark:bg-white/10"
            >
              <button
                type="button"
                aria-pressed={auditionTrackMode === 'original'}
                onClick={() => onAuditionTrackModeChange('original')}
                title="切换到原曲试听（自动暂停人声轨并同步进度）"
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
                  auditionTrackMode === 'original'
                    ? 'accent-soft-bg accent-text shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Music2 className="h-3.5 w-3.5" />
                <span>原曲</span>
              </button>
              <button
                type="button"
                aria-pressed={auditionTrackMode === 'vocals'}
                onClick={() => onAuditionTrackModeChange('vocals')}
                title="切换到分离人声轨试听（自动暂停原曲并同步进度）"
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                  auditionTrackMode === 'vocals'
                    ? 'bg-teal-500/20 text-teal-700 shadow-sm dark:text-teal-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Mic2 className="h-3.5 w-3.5" />
                <span>分离人声</span>
              </button>
            </div>
          )}

          {/* Vocal Envelope Overlay Toggle */}
          {loudnessTrack.vocalRmsFrames && (
            <button
              type="button"
              aria-pressed={showVocalOverlay}
              onClick={() => setShowVocalOverlay((prev) => !prev)}
              title={
                showVocalOverlay
                  ? '隐藏响度轨上的纯人声包络叠加层'
                  : '在响度轨上叠加显示纯人声包络'
              }
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                showVocalOverlay
                  ? 'border-teal-500/30 bg-teal-500/15 text-teal-700 dark:text-teal-300'
                  : 'border-slate-200/80 bg-white/60 text-slate-600 dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
              }`}
            >
              <AudioWaveform className="h-3.5 w-3.5" />
              <span>人声包络</span>
            </button>
          )}

          {/* Horizontal Zoom Controls */}
          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200/80 bg-white/70 px-1.5 py-1 dark:border-white/15 dark:bg-white/10">
            <button
              type="button"
              onClick={() => handleZoomStep(-20)}
              aria-label="横向缩小时间轴"
              title="横向缩小时间轴"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-900/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:text-slate-300 dark:hover:bg-white/10"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[54px] text-center font-mono text-[11px] font-bold text-slate-700 dark:text-slate-200">
              {pxPerSec}px/s
            </span>
            <button
              type="button"
              onClick={() => handleZoomStep(20)}
              aria-label="横向放大时间轴"
              title="横向放大时间轴"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-900/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:text-slate-300 dark:hover:bg-white/10"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Snap Toggle */}
          <button
            type="button"
            aria-pressed={snapEnabled}
            onClick={() => setSnapEnabled((prev) => !prev)}
            title={
              loudnessTrack.vocalRmsFrames
                ? '拖拽边界时自动吸附至纯人声停顿波谷'
                : '拖拽边界时自动吸附至音频能量波谷'
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
              snapEnabled
                ? 'accent-soft-bg accent-text border-transparent'
                : 'border-slate-200/80 bg-white/60 text-slate-600 dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
            }`}
          >
            <Magnet className="h-3.5 w-3.5" />
            <span>{loudnessTrack.vocalRmsFrames ? '人声吸附' : '吸附'}</span>
          </button>

          {/* Follow Playhead Toggle */}
          <button
            type="button"
            aria-pressed={followPlayhead}
            onClick={handleToggleFollowPlayhead}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
              followPlayhead
                ? 'accent-soft-bg accent-text border-transparent'
                : 'border-slate-200/80 bg-white/60 text-slate-600 dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span>{followPlayhead ? '播放跟随' : '恢复跟随'}</span>
          </button>
        </div>
      </div>

      {/* Unified 4-Track Viewport (Ruler, Loudness, Before-Align, After-Align) */}
      <div className="flex overflow-hidden rounded-2xl border border-slate-200/80 bg-white/40 dark:border-white/10 dark:bg-black/25">
        {/* Fixed Track Header Column */}
        <div className="w-16 shrink-0 border-r border-slate-200/70 bg-slate-900/[0.03] text-[11px] font-bold text-slate-500 sm:w-[76px] dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400">
          <div
            style={{ height: `${RULER_HEIGHT}px` }}
            className="flex items-center justify-center border-b border-slate-200/70 dark:border-white/10"
          >
            标尺
          </div>
          <div
            style={{ height: `${WAVE_HEIGHT}px` }}
            className="flex items-center justify-center border-b border-slate-200/70 dark:border-white/10"
          >
            响度
          </div>
          <div
            style={{ height: `${LYRIC_HEIGHT}px` }}
            title={
              hasAligned
                ? 'AI 自动对轴前的原始时间轴快照（只读参考，点击色块可跳转试听）'
                : '当前原歌词时间轴（可拖拽移动与调宽，保存当前歌词将写回此轨）'
            }
            className={`flex flex-col items-center justify-center border-b px-1 text-center ${
              hasAligned
                ? 'border-dashed border-slate-300/80 bg-slate-500/[0.04] text-slate-500 dark:border-white/15 dark:bg-white/[0.02] dark:text-slate-400'
                : 'border-slate-200/70 text-slate-700 dark:border-white/10 dark:text-slate-200'
            }`}
          >
            <span>对轴前</span>
            <span
              className={`text-[9px] font-medium ${
                hasAligned ? 'opacity-75' : 'accent-text'
              }`}
            >
              {hasAligned ? '只读参考' : '可编辑'}
            </span>
          </div>
          <div
            style={{ height: `${LYRIC_HEIGHT}px` }}
            title={
              hasAligned
                ? 'AI 自动对轴后的时间轴（可拖拽微调，保存当前歌词将写回此轨）'
                : '尚未执行 AI 自动对轴，对轴完成后将在此轨展示并支持精修'
            }
            className={`flex flex-col items-center justify-center px-1 text-center ${
              hasAligned
                ? 'text-slate-700 dark:text-slate-200'
                : 'bg-slate-500/[0.03] text-slate-400 dark:bg-white/[0.015] dark:text-slate-500'
            }`}
          >
            <span>对轴后</span>
            <span
              className={`text-[9px] font-medium ${
                hasAligned ? 'accent-text' : 'opacity-80'
              }`}
            >
              {hasAligned ? '可编辑' : '（未对轴）'}
            </span>
          </div>
        </div>

        {/* Synchronized Horizontal Scroll Container */}
        <div
          ref={scrollContainerRef}
          onScroll={handleTimelineScroll}
          className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
        >
          <div
            style={{
              width: `${totalWidth}px`,
              height: `${TOTAL_TRACK_HEIGHT}px`,
            }}
            className="relative select-none"
          >
            {/* Sticky Viewport Canvases for Track 1 (Ruler) & Track 2 (Envelope) */}
            <div
              style={{ width: `${Math.max(1, viewportWidth)}px` }}
              className="sticky left-0 top-0 z-10"
            >
              <canvas
                ref={rulerCanvasRef}
                onPointerDown={handleCanvasPointerDown}
                title="点击跳转播放，按住左右拖动平移时间轴"
                style={{ width: '100%', height: `${RULER_HEIGHT}px` }}
                className={`block border-b border-slate-200/70 dark:border-white/10 ${
                  isPanning ? 'cursor-grabbing' : 'cursor-grab'
                }`}
              />
              <canvas
                ref={waveCanvasRef}
                onPointerDown={handleCanvasPointerDown}
                title="点击跳转播放，按住左右拖动平移时间轴"
                style={{ width: '100%', height: `${WAVE_HEIGHT}px` }}
                className={`block border-b border-slate-200/70 dark:border-white/10 ${
                  isPanning ? 'cursor-grabbing' : 'cursor-grab'
                }`}
              />
            </div>

            {/* Track 3: Before-Align Track (Editable before alignment; read-only reference after alignment) */}
            <div
              style={{ height: `${LYRIC_HEIGHT}px` }}
              className={`relative z-10 w-full border-b ${
                hasAligned
                  ? 'border-dashed border-slate-300/80 bg-slate-500/[0.04] dark:border-white/15 dark:bg-white/[0.02]'
                  : 'border-slate-200/70 bg-slate-900/[0.02] dark:border-white/10 dark:bg-black/20'
              }`}
            >
              {hasAligned ? (
                beforeBlocks && beforeBlocks.length > 0 ? (
                  visibleBeforeBlocks.map((block) => {
                    const leftPx = block.beginSec * pxPerSec;
                    const widthPx = Math.max(
                      24,
                      (block.endSec - block.beginSec) * pxPerSec,
                    );
                    const isActiveBefore =
                      activeBeforeBlockIndex >= 0 &&
                      beforeBlocks[activeBeforeBlockIndex]?.id === block.id;

                    return (
                      <div
                        key={`before-${block.id}`}
                        role="button"
                        tabIndex={0}
                        style={{
                          left: `${leftPx}px`,
                          width: `${widthPx}px`,
                        }}
                        onClick={() => handleLocalAuditionAt(block.beginSec)}
                        onDoubleClick={() => handleLocalAuditionAt(block.beginSec)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleLocalAuditionAt(block.beginSec);
                          }
                        }}
                        aria-label={`对轴前参考句：${block.text}，开始时间 ${formatLrcTime(block.beginSec)}，点击跳转试听`}
                        title={`[对轴前参考 · 只读] ${formatLrcTime(block.beginSec)} - ${formatLrcTime(block.endSec)} · ${block.text}（点击或双击跳转试听）`}
                        className={`absolute bottom-2.5 top-2.5 flex cursor-pointer flex-col justify-center overflow-hidden rounded-xl border border-dashed px-2.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                          block.excluded
                            ? 'z-10 border-slate-400/45 bg-slate-200/30 text-slate-500 opacity-55 dark:border-white/15 dark:bg-white/[0.03] dark:text-slate-400'
                            : isActiveBefore
                              ? 'z-20 border-indigo-400/80 bg-indigo-500/15 text-indigo-900 dark:border-indigo-400/70 dark:bg-indigo-500/20 dark:text-indigo-100'
                              : 'z-10 border-slate-400/60 bg-slate-200/45 text-slate-600 hover:border-indigo-400/70 hover:bg-indigo-500/10 dark:border-white/20 dark:bg-white/[0.05] dark:text-slate-300 dark:hover:border-indigo-400/60'
                        }`}
                      >
                        <div className="flex items-center gap-1">
                          <span className="truncate font-mono text-[10px] leading-tight opacity-75">
                            {formatLrcTime(block.beginSec)} - {formatLrcTime(block.endSec)}
                          </span>
                          {block.excluded && (
                            <span className="shrink-0 rounded bg-amber-500/20 px-1 text-[9px] font-bold text-amber-700 dark:text-amber-300">
                              已去除
                            </span>
                          )}
                        </div>
                        <span
                          className={`truncate text-xs font-medium ${
                            block.excluded ? 'line-through' : ''
                          }`}
                        >
                          {block.text}
                        </span>
                      </div>
                    );
                  })
                ) : (
                  <div className="flex h-full items-center px-6 text-xs text-slate-400 dark:text-slate-500">
                    对轴前原曲无时间轴参考数据
                  </div>
                )
              ) : (
                renderEditableBlocks()
              )}
            </div>

            {/* Track 4: After-Align Track (Empty before alignment; editable after alignment) */}
            <div
              style={{ height: `${LYRIC_HEIGHT}px` }}
              className={`relative z-10 w-full ${
                hasAligned
                  ? 'bg-slate-900/[0.02] dark:bg-black/20'
                  : 'bg-slate-500/[0.02] dark:bg-white/[0.015]'
              }`}
            >
              {hasAligned ? (
                renderEditableBlocks()
              ) : (
                <div className="sticky left-0 flex h-full w-fit items-center px-6 text-xs text-slate-400 dark:text-slate-500">
                  尚未执行 AI 自动对轴 · 对轴后将在此轨展示校准结果并开放微调
                </div>
              )}
            </div>

            {/* Snap Guide Line (spans all 4 tracks) */}
            {snapGuideSec !== null && (
              <div
                style={{ left: `${snapGuideSec * pxPerSec}px` }}
                className="pointer-events-none absolute inset-y-0 z-30 w-px border-l border-dashed border-amber-400"
              />
            )}

            {/* Unified Vertical Playhead Line across all active tracks */}
            <div
              ref={playheadRef}
              style={{
                left: 0,
                willChange: 'transform',
                backgroundColor: 'var(--accent, #f43f5e)',
              }}
              className="pointer-events-none absolute inset-y-0 z-40 w-[1.5px]"
            >
              <div
                role="slider"
                tabIndex={0}
                aria-label="拖动播放指针调整进度"
                aria-valuemin={0}
                aria-valuemax={roundTwo(maxTimeBound)}
                aria-valuenow={roundTwo(activeTimeSec)}
                title="按住左右拖动播放指针"
                onPointerDown={handlePlayheadPointerDown}
                style={{ touchAction: 'none' }}
                className={`pointer-events-auto absolute top-0 left-1/2 flex h-7 w-6 -translate-x-1/2 items-start justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
                  isScrubbingPlayhead ? 'cursor-grabbing' : 'cursor-ew-resize'
                }`}
              >
                <span
                  style={{ backgroundColor: 'var(--accent, #f43f5e)' }}
                  className="h-3 w-3 rounded-b-sm shadow-sm"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
