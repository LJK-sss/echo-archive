import { Sparkles } from 'lucide-react';
import { useMusicStore } from '../../store/useMusicStore';

export function AiDjPanel() {
  const songs = useMusicStore((s) => s.songs);
  const showToast = useMusicStore((s) => s.showToast);

  return (
    <section className="space-y-4">
      <div className="glass-panel rounded-3xl p-6 sm:p-8">
        <div className="accent-soft-bg accent-text mb-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
          <Sparkles className="h-3.5 w-3.5" />
          <span>成员 A 模块占位 · AI 智能场景点歌台</span>
        </div>
        <h2 className="text-2xl font-extrabold tracking-tight">发现 / AI 场景点歌</h2>
        <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
          当前共享曲库共 {songs.length} 首曲目。此处后续将由成员 A 填充场景胶囊、自然语言意图解析与一键推入队列功能。
        </p>
        <div className="mt-4">
          <button
            type="button"
            onClick={() => showToast('info', 'AI 点歌台占位交互正常，全局 Toast 收口已连通')}
            className="accent-btn rounded-full px-5 py-2 text-xs font-semibold text-white"
          >
            测试全局 Toast 提示
          </button>
        </div>
      </div>
    </section>
  );
}
