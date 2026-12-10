import { useEffect, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { ToastContainer } from './components/ToastContainer';
import { STYLE_PRESETS } from './data/mockSongs';
import { AiDjPanel } from './modules/ai-dj/AiDjPanel';
import { AlignLabPanel } from './modules/align-lab/AlignLabPanel';
import { LibraryView } from './modules/library/LibraryView';
import { LyricsModal } from './modules/lyrics/LyricsModal';
import { GlobalPlayer } from './modules/player/GlobalPlayer';
import { NowPlayingOverlay } from './modules/player/NowPlayingOverlay';
import { StatsDashboard } from './modules/stats/StatsDashboard';
import { useMusicStore } from './store/useMusicStore';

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
      preset.id === 'auto'
        ? (currentSong?.aura ?? STYLE_PRESETS[1].aura!)
        : preset.aura!;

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

      {/* 三段式客户端框架：预挂载全部模块入口，开发期锁定 */}
      <div className="flex h-screen w-screen overflow-hidden">
        <Sidebar
          mobileOpen={mobileSidebarOpen}
          onOpenMobile={() => setMobileSidebarOpen(true)}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />

        <div className="relative flex-1 overflow-y-auto pt-12 md:pt-0">
          <main className="mx-auto max-w-6xl px-5 pb-32 pt-6 sm:px-8 sm:pt-8">
            {activeTab === 'library' && <LibraryView />}
            {activeTab === 'ai-dj' && <AiDjPanel />}
            {activeTab === 'stats' && <StatsDashboard />}
            {activeTab === 'align-lab' && <AlignLabPanel />}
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
