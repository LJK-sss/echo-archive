import { AlertTriangle, Pin, RotateCcw, X } from 'lucide-react';
import { formatLrcTime } from '../../utils/lrc';
import { describeAlignIssue, getBlockIssueSeverity } from './alignEngine';
import type { TimelineBlock } from './types';

export interface LrcPreviewPanelProps {
  blocks: TimelineBlock[];
  activeBlockIndex: number;
  onAuditionAt: (targetSec: number) => void;
  onToggleBlockExcluded?: (blockId: string) => void;
  canLockAnchor?: boolean;
  anchorLockBlockId?: string | null;
  lockedBlockIds?: Set<string>;
  lockedLineNumber?: number | null;
  onToggleAnchorLock?: (blockId: string) => void;
}

export function LrcPreviewPanel({
  blocks,
  activeBlockIndex,
  onAuditionAt,
  onToggleBlockExcluded,
  canLockAnchor = false,
  anchorLockBlockId = null,
  lockedBlockIds,
  lockedLineNumber = null,
  onToggleAnchorLock,
}: LrcPreviewPanelProps) {
  const activeBlockId =
    activeBlockIndex >= 0 ? (blocks[activeBlockIndex]?.id ?? null) : null;
  const activeCount = blocks.filter((b) => !b.excluded).length;
  const excludedCount = blocks.length - activeCount;

  return (
    <div className="glass-panel rounded-3xl p-4">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-2 dark:border-white/10">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">
            实时标准 LRC 预览（随轨道拖拽同步刷新）
          </h3>
          <span className="accent-soft-bg accent-text rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
            共 {activeCount} 句
          </span>
          {excludedCount > 0 && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              已去除 {excludedCount} 句
            </span>
          )}
          {canLockAnchor && lockedLineNumber !== null && (
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
              <Pin className="h-2.5 w-2.5" />
              <span>已锁定至第 {lockedLineNumber} 句</span>
            </span>
          )}
        </div>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          点击任意预览行可跳转试听{canLockAnchor ? '，图钉可锁定锚点' : ''}，右侧 ×
          可去除或还原
        </span>
      </div>

      <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
        {blocks.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">
            暂无可导出的 LRC 时间轴内容
          </div>
        ) : (
          blocks.map((block) => {
            const isExcluded = Boolean(block.excluded);
            const isActive =
              !isExcluded && activeBlockId !== null && block.id === activeBlockId;
            const isAnchorPinRow =
              canLockAnchor && !isExcluded && anchorLockBlockId === block.id;
            const isLockedRange =
              canLockAnchor && !isExcluded && Boolean(lockedBlockIds?.has(block.id));
            const issueSeverity = isExcluded
              ? 'none'
              : getBlockIssueSeverity(block.issues);
            const issueLabels = isExcluded
              ? []
              : (block.issues ?? []).map((code) => describeAlignIssue(code).label);
            const excludedReasonText =
              block.excludedReason ||
              '该句已被手动去除，不参与自动对轴、保存与导出（点击右侧还原）';
            const rowTitle = isExcluded
              ? `[已去除] ${excludedReasonText}`
              : `[${formatLrcTime(block.beginSec)}] ${block.text}（点击跳转试听）`;

            return (
              <div
                key={block.id}
                title={rowTitle}
                className={`group relative flex items-center gap-1 rounded-xl pr-1.5 transition ${
                  isExcluded
                    ? 'bg-slate-900/[0.04] opacity-45 hover:opacity-75 dark:bg-black/30'
                    : isActive
                      ? 'accent-soft-bg font-semibold ring-1 ring-inset ring-rose-400/40'
                      : issueSeverity === 'error'
                        ? 'bg-red-500/10 hover:bg-red-500/15'
                        : issueSeverity === 'warning'
                          ? 'bg-amber-500/10 hover:bg-amber-500/15'
                          : isLockedRange
                            ? 'border-l-2 border-indigo-400/70 bg-indigo-500/[0.06] hover:bg-indigo-500/[0.12]'
                            : 'hover:bg-slate-900/5 dark:hover:bg-white/10'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onAuditionAt(block.beginSec)}
                  title={rowTitle}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                >
                  <span
                    className={`shrink-0 tabular-nums text-[11px] ${
                      isExcluded
                        ? 'text-slate-500 line-through decoration-black/80 decoration-[1.5px] dark:text-slate-500'
                        : isActive
                          ? 'accent-text font-bold'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    [{formatLrcTime(block.beginSec)}]
                  </span>
                  <span
                    className={`min-w-0 flex-1 truncate ${
                      isExcluded
                        ? 'text-slate-500 line-through decoration-black/85 decoration-[1.5px] dark:text-slate-400'
                        : 'text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {block.strippedPrefix && (
                      <span
                        title={`已预处理去除前缀「${block.strippedPrefix}」（轨道、自动对轴与导出均仅保留正文）`}
                        className="mr-1 text-slate-500 opacity-45 line-through decoration-black/85 decoration-[1.5px] dark:text-slate-400"
                      >
                        {block.strippedPrefix}
                      </span>
                    )}
                    {block.text}
                  </span>
                  {isExcluded && (
                    <span
                      title={excludedReasonText}
                      className="shrink-0 rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300"
                    >
                      已去除
                    </span>
                  )}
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
                  <span className="shrink-0 tabular-nums text-[10px] text-slate-400">
                    {(block.endSec - block.beginSec).toFixed(2)}s
                  </span>
                </button>

                {canLockAnchor && !isExcluded && onToggleAnchorLock && (
                  <button
                    type="button"
                    aria-pressed={isAnchorPinRow}
                    onClick={() => onToggleAnchorLock(block.id)}
                    aria-label={
                      isAnchorPinRow
                        ? `取消锚点锁定：${block.text}`
                        : `锁定锚点至此句：${block.text}`
                    }
                    title={
                      isAnchorPinRow
                        ? `已锁定至此句（第 1～${lockedLineNumber ?? ''} 句保持原时间戳），再次点击取消锁定`
                        : isLockedRange
                          ? '位于已锁定区间，点击将锁定点移至此句'
                          : '锁定到此句（含本句及之前全部不许改，仅重跑后续歌词）'
                    }
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                      isAnchorPinRow
                        ? 'bg-indigo-500/20 text-indigo-700 hover:bg-indigo-500/30 dark:text-indigo-200'
                        : isLockedRange
                          ? 'text-indigo-500/80 hover:bg-indigo-500/15 hover:text-indigo-600 dark:text-indigo-300/80'
                          : 'text-slate-400 opacity-45 hover:bg-indigo-500/15 hover:text-indigo-600 group-hover:opacity-100 dark:text-slate-400 dark:hover:bg-indigo-500/20 dark:hover:text-indigo-300'
                    }`}
                  >
                    <Pin className="h-3.5 w-3.5" />
                  </button>
                )}

                {onToggleBlockExcluded && (
                  <button
                    type="button"
                    onClick={() => onToggleBlockExcluded(block.id)}
                    aria-label={
                      isExcluded
                        ? `还原预览行歌词：${block.text}`
                        : `去除预览行歌词：${block.text}`
                    }
                    title={
                      isExcluded
                        ? `还原该句（${excludedReasonText}）`
                        : '去除该句（同步去除上方轨道对应歌词，可随时还原）'
                    }
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
                      isExcluded
                        ? 'bg-emerald-500/20 text-emerald-700 hover:bg-emerald-500/30 dark:text-emerald-300'
                        : 'text-slate-400 opacity-70 hover:bg-rose-500/15 hover:text-rose-600 group-hover:opacity-100 dark:text-slate-400 dark:hover:bg-rose-500/20 dark:hover:text-rose-300'
                    }`}
                  >
                    {isExcluded ? (
                      <RotateCcw className="h-3.5 w-3.5" />
                    ) : (
                      <X className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
