import { lazy, Suspense, useEffect, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { ToastContainer } from './components/ToastContainer';
import { STYLE_PRESETS } from './data/mockSongs';
import { AiDjPanel } from './modules/ai-dj/AiDjPanel';

import { LibraryView } from './modules/library/LibraryView';
import { LyricsModal } from './modules/lyrics/LyricsModal';
import { GlobalPlayer } from './modules/player/GlobalPlayer';
import { NowPlayingOverlay } from './modules/player/NowPlayingOverlay';

import { useMusicStore } from './store/useMusicStore';

function LoadError() {
  return (
    <div role="alert" className="glass-panel rounded-xl p-5">
      页面加载失败，请检查网络。
      <button className="accent-text p-2" onClick={() => location.reload()}>
        刷新页面
      </button>
    </div>
  );
}
const AlignLabPanel = lazy(() =>
  import('./modules/align-lab/AlignLabPanel')
    .then((m) => ({ default: m.AlignLabPanel }))
    .catch(() => ({ default: LoadError })),
);
const StatsDashboard = lazy(() =>
  import('./modules/stats/StatsDashboard')
    .then((m) => ({ default: m.StatsDashboard }))
    .catch(() => ({ default: LoadError })),
);
function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default function App() {
  const theme = useMusicStore((s) => s.theme);
  const stylePreset = useMusicStore((s) => s.stylePreset);
  const activeTab = useMusicStore((s) => s.activeTab);
  const currentSong = useMusicStore((s) => s.currentSong);

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');

    const preset =
      STYLE_PRESETS.find((item) => item.id === stylePreset) ?? STYLE_PRESETS[0];
    const aura =
      preset.id === 'auto' ? (currentSong?.aura ?? STYLE_PRESETS[1].aura!) : preset.aura!;

    root.style.setProperty('--accent', aura.accent);
    root.style.setProperty('--accent-soft', hexToRgba(aura.accent, 0.16));
    root.style.setProperty('--accent-glow', hexToRgba(aura.accent, 0.34));
    root.style.setProperty('--aura-1', aura.c1);
    root.style.setProperty('--aura-2', aura.c2);
    root.style.setProperty('--aura-3', aura.c3);
  }, [theme, stylePreset, currentSong]);

  return (
    <div className="h-screen w-screen overflow-hidden">
      {/* 底层动态氛围光斑画布 */}
      <div
        id="ambientBackdrop"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div
          className="aura-orb absolute -left-24 -top-24 h-[520px] w-[520px] rounded-full blur-[110px]"
          style={{
            background: 'radial-gradient(circle, var(--aura-1) 0%, transparent 70%)',
          }}
        />
        <div
          className="aura-orb absolute right-[-100px] top-[15%] h-[560px] w-[560px] rounded-full blur-[120px]"
          style={{
            background: 'radial-gradient(circle, var(--aura-2) 0%, transparent 70%)',
          }}
        />
        <div
          className="aura-orb absolute bottom-[-140px] left-[32%] h-[540px] w-[540px] rounded-full blur-[120px]"
          style={{
            background: 'radial-gradient(circle, var(--aura-3) 0%, transparent 70%)',
          }}
        />
      </div>

      {/* 全局播放器保持挂载，统计与对轴按需加载 */}
      <div className="flex h-screen w-screen overflow-hidden">
        <Sidebar
          mobileOpen={mobileSidebarOpen}
          onOpenMobile={() => setMobileSidebarOpen(true)}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />

        <div className="relative flex-1 overflow-y-auto pt-12 md:pt-0">
          <main className="mx-auto max-w-6xl px-4 pb-40 pt-6 sm:px-8 md:pb-32 sm:pt-8">
            {activeTab === 'library' && <LibraryView />}
            {activeTab === 'ai-dj' && <AiDjPanel />}
            <Suspense
              fallback={
                <p role="status" className="p-4 text-sm opacity-75">
                  正在加载页面…
                </p>
              }
            >
              {activeTab === 'stats' && <StatsDashboard />}
              {activeTab === 'align-lab' && <AlignLabPanel />}
            </Suspense>
          </main>
        </div>
      </div>

      <GlobalPlayer />
      <NowPlayingOverlay />
      <LyricsModal />
      <ToastContainer />
    </div>
  );
}
