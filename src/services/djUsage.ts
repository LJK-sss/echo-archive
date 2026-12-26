import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { today } from './intelligence';

const zero = { exact: 0, semantic: 0, cloud: 0, local: 0, fallback: 0, corrected: 0 };
type Outcome = keyof typeof zero;
export const useDjUsage = create(
  persist(() => ({ day: '', ...zero }), { name: 'echo-dj-counts-v1' }),
);
export function countDj(outcome: Outcome) {
  const day = today();
  const prev = useDjUsage.getState();
  const counts = prev.day === day ? prev : zero;
  useDjUsage.setState({ ...counts, day, [outcome]: counts[outcome] + 1 });
}
export function summary(s: ReturnType<typeof useDjUsage.getState>) {
  const counts = s.day === today() ? s : zero;
  const hits = counts.exact + counts.semantic;
  const total = hits + counts.cloud + counts.local + counts.fallback;
  return {
    ...counts,
    hits,
    total,
    rate: total ? Math.round((100 * hits) / total) + '%' : '—',
  };
}
