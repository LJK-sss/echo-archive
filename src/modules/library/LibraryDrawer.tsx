import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { IconButton } from '../IconButton';
export function LibraryDrawer({
  title,
  close,
  reset,
  action,
  children,
}: {
  title: string;
  close: () => void;
  reset: () => void;
  action: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(event) => {
        if (event.target === ref.current) close();
      }}
      aria-label={title}
      className="glass-modal m-0 ml-auto h-dvh max-h-none w-[min(26rem,96vw)] text-inherit backdrop:bg-black/50"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between border-b border-slate-400/20 p-5">
          <h2 className="text-lg font-bold">{title}</h2>
          <IconButton icon={X} label="关闭面板" onClick={close} />
        </header>
        <div className="flex-1 space-y-6 overflow-auto p-5 text-sm">{children}</div>
        <footer className="flex justify-between border-t border-slate-400/20 p-5 text-sm">
          <button onClick={reset}>恢复默认</button>
          <button
            className="accent-btn rounded-full px-6 py-2 text-white"
            onClick={close}
          >
            {action}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
