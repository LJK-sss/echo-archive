import { MOCK_SONGS } from '../data/mockSongs';
import type { AiParsedIntent, Song } from '../types/music';
import { matchSongsByIntent, parseSceneIntentLocal } from '../utils/aiMatcher';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Mock 曲库获取接口（预留异步网络抽象层）
 */
export async function fetchSongs(): Promise<Song[]> {
  await delay(80);
  return MOCK_SONGS;
}

/**
 * AI 智能点歌解析接口：
 * 默认使用本地标签引擎，显式授权增强后可调用配置的接口。
 */
export async function requestAiPlaylist(
  prompt: string,
  allSongs: Song[],
  enhance = false,
): Promise<{ intent: AiParsedIntent; recommendedSongs: Song[] }> {
  const apiUrl = import.meta.env.VITE_AI_API_URL as string | undefined;

  if (enhance && apiUrl && apiUrl.trim()) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.ok) {
        const data = (await response.json()) as Partial<AiParsedIntent>;
        const intent: AiParsedIntent = {
          rawPrompt: prompt,
          matchedLanguages: data.matchedLanguages ?? [],
          matchedMoods: data.matchedMoods ?? [],
          keywords: data.keywords ?? [],
          reason: data.reason ?? '已通过远端智能接口解析点歌意图。',
          mode: 'api',
        };
        return {
          intent,
          recommendedSongs: matchSongsByIntent(allSongs, intent),
        };
      }
    } catch {
      // 网络异常或超时静默降级，确保答辩与离线场景稳定可用
    }
  }

  await delay(260);
  const localIntent = parseSceneIntentLocal(prompt);
  return {
    intent: localIntent,
    recommendedSongs: matchSongsByIntent(allSongs, localIntent),
  };
}

/**
 * Mock 歌词复核保存异步确认（实际持久化由 Zustand persist 写入 localStorage）
 */
export async function persistLyricsPatch(
  songId: string,
  lrcRaw: string,
): Promise<{ songId: string; lrcRaw: string; savedAt: string }> {
  await delay(60);
  return {
    songId,
    lrcRaw,
    savedAt: new Date().toISOString(),
  };
}
