import { SlidersHorizontal } from 'lucide-react';
import { useMusicStore } from '../../store/useMusicStore';

export function AlignLabPanel() {
  const showToast = useMusicStore((s) => s.showToast);

  return (
    <section className="space-y-4">
      <div className="glass-panel rounded-3xl p-6 sm:p-8">
        <div className="accent-soft-bg accent-text mb-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>成员 A 选做提高项（Stretch Goal）· 自动对轴实验室</span>
        </div>
        <h2 className="text-2xl font-extrabold tracking-tight">
          本地音频与歌词自动对齐实验室
        </h2>
        <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
          独立预留入口，与成员 B 的纯前端《歌词工作台弹窗》完全解耦。主线功能验收完毕后，可在此接入本地对齐模型联调与原始/校准歌词对比。
        </p>
        <div className="mt-4">
          <button
            type="button"
            onClick={() =>
              showToast('info', '自动对轴实验室（选做提高项）入口已预挂载就绪')
            }
            className="accent-btn rounded-full px-5 py-2 text-xs font-semibold text-white"
          >
            测试选做入口连通性
          </button>
        </div>
      </div>
    </section>
  );
}
