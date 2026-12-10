import type {
  LyricsStatusFilter,
  MoodTag,
  PlaylistShortcutId,
  Song,
  SongAura,
  StylePreset,
} from '../types/music';

export interface StylePresetOption {
  id: StylePreset;
  label: string;
  dotClass: string;
  aura: SongAura | null;
}

export interface PlaylistShortcutOption {
  id: PlaylistShortcutId;
  name: string;
  badge: string;
  gradient: string;
  moods: MoodTag[];
  status: LyricsStatusFilter;
}

export const STYLE_PRESETS: StylePresetOption[] = [
  {
    id: 'auto',
    label: '随歌流转',
    dotClass: 'bg-gradient-to-tr from-[#ec4141] via-indigo-500 to-cyan-400',
    aura: null,
  },
  {
    id: 'crimson',
    label: '网易红曜',
    dotClass: 'bg-[#ec4141]',
    aura: {
      accent: '#ec4141',
      c1: 'rgba(236,65,65,0.42)',
      c2: 'rgba(139,92,246,0.32)',
      c3: 'rgba(244,63,94,0.28)',
    },
  },
  {
    id: 'aurora',
    label: '极光冰蓝',
    dotClass: 'bg-sky-400',
    aura: {
      accent: '#38bdf8',
      c1: 'rgba(56,189,248,0.42)',
      c2: 'rgba(99,102,241,0.36)',
      c3: 'rgba(45,212,191,0.28)',
    },
  },
  {
    id: 'emerald',
    label: '声浪翡翠',
    dotClass: 'bg-emerald-500',
    aura: {
      accent: '#10b981',
      c1: 'rgba(16,185,129,0.42)',
      c2: 'rgba(6,182,212,0.32)',
      c3: 'rgba(52,211,153,0.26)',
    },
  },
  {
    id: 'amber',
    label: '落日黑胶',
    dotClass: 'bg-amber-500',
    aura: {
      accent: '#f59e0b',
      c1: 'rgba(245,158,11,0.40)',
      c2: 'rgba(244,63,94,0.32)',
      c3: 'rgba(217,119,6,0.28)',
    },
  },
];

export const PLAYLIST_SHORTCUTS: PlaylistShortcutOption[] = [
  {
    id: 'all',
    name: '全部本地归档',
    badge: '全部归档',
    gradient: 'from-[#ec4141] via-rose-600 to-indigo-700',
    moods: [],
    status: 'all',
  },
  {
    id: 'late-focus',
    name: '深夜写代码 · 专注',
    badge: '场景歌单',
    gradient: 'from-cyan-600 via-blue-700 to-indigo-900',
    moods: ['深夜', '专注'],
    status: 'all',
  },
  {
    id: 'rainy-heal',
    name: '雨天治愈收藏',
    badge: '心情精选',
    gradient: 'from-teal-500 via-emerald-600 to-slate-800',
    moods: ['雨天', '治愈'],
    status: 'all',
  },
  {
    id: 'unreviewed',
    name: '待校对歌词本',
    badge: '待复核队列',
    gradient: 'from-amber-500 via-orange-600 to-rose-700',
    moods: [],
    status: 'unreviewed',
  },
  {
    id: 'reviewed',
    name: '已复核精选集',
    badge: '校对完成',
    gradient: 'from-emerald-500 via-teal-600 to-cyan-700',
    moods: [],
    status: 'reviewed',
  },
];

export const MOCK_SONGS: Song[] = [
  {
    id: 'song-01',
    title: '夏夜微风与便利店',
    artist: '林屿汐',
    album: '城市深夜电台 Vol.1',
    year: 2024,
    language: '国语',
    moods: ['治愈', '深夜', '雨天'],
    durationSec: 12,
    coverGradient: 'from-indigo-500 via-purple-500 to-pink-500',
    aura: {
      accent: '#a855f7',
      c1: 'rgba(168,85,247,0.44)',
      c2: 'rgba(236,72,153,0.34)',
      c3: 'rgba(99,102,241,0.36)',
    },
    audioUrl: '/audio/song-01.wav',
    lyricsStatus: 'reviewed',
    playCount: 42,
    note: '晚归路上的轻柔吉他与环境白噪音采样',
    lrcRaw: `[00:00.00]夏夜微风吹过街角的便利店
[00:02.40]玻璃门叮咚响起温柔的和弦
[00:04.80]冰镇汽水冒着细碎的气泡
[00:07.20]把白天的疲惫轻轻地融化掉
[00:09.60]耳机里的旋律陪我走到明天`,
  },
  {
    id: 'song-02',
    title: '星屑のコーディング (星屑编程夜)',
    artist: 'Aoi Haruka',
    album: 'Midnight Commit',
    year: 2025,
    language: '日语',
    moods: ['专注', '深夜'],
    durationSec: 12,
    coverGradient: 'from-cyan-500 via-sky-500 to-indigo-600',
    aura: {
      accent: '#38bdf8',
      c1: 'rgba(56,189,248,0.42)',
      c2: 'rgba(99,102,241,0.36)',
      c3: 'rgba(14,165,233,0.30)',
    },
    audioUrl: '/audio/song-02.wav',
    lyricsStatus: 'unreviewed',
    playCount: 36,
    note: '适合深夜写代码时循环的 Synthwave 节奏',
    lrcRaw: `[00:00.00]真夜中の画面に光るカーソル
[00:02.50]静かな雨音がリズムを刻む
[00:05.00]星屑みたいに散らばるロジックを
[00:07.50]ひとつずつ繋いで夜明けを待つ
[00:10.00]最後のテストが緑に変わるまで`,
  },
  {
    id: 'song-03',
    title: 'Paper Plane in April',
    artist: 'Owen & The Tape',
    album: 'Sunlit Desk',
    year: 2023,
    language: '英语',
    moods: ['轻快', '治愈'],
    durationSec: 12,
    coverGradient: 'from-amber-400 via-orange-500 to-rose-500',
    aura: {
      accent: '#f97316',
      c1: 'rgba(249,115,22,0.42)',
      c2: 'rgba(244,63,94,0.34)',
      c3: 'rgba(245,158,11,0.30)',
    },
    audioUrl: '/audio/song-03.wav',
    lyricsStatus: 'reviewed',
    playCount: 58,
    note: '清晨通勤与图书馆晒太阳歌单常驻',
    lrcRaw: `[00:00.00]Fold a paper plane out of old sheet music
[00:02.40]Catch the morning breeze by the open window
[00:04.90]Coffee steam is rising like a little cloud
[00:07.30]Everything feels lighter when the sky is blue
[00:09.70]Let the melody carry us through April`,
  },
  {
    id: 'song-04',
    title: '雨季的玻璃窗',
    artist: '陈星河',
    album: '潮汐备忘录',
    year: 2022,
    language: '国语',
    moods: ['雨天', '怀旧', '深夜'],
    durationSec: 12,
    coverGradient: 'from-slate-600 via-blue-600 to-teal-500',
    aura: {
      accent: '#2dd4bf',
      c1: 'rgba(37,99,235,0.42)',
      c2: 'rgba(20,184,166,0.34)',
      c3: 'rgba(100,116,139,0.34)',
    },
    audioUrl: '/audio/song-04.wav',
    lyricsStatus: 'unreviewed',
    playCount: 27,
    note: '含 1 处待校对歌词时间轴，适合复核演示',
    lrcRaw: `[00:00.50]雨点敲打老旧的玻璃窗
[00:02.80]霓虹倒映在水洼里轻轻晃
[00:05.30]翻开旧相册泛黄的那几张
[00:07.80]原来我们曾把青春唱得那么响
[00:10.10]等雨停之后再继续前往`,
  },
  {
    id: 'song-05',
    title: '霓虹电车疾走',
    artist: 'Kurogane Beat',
    album: 'Overdrive 2099',
    year: 2025,
    language: '日语',
    moods: ['燃系', '轻快'],
    durationSec: 12,
    coverGradient: 'from-fuchsia-600 via-rose-500 to-amber-500',
    aura: {
      accent: '#ec4141',
      c1: 'rgba(236,65,65,0.44)',
      c2: 'rgba(217,70,239,0.36)',
      c3: 'rgba(245,158,11,0.28)',
    },
    audioUrl: '/audio/song-05.wav',
    lyricsStatus: 'reviewed',
    playCount: 49,
    note: '运动跑酷与冲刺复习提神曲目',
    lrcRaw: `[00:00.00]走り出した電車のベルが鳴る
[00:02.20]ネオンのトンネルを駆け抜けて
[00:04.50]迷いなんて風と一緒に吹き飛ばせ
[00:07.00]高鳴るビートが背中を押すよ
[00:09.50]光る地平線へ今すぐ飛び出そう`,
  },
  {
    id: 'song-06',
    title: '维港晚风慢半拍',
    artist: '梁知遥',
    album: '天星小轮的黄昏',
    year: 2021,
    language: '粤语',
    moods: ['怀旧', '治愈', '深夜'],
    durationSec: 12,
    coverGradient: 'from-emerald-500 via-teal-500 to-cyan-600',
    aura: {
      accent: '#10b981',
      c1: 'rgba(16,185,129,0.42)',
      c2: 'rgba(6,182,212,0.34)',
      c3: 'rgba(20,184,166,0.32)',
    },
    audioUrl: '/audio/song-06.wav',
    lyricsStatus: 'reviewed',
    playCount: 31,
    note: '港风复古编曲，适合黄昏散步',
    lrcRaw: `[00:00.00]渡海小輪慢慢靠岸邊
[00:02.40]晚風吹散煩惱嘅碎片
[00:04.90]對岸燈火映照喺海面
[00:07.40]將今日嘅故事輕輕收進唱片
[00:09.80]聽一首老歌陪夜色沉澱`,
  },
  {
    id: 'song-07',
    title: 'Raindrop Lo-Fi Study',
    artist: 'Nora Synth',
    album: 'Zero Distraction',
    year: 2024,
    language: '纯音乐',
    moods: ['专注', '雨天', '治愈'],
    durationSec: 12,
    coverGradient: 'from-teal-600 via-emerald-500 to-lime-500',
    aura: {
      accent: '#22c55e',
      c1: 'rgba(13,148,136,0.44)',
      c2: 'rgba(34,197,94,0.32)',
      c3: 'rgba(132,204,22,0.24)',
    },
    audioUrl: '/audio/song-07.wav',
    lyricsStatus: 'reviewed',
    playCount: 64,
    note: '无词纯音乐，带环境节拍提示轴',
    lrcRaw: `[00:00.00]♪ [Pure Instrumental · 432Hz Ambient Intro]
[00:03.00]♪ [Soft Electric Piano & Rain Texture]
[00:06.00]♪ [Lo-Fi Groove · Deep Focus Mode]
[00:09.00]♪ [Gentle Fade Out · Keep Breathing]`,
  },
  {
    id: 'song-08',
    title: 'Midnight Campus Walk',
    artist: 'Chloe Park',
    album: 'Dormitory Rooftop',
    year: 2024,
    language: '英语',
    moods: ['深夜', '怀旧', '治愈'],
    durationSec: 12,
    coverGradient: 'from-violet-600 via-indigo-600 to-blue-500',
    aura: {
      accent: '#818cf8',
      c1: 'rgba(124,58,237,0.44)',
      c2: 'rgba(59,130,246,0.34)',
      c3: 'rgba(79,70,229,0.34)',
    },
    audioUrl: '/audio/song-08.wav',
    lyricsStatus: 'unreviewed',
    playCount: 19,
    note: '宿舍天台民谣吉他弹唱',
    lrcRaw: `[00:00.00]Streetlights hum along the quiet library path
[00:02.50]Footsteps echo softly after midnight class
[00:05.00]Vending machine glowing in the misty dark
[00:07.50]Sharing half a song beneath the autumn stars
[00:10.00]Tomorrow can wait until the morning starts`,
  },
  {
    id: 'song-09',
    title: '晴空跃动坐标',
    artist: '苏白露',
    album: '白日梦指南',
    year: 2025,
    language: '国语',
    moods: ['轻快', '燃系', '治愈'],
    durationSec: 12,
    coverGradient: 'from-sky-400 via-blue-500 to-indigo-500',
    aura: {
      accent: '#0ea5e9',
      c1: 'rgba(56,189,248,0.44)',
      c2: 'rgba(59,130,246,0.34)',
      c3: 'rgba(99,102,241,0.30)',
    },
    audioUrl: '/audio/song-09.wav',
    lyricsStatus: 'reviewed',
    playCount: 38,
    note: '明亮清新的流行合成器曲风',
    lrcRaw: `[00:00.00]把闹钟调成喜欢的那一段副歌
[00:02.40]推开窗户迎接阳光落满书桌
[00:04.80]草稿纸上画满天马行空的坐标
[00:07.20]哪怕偶尔迷路也要大声歌唱
[00:09.60]下一站风景一定比想象更亮`,
  },
  {
    id: 'song-10',
    title: '信号丢失的旧磁带 (坏轨兜底演示)',
    artist: 'Archive Bot',
    album: 'Fault Tolerance Demo',
    year: 2020,
    language: '纯音乐',
    moods: ['怀旧', '深夜'],
    durationSec: 12,
    coverGradient: 'from-rose-600 via-red-500 to-orange-500',
    aura: {
      accent: '#f43f5e',
      c1: 'rgba(244,63,94,0.42)',
      c2: 'rgba(249,115,22,0.32)',
      c3: 'rgba(225,29,72,0.32)',
    },
    audioUrl: '/audio/broken-demo-track.wav',
    lyricsStatus: 'unreviewed',
    playCount: 5,
    isDemoBrokenAudio: true,
    note: '故意指向不存在的音轨，用于测试与答辩演示“加载失败自动跳过”容错机制',
    lrcRaw: `[00:00.00]♪ [损坏音轨测试样本]
[00:03.00]♪ [点击播放后将触发 audio onError 回调]
[00:06.00]♪ [系统会弹出 Toast 告警并自动跳过至下一首]`,
  },
];
