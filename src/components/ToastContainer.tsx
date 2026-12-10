import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useEffect } from 'react';
import { useMusicStore } from '../store/useMusicStore';
import type { ToastItem } from '../types/music';

function ToastRow({ toast }: { toast: ToastItem }) {
  const dismissToast = useMusicStore((s) => s.dismissToast);

  useEffect(() => {
    const timer = setTimeout(() => {
      dismissToast(toast.id);
    }, 3600);
    return () => clearTimeout(timer);
  }, [toast.id, dismissToast]);

  const styleMap: Record<ToastItem['type'], string> = {
    info: 'border-black/10 bg-white/85 text-slate-900 dark:border-white/15 dark:bg-[#1a1c28]/85 dark:text-slate-100',
    success: 'border-emerald-500/40 bg-emerald-950/85 text-emerald-100',
    warning: 'border-amber-500/40 bg-amber-950/85 text-amber-100',
    error: 'border-rose-500/40 bg-rose-950/85 text-rose-100',
  };

  const IconMap = {
    info: Info,
    success: CheckCircle2,
    warning: AlertTriangle,
    error: XCircle,
  };
  const Icon = IconMap[toast.type];

  return (
    <div
      role="status"
      className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-xl backdrop-blur-2xl ${styleMap[toast.type]}`}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="flex-1">{toast.message}</span>
      <button
        type="button"
        onClick={() => dismissToast(toast.id)}
        aria-label="关闭通知"
        className="rounded p-0.5 opacity-70 hover:opacity-100"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function ToastContainer() {
  const toasts = useMusicStore((s) => s.toasts);
  if (toasts.length === 0) return null;

  return (
    <div className="fixed right-4 top-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
      {toasts.map((t) => (
        <ToastRow key={t.id} toast={t} />
      ))}
    </div>
  );
}
