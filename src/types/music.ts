export type LanguageTag = string;

export type VocalTag = '有词' | '纯音乐' | '未知';

export type MoodTag = string;

export type LyricsReviewStatus = 'reviewed' | 'unreviewed';

export type LyricsStatusFilter = 'all' | LyricsReviewStatus;

export type SearchMode = 'fuzzy' | 'strict';

export type ThemeMode = 'light' | 'dark';

export type NavTab = 'library' | 'ai-dj' | 'stats' | 'align-lab';

export type PlayMode = 'sequence' | 'single' | 'shuffle';

export type StylePreset = 'auto' | 'crimson' | 'aurora' | 'emerald' | 'amber';

export type PlaylistShortcutId = string;

export interface SongAura {
  accent: string;
  c1: string;
  c2: string;
  c3: string;
}

export interface LrcLine {
  timeSec: number;
  text: string;
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  album: string;
  year: number;
  genres?: string[];
  /** 原始曲风写法（文件标签或人工输入），与归一化后的 genres 对应 */
  rawGenres?: string[];
  genresOrigin?: 'file' | 'model' | 'manual';
  bpm?: number;
  language: LanguageTag;
  languageInferred?: boolean;
  /** 有无人声：与语种相互独立，缺歌词时只能是“未知”，不代表纯音乐 */
  vocal?: VocalTag;
  autoMoods?: boolean;
  moodOrigin?: 'listen' | 'edit' | 'accept' | 'batch';
  moodSuggestion?: import('../utils/mood').MoodResult | null;
  moods: MoodTag[];
  /** 归一化前的情绪/场景原值（仅记录被同义改写的写法，自填词原样保留在 moods） */
  rawMoods?: string[];
  durationSec: number;
  coverGradient: string;
  coverUrl?: string;
  aura: SongAura;
  audioUrl: string;
  lrcRaw: string;
  /** 仅预留给成员 A 的选做提高项（align-lab）存放自动对齐校准歌词 */
  alignedLrcRaw?: string;
  lyricsStatus: LyricsReviewStatus;
  playCount: number;
  note?: string;
  /** 当前播放地址由浏览器为本地音频创建 */
  isLocalBlob?: boolean;
  /** 音频已写入 IndexedDB，刷新后可以重新生成播放地址 */
  hasArchivedAudio?: boolean;
  /** 仅用于演示音频加载失败自动跳过机制 */
  isDemoBrokenAudio?: boolean;
}

export interface AiRecommendationItem {
  songId: string;
  matchScore: number;
  reason: string;
}

export interface AiParsedIntent {
  rawPrompt: string;
  matchedLanguages: LanguageTag[];
  matchedMoods: MoodTag[];
  keywords: string[];
  reason: string;
  mode: 'api' | 'local-fallback';
  recommendations?: AiRecommendationItem[];
}

export interface ToastItem {
  id: string;
  type: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export interface MusicStoreState {
  songs: Song[];
  queue: string[];
  currentSongId: string | null;
  currentSong: Song | null;
  isPlaying: boolean;
  playMode: PlayMode;
  currentTime: number;
  seekVersion: number;
  volume: number;
  theme: ThemeMode;
  stylePreset: StylePreset;
  activeTab: NavTab;
  playlists: import('../data/mockSongs').PlaylistShortcutOption[];
  activeShortcutId: PlaylistShortcutId;
  statusFilter: LyricsStatusFilter;
  searchQuery: string;
  searchMode: SearchMode;
  selectedLanguages: LanguageTag[];
  selectedVocals: VocalTag[];
  selectedMoods: MoodTag[];
  lyricsModalSongId: string | null;
  isNowPlayingOpen: boolean;
  toasts: ToastItem[];
  failedSongIds: string[];
  consecutiveErrorCount: number;
}

export interface MusicStoreActions {
  /** 标准单轨播控（供全局播放器与成员 B 歌词工作台弹窗调用） */
  play: () => void;
  pause: () => void;
  seek: (timeInSeconds: number) => void;
  loadTrackPaused: (song: Song) => void;

  playSong: (songId: string) => void;
  playQueue: (songIds: string[], startIndex?: number) => void;
  addToQueue: (songId: string) => void;
  addManyToQueue: (songIds: string[]) => void;
  removeFromQueue: (songId: string) => void;
  clearQueue: () => void;
  addImportedSongs: (songs: Song[]) => void;
  removeSongFromLibrary: (songId: string) => Promise<void>;
  togglePlay: () => void;
  setIsPlaying: (playing: boolean) => void;
  setCurrentTime: (timeSec: number, triggerSeek?: boolean) => void;
  setVolume: (volume: number) => void;
  nextSong: (isAutoEnded?: boolean) => void;
  prevSong: () => void;
  cyclePlayMode: () => void;
  setPlayMode: (mode: PlayMode) => void;
  updateSongLyrics: (songId: string, newLrcRaw: string) => void;
  shiftSongLyricsOffset: (songId: string, deltaSec: number) => void;
  incrementPlayCount: (songId: string) => void;
  toggleTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
  setStylePreset: (preset: StylePreset) => void;
  setActiveTab: (tab: NavTab) => void;
  applyPlaylistShortcut: (shortcutId: PlaylistShortcutId) => void;
  setStatusFilter: (status: LyricsStatusFilter) => void;
  setSearchQuery: (query: string) => void;
  setSearchMode: (mode: SearchMode) => void;
  toggleLanguageFilter: (lang: LanguageTag) => void;
  toggleVocalFilter: (vocal: VocalTag) => void;
  toggleMoodFilter: (mood: MoodTag) => void;
  resetFilters: () => void;
  openLyricsModal: (songId: string) => void;
  closeLyricsModal: () => void;
  openNowPlaying: () => void;
  closeNowPlaying: () => void;
  setNowPlayingOpen: (open: boolean) => void;
  reloadDemoQueue: () => void;
  resetConsecutiveErrors: () => void;
  showToast: (type: ToastItem['type'], message: string) => void;
  dismissToast: (id: string) => void;
  handleAudioError: (songId: string) => void;
  resetStoreForTest: () => void;
}

export type MusicStore = MusicStoreState & MusicStoreActions;
