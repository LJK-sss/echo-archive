import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  Filter,
  FolderUp,
  ListMusic,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useMusicStore } from '../../store/useMusicStore';
import type { Song } from '../../types/music';
import { serializeLrc } from '../../utils/lrc';
import {
  AiAlignControlPanel,
  type EngineConnectionStatus,
} from './AiAlignControlPanel';
import { LrcPreviewPanel } from './LrcPreviewPanel';
import { MultiTrackCanvas } from './MultiTrackCanvas';
import {
  cancelAlignJob,
  checkAlignHealth,
  getStoredAlignBaseUrl,
  pollAlignJob,
  resolveBackendAssetUrl,
  saveAlignBaseUrl,
  submitAlignJob,
} from './alignApi';
import {
  buildAlignLyricsFromBlocks,
  buildBlocksForSong,
  buildTimelineBlocks,
  buildTimelineBlocksFromAlignResult,
  computeTimelineDuration,
  findActiveBlockIndex,
  hasLrcTimestamps,
  inferAlignLanguageFromSong,
  parseSourceLines,
  prepareImportedAlignBatch,
  resolveDefaultSong,
  roundTwo,
  safeClamp,
  safeFinite,
  shiftTimelineBlocks,
  stripLrcTimestamps,
  toggleCreditBlock,
} from './alignEngine';
import type {
  AlignHealthResponse,
  AlignInputMode,
  AlignJobResponse,
  AlignJobResult,
  AlignLanguage,
  AlignPreset,
  AlignStrategy,
  AuditionTrackMode,
  PreAlignSnapshot,
  TimelineBlock,
} from './types';

export function AlignLabPanel() {
  const songs = useMusicStore((s) => s.songs);
  const currentSongId = useMusicStore((s) => s.currentSongId);
  const currentTime = useMusicStore((s) => s.currentTime);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const volume = useMusicStore((s) => s.volume);
  const playSong = useMusicStore((s) => s.playSong);
  const play = useMusicStore((s) => s.play);
  const pause = useMusicStore((s) => s.pause);
  const togglePlay = useMusicStore((s) => s.togglePlay);
  const seek = useMusicStore((s) => s.seek);
  const loadTrackPaused = useMusicStore((s) => s.loadTrackPaused);
  const updateSongLyrics = useMusicStore((s) => s.updateSongLyrics);
  const showToast = useMusicStore((s) => s.showToast);

  const initialSong = resolveDefaultSong(songs, currentSongId);
  const [selectedSongId, setSelectedSongId] = useState<string>(
    () => initialSong?.id ?? '',
  );
  const [sourceLrcRaw, setSourceLrcRaw] = useState<string>(
    () => initialSong?.lrcRaw ?? '',
  );
  const [restoredLineIds, setRestoredLineIds] = useState<string[]>([]);
  const [blocks, setBlocks] = useState<TimelineBlock[]>(() =>
    buildBlocksForSong(initialSong),
  );
  const [isFilterPopoverOpen, setIsFilterPopoverOpen] = useState(false);
  const [isDropHover, setIsDropHover] = useState(false);
  const [decodedDurationSec, setDecodedDurationSec] = useState(0);
  const [scrollResetToken, setScrollResetToken] = useState(0);

  // AI Align backend & job state
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(() =>
    getStoredAlignBaseUrl(),
  );
  const [engineStatus, setEngineStatus] =
    useState<EngineConnectionStatus>('checking');
  const [healthInfo, setHealthInfo] = useState<AlignHealthResponse | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);

  const [separateVocals, setSeparateVocals] = useState<boolean>(true);
  const [preset, setPreset] = useState<AlignPreset>('fast');
  const [language, setLanguage] = useState<AlignLanguage>(() =>
    inferAlignLanguageFromSong(initialSong ?? null),
  );
  const [offsetSec, setOffsetSec] = useState<number>(0);
  const initialHasLrc = hasLrcTimestamps(initialSong?.lrcRaw ?? '');
  const [inputMode, setInputMode] = useState<AlignInputMode>(() =>
    initialHasLrc ? 'lrc' : 'txt',
  );
  const [alignStrategy, setAlignStrategy] = useState<AlignStrategy>(() =>
    initialHasLrc ? 'lrc_anchor' : 'tifa_global',
  );
  const [plainLyricsDraft, setPlainLyricsDraft] = useState<string>(() => {
    const initBlocks = buildBlocksForSong(initialSong);
    return buildAlignLyricsFromBlocks(
      initBlocks,
      initialHasLrc ? 'lrc' : 'txt',
    );
  });
  const [isDraftManuallyEdited, setIsDraftManuallyEdited] =
    useState<boolean>(false);

  const [isAligning, setIsAligning] = useState<boolean>(false);
  const [activeJob, setActiveJob] = useState<AlignJobResponse | null>(null);
  const [jobError, setJobError] = useState<string | null>(null);
  const [alignResult, setAlignResult] = useState<AlignJobResult | null>(null);
  const [preAlignSnapshot, setPreAlignSnapshot] =
    useState<PreAlignSnapshot | null>(null);
  const [anchorLockBlockId, setAnchorLockBlockId] = useState<string | null>(
    null,
  );

  // Separated vocals audition state (strictly mutually exclusive with global player)
  const [auditionTrackMode, setAuditionTrackMode] =
    useState<AuditionTrackMode>('original');
  const [isVocalsPlaying, setIsVocalsPlaying] = useState<boolean>(false);
  const [vocalsCurrentTime, setVocalsCurrentTime] = useState<number>(0);
  const [vocalsSeekVersion, setVocalsSeekVersion] = useState<number>(0);

  const blocksRef = useRef<TimelineBlock[]>(blocks);
  blocksRef.current = blocks;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importedFilesRef = useRef<Map<string, File>>(new Map());
  const alignAbortRef = useRef<AbortController | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const userCancelledRef = useRef<boolean>(false);
  const healthAbortRef = useRef<AbortController | null>(null);
  const vocalsAudioRef = useRef<HTMLAudioElement | null>(null);

  const selectedSong = useMemo(
    () => songs.find((s) => s.id === selectedSongId) ?? songs[0] ?? null,
    [songs, selectedSongId],
  );

  const vocalsAudioUrl = useMemo(
    () => resolveBackendAssetUrl(apiBaseUrl, alignResult?.vocalsAudioUrl),
    [apiBaseUrl, alignResult?.vocalsAudioUrl],
  );

  const stopVocalsAudio = useCallback(() => {
    const audio = vocalsAudioRef.current;
    if (audio) {
      audio.pause();
    }
    setIsVocalsPlaying(false);
  }, []);

  const resetAiSessionForSong = useCallback(
    (target: Song | null, targetBlocks?: TimelineBlock[]) => {
      const runningJobId = activeJobIdRef.current;
      activeJobIdRef.current = null;
      if (runningJobId) {
        void cancelAlignJob(apiBaseUrl, runningJobId).catch(() => {});
      }
      userCancelledRef.current = true;
      alignAbortRef.current?.abort();
      alignAbortRef.current = null;
      stopVocalsAudio();
      setAuditionTrackMode('original');
      setVocalsCurrentTime(0);
      setIsAligning(false);
      setActiveJob(null);
      setJobError(null);
      setAlignResult(null);
      setPreAlignSnapshot(null);
      setAnchorLockBlockId(null);
      setLanguage(inferAlignLanguageFromSong(target));
      setOffsetSec(0);
      const rawLrc = target?.lrcRaw ?? '';
      const hasTimestamps = hasLrcTimestamps(rawLrc);
      const nextMode: AlignInputMode = hasTimestamps ? 'lrc' : 'txt';
      setInputMode(nextMode);
      setAlignStrategy(hasTimestamps ? 'lrc_anchor' : 'tifa_global');
      const resolvedBlocks = targetBlocks ?? buildBlocksForSong(target ?? undefined);
      setPlainLyricsDraft(buildAlignLyricsFromBlocks(resolvedBlocks, nextMode));
      setIsDraftManuallyEdited(false);
    },
    [apiBaseUrl, stopVocalsAudio],
  );

  const loadSongIntoTrack = useCallback(
    (target: Song, resetScroll: boolean) => {
      const nextBlocks = buildBlocksForSong(target);
      setSelectedSongId(target.id);
      setSourceLrcRaw(target.lrcRaw ?? '');
      setRestoredLineIds([]);
      setAnchorLockBlockId(null);
      setBlocks(nextBlocks);
      resetAiSessionForSong(target, nextBlocks);
      if (resetScroll) {
        setIsFilterPopoverOpen(false);
        setScrollResetToken((n) => n + 1);
      }
    },
    [resetAiSessionForSong],
  );

  useEffect(() => {
    if (songs.length === 0 || songs.some((s) => s.id === selectedSongId)) return;
    const next = resolveDefaultSong(songs, currentSongId);
    if (next) loadSongIntoTrack(next, false);
  }, [songs, selectedSongId, currentSongId, loadSongIntoTrack]);

  // Health check for align-backend (supports silent background heartbeat)
  const runHealthCheck = useCallback(
    async (targetUrl: string, silent = false) => {
      healthAbortRef.current?.abort();
      const controller = new AbortController();
      healthAbortRef.current = controller;
      if (!silent) {
        setEngineStatus('checking');
        setEngineError(null);
      }

      try {
        const info = await checkAlignHealth(targetUrl, controller.signal);
        if (controller.signal.aborted) return;
        setHealthInfo(info);
        setEngineStatus('online');
        setEngineError(null);
        if (!info.whisperReady) {
          setAlignStrategy((prev) =>
            prev === 'whisper_tifa' ? 'tifa_global' : prev,
          );
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setHealthInfo(null);
        setEngineStatus('offline');
        setEngineError(
          err instanceof Error ? err.message : '无法连接对齐后端服务',
        );
      }
    },
    [],
  );

  // Initial check + silent periodic heartbeat + focus/visibility re-check
  useEffect(() => {
    void runHealthCheck(apiBaseUrl, false);

    const triggerSilentCheck = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      if (activeJobIdRef.current) return;
      void runHealthCheck(apiBaseUrl, true);
    };

    const intervalId = window.setInterval(triggerSilentCheck, 8000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerSilentCheck();
      }
    };
    window.addEventListener('focus', triggerSilentCheck);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', triggerSilentCheck);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      healthAbortRef.current?.abort();
    };
  }, [apiBaseUrl, runHealthCheck]);

  // Cleanup active polling & vocals audio on unmount
  useEffect(() => {
    const audio = vocalsAudioRef.current;
    return () => {
      alignAbortRef.current?.abort();
      healthAbortRef.current?.abort();
      if (audio) {
        audio.pause();
      }
    };
  }, []);

  // Keep vocals <audio> volume synced with global store volume
  useEffect(() => {
    const audio = vocalsAudioRef.current;
    if (audio) {
      audio.volume = safeClamp(volume, 0, 1);
    }
  }, [volume, vocalsAudioUrl]);

  // Strict single-track mutual exclusion:
  // If the global player starts playing (e.g. from bottom PlayerBar), immediately stop vocals!
  useEffect(() => {
    if (isPlaying && (auditionTrackMode === 'vocals' || isVocalsPlaying)) {
      stopVocalsAudio();
      setAuditionTrackMode('original');
    }
  }, [isPlaying, auditionTrackMode, isVocalsPlaying, stopVocalsAudio]);

  const parsedSourceLines = useMemo(
    () => parseSourceLines(sourceLrcRaw, selectedSong?.title),
    [sourceLrcRaw, selectedSong?.title],
  );
  const creditCandidates = useMemo(
    () =>
      parsedSourceLines.filter(
        (line) =>
          line.isCreditCandidate ||
          Boolean(line.isHeadColonCandidate) ||
          Boolean(line.isTitlePrefixCandidate),
      ),
    [parsedSourceLines],
  );
  const restoredIdSet = useMemo(
    () => new Set(restoredLineIds),
    [restoredLineIds],
  );
  const blockByIdMap = useMemo(() => {
    const map = new Map<string, TimelineBlock>();
    for (const block of blocks) {
      map.set(block.id, block);
    }
    return map;
  }, [blocks]);
  const filteredOutCount = useMemo(
    () =>
      creditCandidates.filter((line) => {
        const block = blockByIdMap.get(line.id);
        if (block) return Boolean(block.excluded);
        return !restoredIdSet.has(line.id);
      }).length,
    [blockByIdMap, creditCandidates, restoredIdSet],
  );

  const effectiveDurationSec =
    decodedDurationSec > 0
      ? decodedDurationSec
      : alignResult?.durationSec && alignResult.durationSec > 0
        ? alignResult.durationSec
        : Math.max(0, safeFinite(selectedSong?.durationSec ?? 0, 0));

  const timelineDurationSec = useMemo(
    () => computeTimelineDuration(blocks, effectiveDurationSec),
    [blocks, effectiveDurationSec],
  );

  const isSelectedPlaying =
    Boolean(selectedSong) && currentSongId === selectedSong?.id;
  const activeTimeSec =
    auditionTrackMode === 'vocals'
      ? safeFinite(vocalsCurrentTime, 0)
      : isSelectedPlaying
        ? safeFinite(currentTime, 0)
        : 0;
  const isTrackPlaying =
    auditionTrackMode === 'vocals'
      ? isVocalsPlaying
      : isSelectedPlaying && isPlaying;

  const activeBlockIndex = useMemo(
    () => findActiveBlockIndex(blocks, activeTimeSec),
    [blocks, activeTimeSec],
  );

  // Manual anchor lock (refineFromLine) derived state for LRC mode
  const activeBlocks = useMemo(
    () => blocks.filter((b) => !b.excluded),
    [blocks],
  );
  const totalActiveLines = activeBlocks.length;
  const lockedLineNumber = useMemo(() => {
    if (inputMode !== 'lrc' || !anchorLockBlockId) return null;
    const idx = activeBlocks.findIndex((b) => b.id === anchorLockBlockId);
    return idx >= 0 ? idx + 1 : null;
  }, [activeBlocks, anchorLockBlockId, inputMode]);
  const lockedBlockIds = useMemo(() => {
    const set = new Set<string>();
    if (lockedLineNumber === null) return set;
    for (let i = 0; i < lockedLineNumber && i < activeBlocks.length; i += 1) {
      set.add(activeBlocks[i].id);
    }
    return set;
  }, [activeBlocks, lockedLineNumber]);

  const handleSelectSong = (songId: string) => {
    const target = songs.find((s) => s.id === songId);
    if (target) loadSongIntoTrack(target, true);
  };

  const handleSaveApiBaseUrl = useCallback(
    (nextUrl: string) => {
      const saved = saveAlignBaseUrl(nextUrl);
      setApiBaseUrl(saved);
      void runHealthCheck(saved);
      showToast('info', `已更新对齐后端地址：${saved}`);
    },
    [runHealthCheck, showToast],
  );

  const importFilesBatch = useCallback(
    async (fileList: File[]) => {
      const batch = await prepareImportedAlignBatch(fileList);
      if (!batch) return;
      batch.importedAudioFiles.forEach(({ songId, file }) => {
        importedFilesRef.current.set(songId, file);
      });
      batch.songsToLoad.forEach((song) => loadTrackPaused(song));
      const firstLoaded = batch.targetSongId
        ? batch.songsToLoad.find((s) => s.id === batch.targetSongId)
        : undefined;
      if (batch.targetSongId && batch.targetSongId !== selectedSongId) {
        setSelectedSongId(batch.targetSongId);
        resetAiSessionForSong(firstLoaded ?? null);
      }
      if (batch.targetLyricsText !== null) {
        const dur = batch.resetDurationToZero ? 0 : effectiveDurationSec;
        const importedHasTimestamps = hasLrcTimestamps(batch.targetLyricsText);
        const importedMode: AlignInputMode = importedHasTimestamps ? 'lrc' : 'txt';
        const targetTitle = firstLoaded?.title ?? selectedSong?.title;
        const importedBlocks = buildTimelineBlocks(
          parseSourceLines(batch.targetLyricsText, targetTitle),
          new Set(),
          dur,
        );
        setSourceLrcRaw(batch.targetLyricsText);
        setInputMode(importedMode);
        setAlignStrategy(importedHasTimestamps ? 'lrc_anchor' : 'tifa_global');
        setPlainLyricsDraft(
          buildAlignLyricsFromBlocks(importedBlocks, importedMode),
        );
        setIsDraftManuallyEdited(false);
        setRestoredLineIds([]);
        setAnchorLockBlockId(null);
        setBlocks(importedBlocks);
      }
      showToast(batch.toastType, batch.toastMessage);
    },
    [
      effectiveDurationSec,
      loadTrackPaused,
      resetAiSessionForSong,
      selectedSong?.title,
      selectedSongId,
      showToast,
    ],
  );

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    void importFilesBatch(
      event.target.files ? Array.from(event.target.files) : [],
    );
    event.target.value = '';
  };

  const handleDropFiles = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDropHover(false);
    void importFilesBatch(
      event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [],
    );
  };

  const handleToggleBlockExcluded = useCallback(
    (blockId: string) => {
      const next = blocks.map((b) => {
        if (b.id !== blockId) return b;
        const nextExcluded = !b.excluded;
        return {
          ...b,
          excluded: nextExcluded,
          excludedReason: nextExcluded
            ? b.excludedReason || '已手动去除（可点还原）'
            : b.excludedReason,
        };
      });
      setBlocks(next);
      setPlainLyricsDraft(buildAlignLyricsFromBlocks(next, inputMode));
      setIsDraftManuallyEdited(false);
      if (anchorLockBlockId === blockId) {
        const target = next.find((b) => b.id === blockId);
        if (target?.excluded) {
          setAnchorLockBlockId(null);
        }
      }
    },
    [anchorLockBlockId, blocks, inputMode],
  );

  const handleToggleRestoreCredit = useCallback(
    (lineId: string) => {
      const candidate = parsedSourceLines.find((l) => l.id === lineId);
      if (!candidate) return;
      const existingBlock = blocks.find((b) => b.id === lineId);
      if (existingBlock) {
        handleToggleBlockExcluded(lineId);
        return;
      }
      const isRestored = restoredIdSet.has(lineId);
      setRestoredLineIds(
        isRestored
          ? restoredLineIds.filter((id) => id !== lineId)
          : [...restoredLineIds, lineId],
      );
      const nextBlocks = toggleCreditBlock(blocks, candidate, isRestored);
      setBlocks(nextBlocks);
      setPlainLyricsDraft(buildAlignLyricsFromBlocks(nextBlocks, inputMode));
      setIsDraftManuallyEdited(false);
    },
    [
      blocks,
      handleToggleBlockExcluded,
      inputMode,
      parsedSourceLines,
      restoredIdSet,
      restoredLineIds,
    ],
  );

  const handleToggleAnchorLock = useCallback(
    (blockId: string) => {
      if (inputMode !== 'lrc') return;
      const target = blocksRef.current.find((b) => b.id === blockId && !b.excluded);
      if (!target) return;
      setAnchorLockBlockId((prev) => (prev === blockId ? null : blockId));
      setPlainLyricsDraft(buildAlignLyricsFromBlocks(blocksRef.current, 'lrc'));
      setIsDraftManuallyEdited(false);
    },
    [inputMode],
  );

  const handleClearAnchorLock = useCallback(() => {
    setAnchorLockBlockId(null);
  }, []);

  const handleBlockDragEnd = useCallback(
    (blockId: string) => {
      const latestBlocks = blocksRef.current;
      if (inputMode !== 'lrc') return;
      setPlainLyricsDraft(buildAlignLyricsFromBlocks(latestBlocks, 'lrc'));
      setIsDraftManuallyEdited(false);
      const latestActive = latestBlocks.filter((b) => !b.excluded);
      const editedIdx = latestActive.findIndex((b) => b.id === blockId);
      if (editedIdx < 0) return;
      setAnchorLockBlockId((prevId) => {
        if (!prevId) return blockId;
        const prevIdx = latestActive.findIndex((b) => b.id === prevId);
        return editedIdx >= prevIdx ? blockId : prevId;
      });
    },
    [inputMode],
  );

  const handleGlobalShift = useCallback(
    (deltaSec: number) => {
      if (blocks.length === 0) {
        showToast('info', '当前轨道暂无歌词块可平移');
        return;
      }
      const shifted = shiftTimelineBlocks(blocks, deltaSec);
      setBlocks(shifted);
      if (inputMode === 'lrc') {
        setPlainLyricsDraft(buildAlignLyricsFromBlocks(shifted, 'lrc'));
        setIsDraftManuallyEdited(false);
      }
      showToast(
        'info',
        `已整体${deltaSec > 0 ? '延后' : '提前'} ${Math.abs(deltaSec).toFixed(1)}s`,
      );
    },
    [blocks, inputMode, showToast],
  );

  // Switch between 'original' and 'vocals' with strict mutual exclusion and time sync
  const handleAuditionTrackModeChange = useCallback(
    (nextMode: AuditionTrackMode) => {
      if (nextMode === auditionTrackMode) return;
      const maxBound =
        effectiveDurationSec > 0 ? effectiveDurationSec : timelineDurationSec;

      if (nextMode === 'vocals') {
        if (!vocalsAudioUrl) return;
        const syncSec = roundTwo(
          safeClamp(
            isSelectedPlaying ? safeFinite(currentTime, 0) : vocalsCurrentTime,
            0,
            maxBound,
          ),
        );
        const wasPlaying = isSelectedPlaying && isPlaying;
        pause();
        setAuditionTrackMode('vocals');
        setVocalsCurrentTime(syncSec);
        setVocalsSeekVersion((v) => v + 1);

        const audio = vocalsAudioRef.current;
        if (audio) {
          audio.currentTime = syncSec;
          audio.volume = safeClamp(volume, 0, 1);
          if (wasPlaying) {
            void audio.play().catch(() => {
              setIsVocalsPlaying(false);
            });
          } else {
            audio.pause();
            setIsVocalsPlaying(false);
          }
        }
        return;
      }

      // Switching back from 'vocals' to 'original'
      const audio = vocalsAudioRef.current;
      const syncSec = roundTwo(
        safeClamp(
          audio ? safeFinite(audio.currentTime, vocalsCurrentTime) : vocalsCurrentTime,
          0,
          maxBound,
        ),
      );
      const wasPlaying = isVocalsPlaying;
      stopVocalsAudio();
      setAuditionTrackMode('original');

      if (selectedSong) {
        if (wasPlaying) {
          if (currentSongId !== selectedSong.id) {
            playSong(selectedSong.id);
          } else {
            play();
          }
        } else if (currentSongId !== selectedSong.id) {
          loadTrackPaused(selectedSong);
        }
        seek(syncSec);
      }
    },
    [
      auditionTrackMode,
      currentSongId,
      currentTime,
      effectiveDurationSec,
      isPlaying,
      isSelectedPlaying,
      isVocalsPlaying,
      loadTrackPaused,
      pause,
      play,
      playSong,
      seek,
      selectedSong,
      stopVocalsAudio,
      timelineDurationSec,
      vocalsAudioUrl,
      vocalsCurrentTime,
      volume,
    ],
  );

  const handleToggleTrackPlay = useCallback(() => {
    if (!selectedSong) return;
    if (auditionTrackMode === 'vocals') {
      const audio = vocalsAudioRef.current;
      if (!audio || !vocalsAudioUrl) return;
      if (isVocalsPlaying) {
        audio.pause();
        setIsVocalsPlaying(false);
      } else {
        pause();
        audio.volume = safeClamp(volume, 0, 1);
        void audio.play().catch(() => {
          setIsVocalsPlaying(false);
          showToast('warning', '分离人声轨播放失败，请检查本地后端服务');
        });
      }
      return;
    }

    stopVocalsAudio();
    if (isSelectedPlaying) {
      togglePlay();
    } else {
      playSong(selectedSong.id);
    }
  }, [
    auditionTrackMode,
    isSelectedPlaying,
    isVocalsPlaying,
    pause,
    playSong,
    selectedSong,
    showToast,
    stopVocalsAudio,
    togglePlay,
    vocalsAudioUrl,
    volume,
  ]);

  const handleAuditionAt = useCallback(
    (targetSec: number) => {
      if (!selectedSong) return;
      const clamped = roundTwo(
        safeClamp(
          targetSec,
          0,
          effectiveDurationSec > 0 ? effectiveDurationSec : timelineDurationSec,
        ),
      );

      if (auditionTrackMode === 'vocals' && vocalsAudioUrl) {
        const audio = vocalsAudioRef.current;
        if (audio) {
          audio.currentTime = clamped;
          audio.volume = safeClamp(volume, 0, 1);
          setVocalsCurrentTime(clamped);
          setVocalsSeekVersion((v) => v + 1);
          if (isVocalsPlaying) {
            pause();
            void audio.play().catch(() => {
              setIsVocalsPlaying(false);
            });
          }
        }
        return;
      }

      stopVocalsAudio();
      if (currentSongId !== selectedSong.id) playSong(selectedSong.id);
      seek(clamped);
    },
    [
      auditionTrackMode,
      currentSongId,
      effectiveDurationSec,
      isVocalsPlaying,
      pause,
      playSong,
      seek,
      selectedSong,
      stopVocalsAudio,
      timelineDurationSec,
      vocalsAudioUrl,
      volume,
    ],
  );

  const handleScrubTrackTo = useCallback(
    (targetSec: number) => {
      if (!selectedSong) return;
      const clamped = roundTwo(
        safeClamp(
          targetSec,
          0,
          effectiveDurationSec > 0 ? effectiveDurationSec : timelineDurationSec,
        ),
      );
      if (auditionTrackMode === 'vocals') {
        const audio = vocalsAudioRef.current;
        if (audio) {
          audio.currentTime = clamped;
        }
        setVocalsCurrentTime(clamped);
        setVocalsSeekVersion((v) => v + 1);
        return;
      }
      if (currentSongId !== selectedSong.id) {
        loadTrackPaused(selectedSong);
      }
      seek(clamped);
    },
    [
      auditionTrackMode,
      currentSongId,
      effectiveDurationSec,
      loadTrackPaused,
      seek,
      selectedSong,
      timelineDurationSec,
    ],
  );

  const handleInputModeChange = useCallback(
    (nextMode: AlignInputMode) => {
      setInputMode(nextMode);
      if (nextMode === 'lrc') {
        setAlignStrategy('lrc_anchor');
        if (!isDraftManuallyEdited) {
          setPlainLyricsDraft(buildAlignLyricsFromBlocks(blocks, 'lrc'));
        }
      } else {
        setAnchorLockBlockId(null);
        setAlignStrategy((prev) =>
          prev === 'lrc_anchor' ? 'tifa_global' : prev,
        );
        if (!isDraftManuallyEdited) {
          setPlainLyricsDraft(buildAlignLyricsFromBlocks(blocks, 'txt'));
        }
      }
    },
    [blocks, isDraftManuallyEdited],
  );

  // Submit & poll AI alignment job
  const handleStartAlign = useCallback(async () => {
    if (!selectedSong) return;
    // WYSIWYG single source of truth: strictly submit blocks.filter(b => !b.excluded)
    // unless the user explicitly edited the draft textarea manually.
    const lyricsToSubmit = isDraftManuallyEdited
      ? inputMode === 'lrc'
        ? plainLyricsDraft
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n')
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
            .join('\n')
        : stripLrcTimestamps(plainLyricsDraft)
      : buildAlignLyricsFromBlocks(blocks, inputMode);

    const effectiveTotalLines = isDraftManuallyEdited
      ? stripLrcTimestamps(lyricsToSubmit)
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean).length
      : blocks.filter((b) => !b.excluded).length;

    if (!lyricsToSubmit || effectiveTotalLines === 0) {
      showToast('warning', '待对齐歌词为空，请先还原至少一句歌词或粘贴歌词文本');
      return;
    }

    let refineFromLine: number | undefined;
    if (inputMode === 'lrc' && lockedLineNumber !== null) {
      if (lockedLineNumber >= effectiveTotalLines) {
        showToast(
          'warning',
          '已锁定至最后一句，无后续待重跑歌词（请清除锚点锁定或前移锁定句）',
        );
        return;
      }
      refineFromLine = lockedLineNumber + 1;
    }

    const effectiveStrategy: AlignStrategy =
      inputMode === 'lrc'
        ? 'lrc_anchor'
        : alignStrategy === 'whisper_tifa' && !healthInfo?.whisperReady
          ? 'tifa_global'
          : alignStrategy === 'lrc_anchor'
            ? 'tifa_global'
            : alignStrategy;

    alignAbortRef.current?.abort();
    const controller = new AbortController();
    alignAbortRef.current = controller;
    activeJobIdRef.current = null;
    userCancelledRef.current = false;

    setIsAligning(true);
    setJobError(null);
    setActiveJob({
      jobId: 'submitting',
      status: 'queued',
      progress: 2,
      message: '正在上传音频与歌词至本地对齐引擎...',
    });

    const snapshot: PreAlignSnapshot = {
      sourceLrcRaw,
      restoredLineIds: [...restoredLineIds],
      blocks: blocks.map((b) => ({
        ...b,
        issues: b.issues ? [...b.issues] : undefined,
      })),
    };

    try {
      const localFile = importedFilesRef.current.get(selectedSong.id) ?? null;
      const submitted = await submitAlignJob(
        apiBaseUrl,
        {
          audioFile: localFile,
          audioUrl: selectedSong.audioUrl,
          fileName: selectedSong.title,
          lyrics: lyricsToSubmit,
          separateVocals,
          preset,
          language,
          offsetSec,
          inputMode,
          alignStrategy: effectiveStrategy,
          refineFromLine,
        },
        controller.signal,
      );
      if (controller.signal.aborted) {
        void cancelAlignJob(apiBaseUrl, submitted.jobId).catch(() => {});
        return;
      }

      activeJobIdRef.current = submitted.jobId;
      setActiveJob(submitted);

      const finalJob = await pollAlignJob(apiBaseUrl, submitted.jobId, {
        intervalMs: 700,
        signal: controller.signal,
        onUpdate: (job) => {
          setActiveJob(job);
        },
      });
      if (controller.signal.aborted) return;

      activeJobIdRef.current = null;

      if (finalJob.status === 'cancelled') {
        setIsAligning(false);
        setActiveJob(finalJob);
        if (!userCancelledRef.current) {
          showToast('info', '已取消对齐任务并释放 GPU 队列');
        }
        return;
      }

      const result = finalJob.result;
      if (!result) {
        throw new Error('对齐任务已完成，但服务端未返回对齐结果');
      }

      stopVocalsAudio();
      setAuditionTrackMode('original');
      setVocalsCurrentTime(0);

      const nextBlocks = buildTimelineBlocksFromAlignResult(
        result.lines,
        result.durationSec || effectiveDurationSec,
      );
      setPreAlignSnapshot(snapshot);
      setAlignResult(result);
      setSourceLrcRaw(result.alignedLrcRaw);
      setPlainLyricsDraft(buildAlignLyricsFromBlocks(nextBlocks, inputMode));
      setIsDraftManuallyEdited(false);
      setRestoredLineIds([]);
      setAnchorLockBlockId(null);
      setBlocks(nextBlocks);
      setIsAligning(false);

      showToast(
        result.healthReport.mismatchWarning ? 'warning' : 'success',
        `AI 对齐完成：共 ${result.lines.length} 句（badScore=${result.healthReport.badScore}）`,
      );
    } catch (err) {
      activeJobIdRef.current = null;
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        setIsAligning(false);
        if (!userCancelledRef.current) {
          setActiveJob(null);
          showToast('info', '已取消对齐任务并释放 GPU 队列');
        }
        return;
      }
      const rawMessage =
        err instanceof Error ? err.message : 'AI 对齐请求失败，请检查后端状态';
      const isNetworkDisconnect =
        err instanceof TypeError ||
        /failed to fetch|networkerror|load failed|fetch/i.test(rawMessage);
      const message = isNetworkDisconnect
        ? '无法连接对齐后端（服务可能已关闭或连接已断开）'
        : rawMessage;
      if (isNetworkDisconnect) {
        setHealthInfo(null);
        setEngineStatus('offline');
        setEngineError(message);
      }
      setIsAligning(false);
      setJobError(message);
      showToast('error', message);
    }
  }, [
    alignStrategy,
    apiBaseUrl,
    blocks,
    effectiveDurationSec,
    healthInfo?.whisperReady,
    inputMode,
    isDraftManuallyEdited,
    language,
    lockedLineNumber,
    offsetSec,
    plainLyricsDraft,
    preset,
    restoredLineIds,
    selectedSong,
    separateVocals,
    showToast,
    sourceLrcRaw,
    stopVocalsAudio,
  ]);

  const handleCancelAlign = useCallback(() => {
    userCancelledRef.current = true;
    const jobIdToCancel = activeJobIdRef.current;
    activeJobIdRef.current = null;

    alignAbortRef.current?.abort();
    alignAbortRef.current = null;

    setIsAligning(false);
    setActiveJob((prev) => ({
      jobId: jobIdToCancel ?? prev?.jobId ?? 'cancelled',
      status: 'cancelled',
      progress: prev?.progress ?? 0,
      message: '已取消对齐任务并释放 GPU 队列',
    }));

    if (jobIdToCancel && jobIdToCancel !== 'submitting') {
      void cancelAlignJob(apiBaseUrl, jobIdToCancel).catch(() => {});
    }

    showToast('info', '已取消对齐任务并释放 GPU 队列');
  }, [apiBaseUrl, showToast]);

  const handleUndoAlign = useCallback(() => {
    if (!preAlignSnapshot) return;
    stopVocalsAudio();
    setAuditionTrackMode('original');
    setSourceLrcRaw(preAlignSnapshot.sourceLrcRaw);
    setRestoredLineIds(preAlignSnapshot.restoredLineIds);
    setBlocks(preAlignSnapshot.blocks);
    setPlainLyricsDraft(
      buildAlignLyricsFromBlocks(preAlignSnapshot.blocks, inputMode),
    );
    setIsDraftManuallyEdited(false);
    setAlignResult(null);
    setPreAlignSnapshot(null);
    setAnchorLockBlockId(null);
    showToast('info', '已撤销 AI 对齐结果，恢复至对齐前轨道快照');
  }, [inputMode, preAlignSnapshot, showToast, stopVocalsAudio]);

  const handleWriteBack = useCallback(() => {
    if (!selectedSong) return;
    const activeBlocks = blocks.filter((b) => !b.excluded);
    if (activeBlocks.length === 0) {
      showToast('warning', '当前轨道暂无可保存的有效歌词块，请先还原至少一句歌词');
      return;
    }
    const standardLrc = serializeLrc(
      activeBlocks.map((b) => ({
        timeSec: Math.max(0, safeFinite(b.beginSec, 0)),
        text: b.text,
      })),
    );
    updateSongLyrics(selectedSong.id, standardLrc);
    setSourceLrcRaw(standardLrc);
    showToast(
      'success',
      `已将 ${activeBlocks.length} 句校准时间轴写回《${selectedSong.title}》并同步全局播放器`,
    );
  }, [selectedSong, blocks, updateSongLyrics, showToast]);

  const canStartAlign =
    Boolean(selectedSong) &&
    engineStatus === 'online' &&
    !isAligning &&
    (isDraftManuallyEdited
      ? stripLrcTimestamps(plainLyricsDraft).length > 0
      : totalActiveLines > 0);

  return (
    <section className="space-y-3.5 pb-32">
      {/* Hidden dedicated audio element for separated vocals audition */}
      <audio
        ref={vocalsAudioRef}
        src={vocalsAudioUrl ?? undefined}
        preload="auto"
        onPlay={() => setIsVocalsPlaying(true)}
        onPause={() => setIsVocalsPlaying(false)}
        onEnded={() => setIsVocalsPlaying(false)}
        onTimeUpdate={(e) => {
          setVocalsCurrentTime(e.currentTarget.currentTime);
        }}
        className="hidden"
      />

      {/* Top Toolbar: Song Selection, Import, Credit Filter & Global Shift */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDropHover(true);
        }}
        onDragLeave={() => setIsDropHover(false)}
        onDrop={handleDropFiles}
        className={`glass-panel relative z-20 space-y-3 rounded-3xl p-4 transition ${isDropHover ? 'ring-2 ring-rose-400' : ''}`}
      >
        {/* Row 1: Wide Song Selector + Local Import */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="accent-soft-bg accent-text inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl">
              <SlidersHorizontal className="h-4 w-4" />
            </span>
            <div className="relative flex min-w-0 flex-1 items-center sm:max-w-[520px]">
              <ListMusic className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
              <select
                value={selectedSong?.id ?? ''}
                onChange={(e) => handleSelectSong(e.target.value)}
                aria-label="选择曲库歌曲"
                title={
                  selectedSong
                    ? `${selectedSong.title} — ${selectedSong.artist}`
                    : '选择曲库歌曲'
                }
                className="w-full min-w-0 rounded-xl border border-slate-200/80 bg-white/75 py-2 pl-8 pr-3 text-xs font-semibold text-slate-800 outline-none transition focus:border-rose-400 dark:border-white/15 dark:bg-slate-900/70 dark:text-slate-100"
              >
                {songs.map((song) => (
                  <option key={song.id} value={song.id}>
                    {song.title} — {song.artist}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".mp3,.wav,.ogg,.m4a,.flac,.lrc,.txt,audio/*,text/plain"
            onChange={handleFileInputChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="支持多选或直接拖入同名音频与 .lrc/.txt 文件自动配对"
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/70 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
          >
            <FolderUp className="h-3.5 w-3.5" />
            <span>导入本地素材（支持拖入配对）</span>
          </button>
        </div>

        {/* Row 2: Credit Filter & Global Shift */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200/70 pt-2.5 dark:border-white/10">
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsFilterPopoverOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/75 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
            >
              <Filter className="accent-text h-3.5 w-3.5" />
              <span>
                {creditCandidates.length === 0
                  ? '未检测到头尾制作信息'
                  : filteredOutCount > 0
                    ? `已过滤 ${filteredOutCount} 行制作信息 · 点击恢复`
                    : `已恢复全部 ${creditCandidates.length} 行制作信息 · 点击调整`}
              </span>
            </button>
            {isFilterPopoverOpen && (
              <div className="glass-panel absolute left-0 top-full z-30 mt-2 w-[300px] rounded-2xl border border-slate-200/80 p-3.5 shadow-2xl sm:w-[380px] dark:border-white/15">
                <div className="flex items-center justify-between border-b border-slate-200/70 pb-2 dark:border-white/10">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    制作人员头尾杂质过滤（可逆恢复）
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsFilterPopoverOpen(false)}
                    aria-label="关闭制作信息过滤浮层"
                    title="关闭制作信息过滤浮层"
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-900/5 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {creditCandidates.length === 0 ? (
                  <p className="py-3 text-xs text-slate-500 dark:text-slate-400">
                    当前歌词首尾 10 行未发现作词、作曲、编曲、混音或版权声明等冗余行。
                  </p>
                ) : (
                  <div className="mt-2.5 max-h-56 space-y-2 overflow-y-auto pr-1">
                    {creditCandidates.map((line) => {
                      const matchedBlock = blockByIdMap.get(line.id);
                      const isRestored = matchedBlock
                        ? !matchedBlock.excluded
                        : restoredIdSet.has(line.id);
                      const reasonText =
                        line.headColonReason ||
                        line.titleMatchReason ||
                        line.creditReason ||
                        '疑似杂质行';
                      return (
                        <div
                          key={line.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-white/60 px-2.5 py-2 dark:border-white/10 dark:bg-white/5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-slate-800 dark:text-slate-100">
                              {line.rawLine}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              第 {line.lineNumber} 行 · {reasonText}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleRestoreCredit(line.id)}
                            aria-label={
                              isRestored ? '重新过滤该行' : '恢复该行到轨道'
                            }
                            title={
                              isRestored ? '重新过滤该行' : '恢复该行到轨道'
                            }
                            className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
                              isRestored
                                ? 'bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300'
                                : 'accent-soft-bg accent-text hover:opacity-90'
                            }`}
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>{isRestored ? '已恢复' : '恢复'}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200/80 bg-white/60 p-1 dark:border-white/15 dark:bg-white/5">
            <span className="border-r border-slate-200/80 px-2 text-[11px] font-bold text-slate-600 dark:border-white/15 dark:text-slate-300">
              整体平移
            </span>
            {([-1.0, -0.5, 0.5, 1.0] as const).map((delta) => (
              <button
                key={delta}
                type="button"
                onClick={() => handleGlobalShift(delta)}
                className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 font-mono text-[11px] font-semibold text-slate-700 transition hover:bg-slate-900/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:text-slate-200 dark:hover:bg-white/10"
              >
                {delta < 0 ? (
                  <Minus className="h-2.5 w-2.5" />
                ) : (
                  <Plus className="h-2.5 w-2.5" />
                )}
                <span>{Math.abs(delta).toFixed(1)}s</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* AI Auto-Align Control, Progress & Health Diagnostics */}
      <AiAlignControlPanel
        apiBaseUrl={apiBaseUrl}
        onSaveApiBaseUrl={handleSaveApiBaseUrl}
        engineStatus={engineStatus}
        healthInfo={healthInfo}
        engineError={engineError}
        onRefreshHealth={() => void runHealthCheck(apiBaseUrl)}
        separateVocals={separateVocals}
        onSeparateVocalsChange={setSeparateVocals}
        preset={preset}
        onPresetChange={setPreset}
        language={language}
        onLanguageChange={setLanguage}
        offsetSec={offsetSec}
        onOffsetSecChange={setOffsetSec}
        inputMode={inputMode}
        onInputModeChange={handleInputModeChange}
        alignStrategy={alignStrategy}
        onAlignStrategyChange={setAlignStrategy}
        activeTimeSec={activeTimeSec}
        plainLyricsDraft={plainLyricsDraft}
        onPlainLyricsDraftChange={(next) => {
          setPlainLyricsDraft(next);
          setIsDraftManuallyEdited(true);
        }}
        onResetPlainLyricsFromTrack={() => {
          setPlainLyricsDraft(buildAlignLyricsFromBlocks(blocks, inputMode));
          setIsDraftManuallyEdited(false);
        }}
        isAligning={isAligning}
        activeJob={activeJob}
        jobError={jobError}
        canStartAlign={canStartAlign}
        onStartAlign={() => void handleStartAlign()}
        onCancelAlign={handleCancelAlign}
        onDismissCancelledJob={() => setActiveJob(null)}
        alignResult={alignResult}
        canUndoAlign={preAlignSnapshot !== null}
        onUndoAlign={handleUndoAlign}
        onAuditionAt={handleAuditionAt}
        lockedLineNumber={lockedLineNumber}
        totalActiveLines={totalActiveLines}
        onClearAnchorLock={handleClearAnchorLock}
      />

      {/* Multi-Track Waveform & Lyric Block Canvas */}
      <MultiTrackCanvas
        selectedSong={selectedSong}
        blocks={blocks}
        beforeBlocks={preAlignSnapshot ? preAlignSnapshot.blocks : null}
        onBlocksChange={setBlocks}
        onBlockDragEnd={handleBlockDragEnd}
        onToggleBlockExcluded={handleToggleBlockExcluded}
        canLockAnchor={inputMode === 'lrc'}
        anchorLockBlockId={inputMode === 'lrc' ? anchorLockBlockId : null}
        lockedBlockIds={lockedBlockIds}
        lockedLineNumber={lockedLineNumber}
        onToggleAnchorLock={handleToggleAnchorLock}
        onWriteBack={handleWriteBack}
        activeBlockIndex={activeBlockIndex}
        activeTimeSec={activeTimeSec}
        isSelectedPlaying={isSelectedPlaying}
        effectiveDurationSec={effectiveDurationSec}
        timelineDurationSec={timelineDurationSec}
        scrollResetToken={scrollResetToken}
        onDecodedDurationChange={setDecodedDurationSec}
        onAuditionAt={handleAuditionAt}
        vocalsAudioUrl={vocalsAudioUrl}
        auditionTrackMode={auditionTrackMode}
        onAuditionTrackModeChange={handleAuditionTrackModeChange}
        isTrackPlaying={isTrackPlaying}
        onToggleTrackPlay={handleToggleTrackPlay}
        onScrubTrackTo={handleScrubTrackTo}
        externalSeekVersion={vocalsSeekVersion}
      />

      <LrcPreviewPanel
        blocks={blocks}
        activeBlockIndex={activeBlockIndex}
        onAuditionAt={handleAuditionAt}
        onToggleBlockExcluded={handleToggleBlockExcluded}
        canLockAnchor={inputMode === 'lrc'}
        anchorLockBlockId={inputMode === 'lrc' ? anchorLockBlockId : null}
        lockedBlockIds={lockedBlockIds}
        lockedLineNumber={lockedLineNumber}
        onToggleAnchorLock={handleToggleAnchorLock}
      />
    </section>
  );
}
