import { create } from 'zustand';
import { persist } from 'zustand/middleware';
type Settings = {
  cloud?: boolean;
  catalog?: boolean;
  experiment?: boolean;
  limit: number;
  day: string;
  used: number;
  semantic: boolean;
};
export const useAI = create(
  persist<Settings>(() => ({ limit: 100, day: '', used: 0, semantic: true }), {
    name: 'echo-ai-settings-v1',
  }),
);
export const today = () => new Date().toDateString();
export const disclosure =
  '启用自动云端分析？陌生请求仅发送点歌描述。新导入、更新歌词及主动重新分析的歌曲可能发送歌名、最多 600 字符歌词和特征摘要，不上传音频。按用量计费，默认每天最多 100 次。取消后仅使用本地，可在设置中更改。';
export function authorize() {
  if (useAI.getState().cloud === undefined)
    useAI.setState({ cloud: confirm(disclosure) });
  return useAI.getState().cloud === true;
}
export function reserve() {
  const s = useAI.getState(),
    day = today(),
    used = s.day === day ? s.used : 0;
  if (!s.cloud || used >= s.limit) throw Error('本地模式或已达每日上限');
  useAI.setState({ day, used: used + 1 });
}

// 同一浏览器的其他标签页调整授权或额度时同步。
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key === 'echo-ai-settings-v1' || e.key === null) void useAI.persist.rehydrate();
  });

export async function requestAI(
  url: '/api/dj' | '/api/mood' | '/api/organize',
  options: RequestInit,
) {
  const send = (code: string | null) =>
    fetch(url, {
      ...options,
      headers: { ...options.headers, ...(code ? { 'x-echo-team': code } : {}) },
    });
  const key = 'echo-team-session';
  const existing = sessionStorage.getItem(key);
  const response = await send(existing);
  if (response.status !== 401) return response;
  sessionStorage.removeItem(key);
  if (accessDenied) return response;
  const code = prompt(
    '请输入团队体验码（不是模型 API Key），仅本标签页保存。取消后使用本地模式。',
  )?.trim();
  if (!code || code.startsWith('sk-')) {
    accessDenied = true;
    useAI.setState({ cloud: false });
    return response;
  }
  const retry = await send(code);
  if (retry.status === 401) {
    accessDenied = true;
    useAI.setState({ cloud: false });
    alert('体验码无效，已切换为本地模式。');
  } else sessionStorage.setItem(key, code);
  return retry;
}
let accessDenied = false;
useAI.subscribe((s, old) => {
  if (s.cloud && !old.cloud) accessDenied = false;
});
