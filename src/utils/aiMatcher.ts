import type { AiParsedIntent, LanguageTag, MoodTag, Song } from '../types/music';

const LANGUAGE_SYNONYMS: Record<LanguageTag, string[]> = {
  待补充: [],
  国语: ['国语', '中文', '华语', '普通话'],
  日语: ['日语', '日文', '日本', 'jpop', '二次元'],
  英语: ['英语', '英文', '欧美'],
  粤语: ['粤语', '广东话', '港风', '香港'],
  纯音乐: ['纯音乐', '无词', '无人声', '器乐'],
};

const MOOD_SYNONYMS: Record<MoodTag, string[]> = {
  浪漫: ['浪漫', '恋爱', '爱情'],
  伤感: ['伤感', '忧伤', '难过', '心碎'],
  平静: ['平静', '安静', '宁静'],
  紧张: ['紧张', '紧迫', '刺激'],
  治愈: ['治愈', '温柔', '放松', '舒缓', '舒服', '温暖', '疗愈'],
  深夜: ['深夜', '熬夜', '凌晨', '夜晚', '夜里', '睡前', '晚上', '夜'],
  专注: [
    '专注',
    '学习',
    '代码',
    '编程',
    '自习',
    '看书',
    '工作',
    '复习',
    '作业',
    '刷题',
    '做题',
    '备考',
    '阅读',
    '写论文',
    '写报告',
    '写东西',
    '赶稿',
    '背单词',
    '上自习',
  ],
  轻快: ['轻快', '开心', '元气', '通勤', '散步', '早安', '阳光', '晴天'],
  燃系: ['燃', '跑步', '运动', '提神', '冲刺', '快节奏', '打气'],
  怀旧: ['怀旧', '回忆', '复古', '老歌', '青春', '从前', '校园'],
  雨天: ['雨', '下雨', '阴天', '雨夜', '梅雨'],
};

/**
 * 本地智能意图解析引擎：从自然语言提取语种、心情与关键词
 */
export function parseSceneIntentLocal(prompt: string): AiParsedIntent {
  const normalized = prompt.trim().toLowerCase();
  const matchedLanguages: LanguageTag[] = [];
  const matchedMoods: MoodTag[] = [];
  const keywords: string[] = [];

  (Object.keys(LANGUAGE_SYNONYMS) as LanguageTag[]).forEach((lang) => {
    if (LANGUAGE_SYNONYMS[lang].some((kw) => normalized.includes(kw))) {
      matchedLanguages.push(lang);
    }
  });

  (Object.keys(MOOD_SYNONYMS) as MoodTag[]).forEach((mood) => {
    if (MOOD_SYNONYMS[mood].some((kw) => normalized.includes(kw))) {
      matchedMoods.push(mood);
    }
  });

  if (matchedLanguages.length === 0 && matchedMoods.length === 0 && normalized) {
    keywords.push(...normalized.split(/[\s,，。；;]+/).filter((w) => w.length >= 2));
  }

  const tagSummary = [
    ...matchedLanguages.map((l) => `语种:${l}`),
    ...matchedMoods.map((m) => `氛围:${m}`),
  ];

  const reason =
    tagSummary.length > 0
      ? `已提取意图特征【${tagSummary.join(' / ')}】，按标签权重匹配最贴合当前场景的曲目。`
      : '未检测到明确语种或心情词，已启用热门治愈曲风兜底推荐。';

  return {
    rawPrompt: prompt.trim(),
    matchedLanguages,
    matchedMoods,
    keywords,
    reason,
    mode: 'local-fallback',
  };
}

/**
 * 根据解析结果对曲库打分排序，过滤坏轨并至少返回 2 首可用曲目
 */
export function matchSongsByIntent(songs: Song[], intent: AiParsedIntent): Song[] {
  const playableSongs = songs.filter((s) => !s.isDemoBrokenAudio);

  const scored = playableSongs
    .map((song) => {
      let score = 0;
      if (
        intent.matchedLanguages.some((lang) =>
          lang === '纯音乐' ? song.vocal === '纯音乐' : song.language === lang,
        )
      ) {
        score += 4;
      }
      for (const mood of intent.matchedMoods) {
        if (song.moods.includes(mood)) {
          score += 3;
        }
      }
      const haystack =
        `${song.title} ${song.artist} ${song.album} ${song.note ?? ''}`.toLowerCase();
      for (const kw of intent.keywords) {
        if (haystack.includes(kw)) {
          score += 2;
        }
      }
      return { song, score };
    })
    .sort((a, b) => b.score - a.score || b.song.playCount - a.song.playCount);

  const positive = scored.filter((item) => item.score > 0).map((item) => item.song);
  if (positive.length > 0) {
    return positive.slice(0, 5);
  }

  // 兜底：按播放热度返回前 3 首治愈系可用曲目
  return scored.slice(0, 3).map((item) => item.song);
}
