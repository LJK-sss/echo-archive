import { AlertTriangle } from 'lucide-react';
import { formatLrcTime } from '../../utils/lrc';
import { describeAlignIssue, getBlockIssueSeverity } from './alignEngine';
import type { TimelineBlock } from './types';

export interface LrcPreviewPanelProps {
  blocks: TimelineBlock[];
  activeBlockIndex: number;
  onAuditionAt: (targetSec: number) => void;
}

export function LrcPreviewPanel({
  blocks,
  activeBlockIndex,
  onAuditionAt,
}: LrcPreviewPanelProps) {
  return (
    <div className="glass-panel rounded-3xl p-4">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-2 dark:border-white/10">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">
            实时标准 LRC 预览（随轨道拖拽同步刷新）
          </h3>
          <span className="accent-soft-bg accent-text rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
            共 {blocks.length} 句
          </span>
        </div>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          点击任意预览行可立即跳转试听
        </span>
      </div>

      <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
        {blocks.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">
            暂无可导出的 LRC 时间轴内容
          </div>
        ) : (
          blocks.map((block, idx) => {
            const isActive = idx === activeBlockIndex;
            const issueSeverity = getBlockIssueSeverity(block.issues);
            const issueLabels = (block.issues ?? []).map(
              (code) => describeAlignIssue(code).label,
            );
            return (
              <button
                key={block.id}
                type="button"
                onClick={() => onAuditionAt(block.beginSec)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
                  isActive
                    ? 'accent-soft-bg font-semibold ring-1 ring-inset ring-rose-400/40'
                    : issueSeverity === 'error'
                      ? 'bg-red-500/10 hover:bg-red-500/15'
                      : issueSeverity === 'warning'
                        ? 'bg-amber-500/10 hover:bg-amber-500/15'
                        : 'hover:bg-slate-900/5 dark:hover:bg-white/10'
                }`}
              >
                <span
                  className={`shrink-0 font-mono text-[11px] ${
                    isActive
                      ? 'accent-text font-bold'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  [{formatLrcTime(block.beginSec)}]
                </span>
                <span className="min-w-0 flex-1 truncate text-slate-800 dark:text-slate-100">
                  {block.text}
                </span>
                {issueLabels.length > 0 && (
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                      issueSeverity === 'error'
                        ? 'bg-red-500/20 text-red-700 dark:text-red-300'
                        : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    <AlertTriangle className="h-2.5 w-2.5" />
                    <span>{issueLabels.join(' / ')}</span>
                  </span>
                )}
                <span className="shrink-0 font-mono text-[10px] text-slate-400">
                  {(block.endSec - block.beginSec).toFixed(2)}s
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
