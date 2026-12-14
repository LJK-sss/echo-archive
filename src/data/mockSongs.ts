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
  songIds?: string[];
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
    title: '稻香',
    artist: '周杰伦',
    album: '魔杰座',
    year: 2008,
    language: '国语',
    moods: ['治愈', '怀旧', '轻快'],
    durationSec: 224,
    coverGradient: 'from-amber-400 via-lime-500 to-emerald-600',
    coverUrl: '/covers/cover-01.jpg',
    aura: {
      accent: '#22c55e',
      c1: 'rgba(34,197,94,0.42)',
      c2: 'rgba(234,179,8,0.34)',
      c3: 'rgba(16,185,129,0.30)',
    },
    audioUrl: '/audio/song-01.mp3',
    lyricsStatus: 'reviewed',
    playCount: 58,
    note: '夏末稻田与虫鸣记忆，适合午后放松与回忆杀点歌',
    lrcRaw: `[00:00.00]稻香 - 周杰伦 (Jay Chou)
[00:07.73]词：周杰伦
[00:15.47]曲：周杰伦
[00:23.20]编曲：黄雨勋
[00:30.94]对这个世界如果你有太多的抱怨
[00:34.22]跌倒了就不敢继续往前走
[00:37.31]为什么人要这么的脆弱堕落
[00:41.47]请你打开电视看看
[00:43.07]多少人为生命在努力勇敢的走下去
[00:47.07]我们是不是该知足
[00:49.47]珍惜一切就算没有拥有
[00:53.99]还记得你说家是唯一的城堡
[00:57.68]随着稻香河流继续奔跑
[01:00.69]微微笑 小时候的梦我知道
[01:05.70]不要哭让萤火虫带着你逃跑
[01:09.45]乡间的歌谣永远的依靠
[01:12.38]回家吧 回到最初的美好
[01:41.08]不要这么容易就想放弃
[01:43.30]就像我说的
[01:44.79]追不到的梦想换个梦不就得了
[01:47.76]为自己的人生鲜艳上色
[01:49.82]先把爱涂上喜欢的颜色
[01:52.76]笑一个吧
[01:53.75]功成名就不是目的
[01:55.74]让自己快乐快乐这才叫做意义
[01:58.67]童年的纸飞机
[02:00.19]现在终于飞回我手里
[02:04.41]所谓的那快乐
[02:05.81]赤脚在田里追蜻蜓追到累了
[02:08.78]偷摘水果被蜜蜂给叮到怕了
[02:11.77]谁在偷笑呢
[02:13.28]我靠着稻草人
[02:14.53]吹着风 唱着歌 睡着了
[02:17.51]午后吉他在虫鸣中更清脆
[02:20.42]阳光洒在路上就不怕心碎
[02:23.03]珍惜一切 就算没有拥有
[02:27.65]还记得你说家是唯一的城堡
[02:31.43]随着稻香河流继续奔跑
[02:34.37]微微笑 小时候的梦我知道
[02:39.37]不要哭让萤火虫带着你逃跑
[02:43.15]乡间的歌谣永远的依靠
[02:46.04]回家吧 回到最初的美好
[02:51.08]还记得你说家是唯一的城堡
[02:54.81]随着稻香河流继续奔跑
[02:57.78]微微笑 小时候的梦我知道
[03:02.75]不要哭让萤火虫带着你逃跑
[03:06.53]乡间的歌谣永远的依靠
[03:09.48]回家吧 回到最初的美好`,
  },
  {
    id: 'song-02',
    title: '忘れてやらない',
    artist: '結束バンド',
    album: '結束バンド',
    year: 2022,
    language: '日语',
    moods: ['燃系', '轻快', '专注'],
    durationSec: 223,
    coverGradient: 'from-cyan-500 via-sky-500 to-indigo-600',
    coverUrl: '/covers/cover-02.jpg',
    aura: {
      accent: '#38bdf8',
      c1: 'rgba(56,189,248,0.44)',
      c2: 'rgba(99,102,241,0.36)',
      c3: 'rgba(236,72,153,0.26)',
    },
    audioUrl: '/audio/song-02.mp3',
    lyricsStatus: 'unreviewed',
    playCount: 46,
    note: '《孤独摇滚！》文化祭高燃曲目，含中日双语轴供校对',
    lrcRaw: `[00:00.00]作曲 : 吉岡大地
[00:01.00]作词 : ZAQ
[00:02.00]编曲 : 三井律郎
[00:21.20]ぜんぶ天気のせいでいいよ / 全部当做天气的错也可以哦
[00:23.73]この気まずさも倦怠感も / 这种隔阂感与倦怠感
[00:26.41]太陽は隠れながら知らんぷり / 太阳都藏了起来 佯装不知
[00:31.45]ガタゴト揺れる満員電車 / 哐当摇晃的满员电车
[00:34.16]すれ違うのは準急列車 / 擦肩而过的是准急列车
[00:36.71]輪郭のない雲の 表情を探してみる / 尝试寻找着那毫无轮廓的 云朵的表情
[00:41.94]「作者の気持ちを答えなさい」 / 「请回答作者的心情是怎样的？」
[00:44.70]いったいなにが 正解なんだい？ / 究竟什么才算正确答案？
[00:47.66]予定調和の シナリオ踏み抜いて / 将那预定调和的剧本踩碎
[00:52.16]青い春なんてもんは / 青涩的春天什么的
[00:57.39]僕には似合わないんだ / 实在不太适合我啊
[01:02.53]それでも知ってるから 一度しかない瞬間は / 即便如此我也知晓 那仅有一次的瞬间
[01:07.85]儚さを孕んでる / 孕育着短暂的梦
[01:13.30]絶対忘れてやらないよ / 我绝对不会忘记的
[01:15.88]いつか死ぬまで何回だって / 至死之前 我将无数次回想
[01:18.69]こんなこともあったって 笑ってやんのさ / 原来也有这样的事啊 露出笑容
[01:26.28]狭い教室 真空状態 / 狭窄教室 真空状态
[01:28.91]少年たちは青春全開 / 少年们青春洋溢
[01:31.52]キリトリ線で区切れた僕の世界 / 我的世界由切割线划分出来
[01:36.76]嫌いな僕の劣等感と / 讨厌自我的劣等感
[01:39.29]他人と違う優越感と / 与众不同的优越感
[01:42.02]せめぎあう絶妙な感情 / 这两种针锋相对的奇妙情感
[01:44.57]いったい なにやってんだ / 真是 我到底在干嘛啊
[01:47.13]「わかるわかる、同じ気持ちさ」 / 「我明白我明白、我有着和你一样的情感」
[01:49.86]ホントにそう思っていますか？ / 你真的这样想吗？
[01:52.85]たじろぐ僕の気も知らないで / 明明就不知晓我这畏缩的情感
[01:57.59]誰かが始める今日は / 某人将要开始的今日
[02:02.71]僕には終わりの今日さ / 对我来说却是结束的今日
[02:07.78]繰り返す足踏みに 未来からの呼び声が / 我不停原地踏步 而来自未来的呼唤
[02:13.18]響いてる 「進めよ」と / 在我耳边回响着「前进吧」
[02:18.49]運命や奇跡なんてものは / 命运或是奇迹之类的东西
[02:21.22]きっと僕にはもったいないや / 对我来说一定很可惜吧
[02:23.86]なんとなくの一歩を 踏み出すだけさ / 只能让我迈出那小小一步而已
[02:39.41]オトナほどクサってもいなくて / 我们不像大人那么顽固
[02:42.11]コドモほど天才じゃないが / 也不像孩童那样天才
[02:44.92]僕は今 人生の中間だ / 我现在 正处于人生的中间阶段
[02:49.51]風においてかれそうで / 即便被狂风吹至快要跌倒
[02:54.96]必死に喰らいついてる / 仍然拼命地坚持着
[02:59.97]いつもの鐘の音も 窓際に積んだ埃も / 无论是那一如既往的钟声 还是窗边的灰尘
[03:05.34]教室の匂いだって / 亦或是教室内的味道
[03:10.58]絶対忘れてやらないよ / 我绝对不会忘记的
[03:13.23]いつか死ぬまで何回だって / 至死之前 我将无数次回想
[03:15.90]こんなこともあったって 笑ってやんのさ`,
  },
  {
    id: 'song-03',
    title: "This Love (Taylor's Version)",
    artist: 'Taylor Swift',
    album: "1989 (Taylor's Version)",
    year: 2022,
    language: '英语',
    moods: ['治愈', '深夜', '雨天'],
    durationSec: 250,
    coverGradient: 'from-indigo-500 via-blue-500 to-cyan-400',
    coverUrl: '/covers/cover-03.jpg',
    aura: {
      accent: '#60a5fa',
      c1: 'rgba(96,165,250,0.44)',
      c2: 'rgba(129,140,248,0.34)',
      c3: 'rgba(45,212,191,0.30)',
    },
    audioUrl: '/audio/song-03.mp3',
    lyricsStatus: 'reviewed',
    playCount: 52,
    note: '潮汐与海岸氛围抒情流行，适合雨夜或深夜沉浸聆听',
    lrcRaw: `[00:00.00]作词 : Taylor Swift
[00:01.00]作曲 : Taylor Swift
[00:27.55]Clear blue water / 湛蓝的海水
[00:31.02]High tide came and brought you in / 潮水涌进 伴随你的到来
[00:35.45]And I could go on and on, on and on and I will / 我将会陪你继续走下去
[00:40.84]Skies grew darker / 天空逐渐昏暗
[00:44.27]Currents swept you out again / 你也被浪潮带走
[00:48.87]And you were just gone and gone, gone and gone / 你就这样离开我 不在我身旁
[00:53.78]In silent screams in wildest dreams / 无声的呐喊 不切实际的幻想
[01:00.01]I never dreamed of this / 我都不曾预料
[01:07.26]This love is good, this love is bad / 曾美好幸福过 一筹莫展过
[01:10.51]This love is alive back from the dead, oh-oh, oh / 这份爱 再次涌上心头
[01:14.77]These hands had to let it go free, and / 那双曾不忍松开的手
[01:17.86]This love came back to me, oh / 与这份爱 都重回我身边
[01:23.64]Oh, oh
[01:34.20]Tossing, turning / 辗转反侧
[01:37.49]Struggled through the night with someone new / 与他人相伴的夜晚 再怎样也都是煎熬
[01:42.21]Baby I could go on and on, on and on / 但亲爱的 我会坚持走下去
[01:47.45]Lantern, burning / 烛光摇曳
[01:50.85]Flickered in my mind for only you / 深夜中 唯独为你而闪烁
[01:55.61]But you were still gone, gone, gone / 但你已不在我身旁
[02:00.54]In losing grip, on sinking ships / 在那艘沉船中 我惊慌失措
[02:06.81]You showed up just in time / 但幸好你及时出现
[02:13.80]This love is good, this love is bad / 曾美好幸福过 一筹莫展过
[02:17.19]This love is alive back from the dead, oh-oh, oh / 这份爱 再次涌上心头
[02:21.39]These hands had to let it go free, and / 那双曾不忍松开的手
[02:24.54]This love came back to me, oh-oh, oh / 与这份爱 都重回我身边
[02:27.99]This love left a permanent mark / 这份爱留下的回忆 永远都不会磨灭
[02:30.40]This love is glowing in the dark, oh-oh, oh / 这份爱在黑暗中闪烁
[02:34.66]These hands had to let it go free, and / 那双曾不忍松开的手
[02:37.92]This love came back to me, oh-oh, oh / 与这份爱 都重回我身边
[02:40.49](This love, this love, this love, this love, oh) / (这份爱 这份爱 这份爱 这份爱)
[02:43.88](This love, this love, this love, this love, oh) / (这份爱 这份爱 这份爱 这份爱)
[02:47.36](This love, this love, this love, this love, oh) / (这份爱 这份爱 这份爱 这份爱)
[02:50.61](This love, this love, this love, this love, oh) / (这份爱 这份爱 这份爱 这份爱)
[02:54.44]Your kiss my cheek / 你亲吻我的脸颊
[02:57.96]I watched you leave / 我注视着你离去
[03:01.22]Your smile, my ghost / 而你的笑容犹在心头
[03:04.59]I fell to my knees / 我祈求你不要离开
[03:07.66]When you're young, you just run / 曾经懵懂的你 选择避而远之
[03:10.61]But you come back to what you need / 但你会回来 找寻这不可或缺的爱
[03:20.41]This love is good, this love is bad / 曾美好幸福过 一筹莫展过
[03:23.82]This love is alive back from the dead, oh-oh, oh / 这份爱 再次涌上心头
[03:27.94]These hands had to let it go free, and / 那双曾不忍松开的手
[03:31.23]This love came back to me, oh-oh, oh / 与这份爱 都重回我身边
[03:33.94](This love) This love left a permanent mark / (这份爱) 这份爱留下的回忆 永远都不会磨灭
[03:37.13](This love) This love is glowing in the dark, oh-oh, oh / (这份爱) 这份爱在黑暗中闪烁
[03:40.65](This love) These hands had to let it go free, and / (这份爱) 那双曾不忍松开的手
[03:44.00](This love) This love came back to me, oh-oh, oh / (这份爱) 与这份爱 都重回我身边
[03:47.20](This love, this love, this love, this love, oh) / (这份爱 这份爱 这份爱 这份爱)
[03:50.52](This love, this love, this love, this love, oh) / (这份爱 这份爱 这份爱 这份爱)
[03:53.98](This love, this love, this love, this love) / (这份爱 这份爱 这份爱 这份爱)
[03:57.09]This love, this love came back to me, oh-oh, oh`,
  },
  {
    id: 'song-04',
    title: '大笨钟',
    artist: '周杰伦',
    album: '十二新作',
    year: 2012,
    language: '国语',
    moods: ['怀旧', '轻快', '雨天'],
    durationSec: 243,
    coverGradient: 'from-rose-500 via-amber-500 to-orange-500',
    coverUrl: '/covers/cover-04.jpg',
    aura: {
      accent: '#f97316',
      c1: 'rgba(249,115,22,0.42)',
      c2: 'rgba(244,63,94,0.34)',
      c3: 'rgba(245,158,11,0.30)',
    },
    audioUrl: '/audio/song-04.mp3',
    lyricsStatus: 'reviewed',
    playCount: 41,
    note: '伦敦街角钟声与轻快 R&B 旋律，带一点俏皮的想念',
    lrcRaw: `[00:00.00]大笨钟 - 周杰伦 (Jay Chou)
[00:05.42]词：周杰伦
[00:10.84]曲：周杰伦
[00:16.27]编曲：黄雨勋
[00:21.69]制作人：周杰伦
[00:27.12]你说我比大笨钟还笨要怎么比
[00:30.12]吵架我太安静钟至少还有声音
[00:33.24]要我离开我早就打包好行李
[00:36.55]喝完这杯咖啡我就走答应你
[00:39.79]过这么久怎么还没叫我还你DVD
[00:43.16]再不打给我我就不打算追回你
[00:46.28]我走在你喜欢的电影场景里
[00:49.27]你却不在我想要的场景里
[00:53.08]耍什么嘴硬 耍 耍什么嘴硬
[00:55.95]有什么毛病 有 有什么毛病
[00:59.32]我很大器 我没你小气
[01:02.44]我会原谅你 你仔细听
[01:05.84]我从未爱过你 怎么会想念你
[01:12.20]发什么神经 有理说不清
[01:15.51]只是脑袋还不清醒
[01:18.69]其实还爱着你 其实还想着你 Yeah
[01:27.68]请你别太得意
[01:44.85]你说我比大笨钟还笨要怎么比
[01:47.92]吵架我太安静钟至少还有声音
[01:51.16]要我离开我早就打包好行李
[01:54.47]喝完这杯咖啡我就走答应你
[01:57.71]过这么久怎么还没叫我还你DVD
[02:00.89]再不打给我我就不打算追回你
[02:04.20]我走在你喜欢的电影场景里
[02:07.44]你却不在我想要的场景里
[02:10.69]耍什么嘴硬 耍 耍什么嘴硬
[02:13.68]有什么毛病 有 有什么毛病
[02:17.12]我很大器 我没你小气
[02:20.36]我会原谅你 你仔细听
[02:23.67]我从未爱过你 怎么会想念你
[02:30.10]发什么神经 有理说不清
[02:33.34]只是脑袋还不清醒
[02:36.71]其实还爱着你 其实还想着你 Yeah
[02:46.65]请你别太得意
[02:59.63]Ooh wah Ooh wah Baby
[03:02.57]我从未爱过你 怎么会想念你 Yeah
[03:12.32]只是脑袋还不清醒
[03:15.55]其实还爱着你 其实还想着你 Yeah
[03:25.32]请你别太得意`,
  },
  {
    id: 'song-05',
    title: '风恋歌',
    artist: '恋恋故人难 / 芝麻Mochi',
    album: '风恋歌',
    year: 2023,
    language: '日语',
    moods: ['深夜', '治愈', '专注'],
    durationSec: 328,
    coverGradient: 'from-violet-600 via-purple-500 to-rose-400',
    coverUrl: '/covers/cover-05.jpg',
    aura: {
      accent: '#a855f7',
      c1: 'rgba(168,85,247,0.44)',
      c2: 'rgba(244,63,94,0.32)',
      c3: 'rgba(99,102,241,0.34)',
    },
    audioUrl: '/audio/song-05.mp3',
    lyricsStatus: 'unreviewed',
    playCount: 35,
    note: '秋风与街角思念抒情翻唱，适合深夜循环与双语时间轴复核',
    lrcRaw: `[00:00.00]作词 : 藤原隆之/颀鞍
[00:00.98]作曲 : 铃木航海
[00:01.95]编曲 : 遠藤直弥
[00:02.93]日文作詞：藤原隆之
[00:04.34]编曲：远藤直弥
[00:27.27]いつかの街角で 君とすれ違った時 / 曾经的某个街角 与你擦肩而过
[00:39.27]気付かぬふりをした 理由さえもわからずに / 为什么 目光交错的瞬间却装作视而不见
[00:51.96]木枯らし吹く道を俯きながら呟く / 低头走过孤独的街 喃喃自语同谁言
[01:04.53]ぽつりと漏れた言葉は 届くことなく消えてった / 不经意间脱口的思念 永远到不了你耳边
[01:17.24]街路樹 落ち葉が溢れる / 秋风凋零了落叶 诉说着时光变迁
[01:22.47]でも私の季節は変わらないままで / 但我的心却依然驻留这个季节 未曾改变
[01:34.53]教えてよ この風の行方 / 谁能告诉我 这风吹往何方
[01:40.38]あなたの想いは誰に向け吹くの / 你的思念 又吹向了谁身旁
[01:47.33]頬を伝い流れる涙が乾かないのは / 泪水无声流淌 浸湿我脸庞
[01:55.66]そんな全て包む 愛を待っているから / 只为等待你无尽的爱与温柔
[02:17.47]道行く足並みが忙しなくなるこの頃 / 行人匆匆 脚步渐缓
[02:29.85]あなたは今頃何処で 誰の手を取り歩いてるの / 此刻的你身在何方 手中牵着谁的依恋
[02:42.42]景色は色を変えるけど / 眼中的景色早已不似往昔
[02:47.66]今も私の想いは変わらないままで / 但我的心 却思念依然
[02:59.80]教えてよ この恋の行方 / 谁能告诉我 这爱去往何方
[03:05.63]あなたを探して どこまでも往くの / 寻寻觅觅 哪里才是终点
[03:12.53]胸の奥に灯った炎が揺らがないのは / 心中爱恋的火焰不曾动摇
[03:20.89]今日も吹き止まない 風を待っているから / 只为等待这不止的风来将它纠缠
[03:31.69]あと何回この季節を 乗り越えられたのなら / 如果时光轮转 再次回到这个季节
[03:44.21]あなたに伝えられるだろう / 我会走到你面前
[03:50.45]愛しさと切なさのその全てを / 告诉你这份情所有的爱与伤
[04:00.44]教えてよ この恋の行方 / 谁能告诉我 这爱去往何方
[04:05.66]あなたにまた会えたのなら / 如果还能再次遇见
[04:12.49]いつか夢に見た形じゃなくても どうか近くにいさせて / 即使不是梦中的模样 我心也甘愿
[04:25.24]教えてよ この風の行方 / 谁能告诉我风吹向了何方
[04:30.68]あなたの想いは誰に向け吹くの / 你的思念 又吹向了谁身旁
[04:37.80]頬を伝い流れる涙が乾かないのは / 泪水无声流淌 浸湿我脸庞
[04:46.19]そんな全て包む 愛を待っているから
[05:21.00]混音：Evalia
[05:21.87]母带：Evalia
[05:22.62]企划/出品：三糙文化/Negia Entertainment Inc.`,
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
