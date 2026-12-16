import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Song } from '../../types/music';
type Group = [string, Song[]];
export function WindowList({
  groups,
  grouped,
  children,
}: {
  groups: Group[];
  grouped: boolean;
  children: (name: string, tracks: Song[], visible: Song[], header: boolean) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [range, set] = useState({ start: 0, end: 40, height: 60 });
  const total = groups.reduce((n, [, songs]) => n + songs.length + Number(grouped), 0);
  const active = total > 80;
  useLayoutEffect(() => {
    if (!active) return;
    const el = ref.current!,
      parent = el.closest('main')!.parentElement!;
    let frame = 0;
    function measure() {
      const h = matchMedia('(min-width: 1280px)').matches ? 60 : 112;
      const y = parent.getBoundingClientRect().top - el.getBoundingClientRect().top;
      const start = Math.min(Math.max(0, total - 1), Math.max(0, Math.floor(y / h) - 9));
      const end = Math.max(start + 1, Math.ceil((y + parent.clientHeight) / h) + 10);
      set((old) =>
        old.start === start && old.end === end && old.height === h
          ? old
          : { start, end, height: h },
      );
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(parent);
    observer.observe(el.closest('main')!);
    measure();
    parent.addEventListener('scroll', schedule);
    return () => {
      observer.disconnect();
      parent.removeEventListener('scroll', schedule);
      cancelAnimationFrame(frame);
    };
  }, [active, total]);
  let index = 0;
  const content: ReactNode[] = [];
  for (const [key, tracks] of groups) {
    const header = grouped && (!active || index >= range.start);
    if (grouped) index++;
    const next = index + tracks.length;
    if (active && index - Number(grouped) >= range.end) break;
    if (!active || next > range.start)
      content.push(
        children(
          key,
          tracks,
          active
            ? tracks.slice(
                Math.max(0, range.start - index),
                Math.max(0, range.end - index),
              )
            : tracks,
          header,
        ),
      );
    index = next;
  }
  return (
    <div
      ref={ref}
      className={active ? 'windowed' : ''}
      style={
        active
          ? {
              paddingTop: Math.min(total, range.start) * range.height,
              paddingBottom: Math.max(0, total - range.end) * range.height,
              overflowAnchor: 'none',
            }
          : {}
      }
    >
      {content}
    </div>
  );
}
