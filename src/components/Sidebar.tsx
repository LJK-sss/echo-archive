import {
  Clock3,
  CircleCheck,
  BarChart3,
  Disc3,
  Menu,
  Music,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { PlaylistEditor } from './PlaylistEditor';
import { useAI } from '../services/intelligence';
import { BackupPanel } from './BackupPanel';
import { useEffect } from 'react';
import { Preferences } from '../modules/stats/LearningReport';
import { Settings } from 'lucide-react';
import { useRef, useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { IconButton } from '../modules/IconButton';
import { accessArchivedAudio } from '../utils/archivedAudio';
import { type PlaylistShortcutOption, STYLE_PRESETS } from '../data/mockSongs';
import { useMusicStore } from '../store/useMusicStore';
import type { NavTab } from '../types/music';

const NAV_ITEMS: { id: NavTab; label: string; icon: typeof Music; badge?: string }[] = [
  { id: 'ai-dj', label: '发现 / AI 点歌', icon: Sparkles },
  { id: 'library', label: '本地曲库', icon: Music },
  { id: 'stats', label: '数据统计', icon: BarChart3 },
  { id: 'align-lab', label: '自动对轴', icon: SlidersHorizontal },
];

interface SidebarProps {
  mobileOpen: boolean;
  onOpenMobile: () => void;
  onCloseMobile: () => void;
}

export function Sidebar({ mobileOpen, onOpenMobile, onCloseMobile }: SidebarProps) {
  const [settingsTab, setSettingsTab] = useState(0);
  const ai = useAI();
  useEffect(() => {
    if (sessionStorage.getItem('echo-restored')) {
      sessionStorage.removeItem('echo-restored');
      useMusicStore.getState().showToast('success', '曲库备份已恢复');
    }
  }, []);
  const dialog = useRef<HTMLDialogElement>(null);
  const gear = (
    <button
      type="button"
      aria-label="设置"
      title="设置"
      aria-haspopup="dialog"
      className="grid size-9 shrink-0 place-items-center rounded-xl opacity-80 hover:bg-slate-400/15 hover:opacity-100"
      onClick={() => dialog.current?.showModal()}
    >
      <Settings size={18} />
    </button>
  );
  const activeTab = useMusicStore((s) => s.activeTab);
  const playlists = useMusicStore((s) => s.playlists);
  const [editing, setEditing] = useState<PlaylistShortcutOption | null>(null);
  const activeShortcutId = useMusicStore((s) => s.activeShortcutId);
  const theme = useMusicStore((s) => s.theme);
  const stylePreset = useMusicStore((s) => s.stylePreset);

  const setActiveTab = useMusicStore((s) => s.setActiveTab);
  const applyPlaylistShortcut = useMusicStore((s) => s.applyPlaylistShortcut);
  const setTheme = useMusicStore((s) => s.setTheme);
  const setStylePreset = useMusicStore((s) => s.setStylePreset);

  const currentPreset =
    STYLE_PRESETS.find((p) => p.id === stylePreset) ?? STYLE_PRESETS[0];

  return (
    <>
      <dialog
        ref={dialog}
        aria-label="设置"
        className="m-auto max-h-[85dvh] w-[min(92vw,32rem)] rounded-3xl border border-slate-400/20 bg-white px-6 pb-6 text-slate-900 shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm dark:bg-[#121522] dark:text-slate-100"
      >
        <header className="sticky top-0 z-10 flex items-center justify-between bg-inherit py-4">
          <h2 className="text-xl font-bold">设置</h2>
          <button
            aria-label="关闭设置"
            className="rounded-lg p-2 hover:bg-slate-400/15"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </header>
        <div className="flex gap-1 rounded-xl bg-slate-400/10 p-1 mb-3 text-sm">
          {['智能偏好', '备份与恢复', '实验室'].map((t, i) => (
            <button
              key={t}
              aria-pressed={settingsTab === i}
              className="flex-1 rounded-lg px-3 py-2 hover:bg-slate-400/10 aria-pressed:bg-slate-400/25 aria-pressed:font-bold"
              onClick={() => setSettingsTab(i)}
            >
              {t}
            </button>
          ))}
        </div>
        <div hidden={settingsTab !== 0}>
          <section className="space-y-2 border-t border-slate-400/20 py-4 text-sm">
            <h3 className="font-bold">智能整理</h3>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!!ai.catalog}
                onChange={(e) => useAI.setState({ catalog: e.target.checked })}
              />
              按需联网核对
            </label>
            <p className="text-xs leading-5 opacity-75">
              资料缺失或冲突时核对音乐目录。开始整理前会再次说明发送范围。
            </p>
          </section>
          <Preferences />
        </div>
        <div hidden={settingsTab !== 1}>
          <BackupPanel />
        </div>
        <section
          hidden={settingsTab !== 2}
          className="space-y-3 border-t border-slate-400/20 py-4 text-sm"
        >
          <h3 className="font-bold">偏好学习实验</h3>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={!!ai.experiment}
              onChange={(e) => useAI.setState({ experiment: e.target.checked })}
            />
            下一批整理开启对照实验
          </label>
          <p className="text-xs leading-5 opacity-75">
            仅生效一次。按歌名与歌手分组，约 70% 用于整理与训练，15% 用于验证，15%
            用于测试。后两组只做盲评，不写入曲库。至少选 3 组歌曲，保留情绪选项。
          </p>
        </section>
      </dialog>
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-30 bg-black/50 backdrop-blur-sm md:hidden"
        />
      )}

      {/* 移动端顶部菜单触发条 */}
      <div className="fixed left-0 right-0 top-0 z-20 flex items-center justify-between border-b border-black/5 bg-white/60 px-4 py-2.5 backdrop-blur-xl dark:border-white/10 dark:bg-[#10121a]/60 md:hidden">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="打开菜单"
          className="flex items-center gap-2 rounded-lg px-2 py-1 text-xs font-medium"
        >
          <Menu className="h-4 w-4" />
          <span>菜单</span>
        </button>
        <span className="text-xs font-semibold">EchoArchive</span>
        {gear}
      </div>

      <aside
        className={`glass-sidebar fixed inset-y-0 left-0 z-40 flex w-[228px] shrink-0 flex-col pb-28 transition-transform duration-200 md:static md:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-4 pb-4 pt-5">
          <div className="flex items-center gap-2.5">
            <div className="accent-btn flex h-8 w-8 items-center justify-center rounded-xl text-white">
              <Disc3 className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight">EchoArchive</h1>
              <p className="text-[10px] tracking-wider text-slate-500 dark:text-slate-400">
                GLASS MUSIC CLIENT
              </p>
            </div>
          </div>
          <div className="hidden md:block">{gear}</div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="关闭侧边栏"
            className="rounded-lg p-1 text-slate-400 hover:bg-black/10 dark:hover:bg-white/10 md:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-3 py-2">
          <div>
            <div className="mb-2 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              音乐空间
            </div>
            <nav className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      onCloseMobile();
                    }}
                    className={`group relative flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-medium transition ${
                      active
                        ? 'accent-soft-bg font-semibold text-slate-900 dark:text-white'
                        : 'text-slate-600 hover:bg-black/5 dark:text-slate-300 dark:hover:bg-white/10'
                    }`}
                  >
                    {active && (
                      <span
                        className="absolute bottom-2 left-0 top-2 w-1 rounded-r-full"
                        style={{ backgroundColor: 'var(--accent)' }}
                      />
                    )}
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.badge && (
                      <span className="rounded bg-black/10 px-1.5 py-0.5 text-[10px] text-slate-500 dark:bg-white/10 dark:text-slate-400">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <section aria-label="歌词复核">
            <h3 className="mb-2 px-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
              歌词复核
            </h3>
            <div className="grid grid-cols-2 gap-1">
              {playlists
                .filter((p) => p.status !== 'all')
                .map((p) => {
                  const pending = p.status === 'unreviewed';
                  const Icon = pending ? Clock3 : CircleCheck;
                  return (
                    <button
                      key={p.id}
                      aria-pressed={activeTab === 'library' && activeShortcutId === p.id}
                      className="flex items-center justify-center gap-1 rounded-xl bg-slate-400/10 py-2 text-xs aria-pressed:bg-slate-400/25 aria-pressed:font-bold"
                      onClick={() => {
                        applyPlaylistShortcut(p.id);
                        onCloseMobile();
                      }}
                    >
                      <Icon
                        size={15}
                        className={pending ? 'text-orange-500' : 'text-emerald-500'}
                      />
                      {p.name}
                    </button>
                  );
                })}
            </div>
          </section>
          <div>
            <div className="mb-2 flex items-center justify-between px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span>创建的歌单</span>
              <IconButton
                label="新建歌单"
                icon={Plus}
                onClick={() =>
                  setEditing({
                    id: crypto.randomUUID(),
                    name: '',
                    gradient: 'from-indigo-500 to-fuchsia-500',
                    badge: '自建歌单',
                    moods: [],
                    status: 'all',
                    songIds: [],
                  })
                }
              />
              {editing && (
                <PlaylistEditor
                  playlist={editing}
                  close={() => setEditing(null)}
                  onSaved={onCloseMobile}
                />
              )}
            </div>
            <div className="space-y-1">
              {playlists
                .filter((p) => p.status === 'all')
                .map((sc) => {
                  const active = activeTab === 'library' && activeShortcutId === sc.id;
                  return (
                    <div key={sc.id} className="flex items-center">
                      <button
                        type="button"
                        onClick={() => {
                          applyPlaylistShortcut(sc.id);
                          onCloseMobile();
                        }}
                        className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-3 py-1.5 text-left text-xs transition ${
                          active
                            ? 'bg-black/10 font-semibold text-slate-900 dark:bg-white/15 dark:text-white'
                            : 'text-slate-600 hover:bg-black/5 dark:text-slate-300 dark:hover:bg-white/10'
                        }`}
                      >
                        <span
                          className={`h-4 w-4 shrink-0 rounded bg-gradient-to-br ${sc.gradient}`}
                        />
                        <span className="truncate">{sc.name}</span>
                      </button>
                      {sc.id !== 'all' && (
                        <>
                          <IconButton
                            label={'编辑歌单 · ' + sc.name}
                            icon={Pencil}
                            onClick={() => setEditing(sc)}
                          />
                          <IconButton
                            label={'删除歌单 · ' + sc.name}
                            icon={Trash2}
                            danger
                            onClick={() => {
                              if (
                                !confirm(
                                  '删除歌单《' + sc.name + '》？曲库中的歌曲会保留。',
                                )
                              )
                                return;
                              if (activeShortcutId === sc.id)
                                applyPlaylistShortcut('all');
                              useMusicStore.setState({
                                playlists: playlists.filter((p) => p.id !== sc.id),
                              });
                              void accessArchivedAudio('readwrite', (store) =>
                                store.delete('cover:playlist:' + sc.id),
                              ).catch(() =>
                                useMusicStore
                                  .getState()
                                  .showToast('error', '歌单封面清理失败'),
                              );
                            }}
                          />
                        </>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>

        {/* 外观与氛围控制台 */}
        <div className="mx-3 space-y-2.5 rounded-2xl border border-black/10 bg-black/5 p-3 dark:border-white/10 dark:bg-white/5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              外观材质
            </span>
            <div className="inline-flex rounded-lg bg-black/10 p-0.5 text-[11px] dark:bg-black/30">
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`rounded-md px-2 py-0.5 font-medium transition ${
                  theme === 'dark'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                深色
              </button>
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`rounded-md px-2 py-0.5 font-medium transition ${
                  theme === 'light'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                浅色
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>氛围主题</span>
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {currentPreset.label}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {STYLE_PRESETS.map((preset) => {
                const active = stylePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    title={preset.label}
                    aria-label={`切换氛围主题：${preset.label}`}
                    onClick={() => setStylePreset(preset.id)}
                    className={`flex h-6 items-center justify-center rounded-lg border transition ${
                      active
                        ? 'scale-105 border-slate-900 bg-white/80 dark:border-white dark:bg-white/20'
                        : 'border-transparent bg-black/5 hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/15'
                    }`}
                  >
                    <span
                      className={`h-3.5 w-3.5 rounded-full shadow-sm ${preset.dotClass}`}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
