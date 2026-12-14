import type { LucideIcon } from 'lucide-react';

interface Props {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}

export function IconButton({ icon: Icon, label, onClick, disabled, danger }: Props) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition focus-visible:outline-2 disabled:opacity-40 ${danger ? 'hover:bg-red-500/15 hover:text-red-500' : 'hover:bg-slate-400/20'}`}
    >
      <Icon size={17} aria-hidden="true" />
    </button>
  );
}
