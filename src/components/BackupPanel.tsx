import { useRef, useState } from 'react';
import { Download, FolderOpen } from 'lucide-react';
import { pack, preview, restore, unpack, type Backup } from '../services/backup';
import { useMusicStore } from '../store/useMusicStore';

export function BackupPanel() {
  const input = useRef<HTMLInputElement>(null);
  const [audio, setAudio] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [data, setData] = useState<Backup>();
  const [replace, setReplace] = useState(false);
  const songs = useMusicStore((s) => s.songs);
  const counts = data && preview(data);
  const nothingNew = counts && !replace && !counts.add && !counts.newLists;
  async function download() {
    setBusy(true);
    setMessage('正在打包…');
    try {
      const blob = await pack(audio, (n, total) =>
        setMessage('正在打包 ' + n + ' / ' + total + ' 首'),
      );
      const a = document.createElement('a');
      const url = URL.createObjectURL(blob);
      a.href = url;
      a.download =
        'EchoArchive-' +
        new Date().toISOString().slice(0, 10) +
        (audio ? '-完整' : '-资料') +
        '.echo';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setMessage(
        '已请求下载 · ' + (blob.size / 1048576).toFixed(2) + ' MB，请确认文件已保存',
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : '备份失败，请检查浏览器存储空间',
      );
    } finally {
      setBusy(false);
    }
  }
  async function inspect(file: File) {
    setBusy(true);
    setMessage('正在检查备份…');
    setData(undefined);
    setReplace(false);
    try {
      setData(await unpack(file));
      setMessage('');
    } catch {
      setMessage('文件无效或不完整，曲库未更改');
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    if (
      !data ||
      !confirm(
        '恢复完成后将刷新页面，播放会暂停。' +
          (replace ? '同一条记录的资料将被备份替换。' : '已有资料将保留。') +
          '继续吗？',
      )
    )
      return;
    setBusy(true);
    setMessage('正在恢复，请勿刷新或关闭页面…');
    try {
      await restore(data, replace);
      sessionStorage.setItem('echo-restored', '1');
      location.reload();
    } catch {
      setBusy(false);
      setMessage('未完成恢复，请检查可用空间并暂停其他曲库操作再试');
    }
  }
  return (
    <section className="space-y-4 border-t border-slate-400/20 py-5 text-sm">
      <h3 className="font-bold">备份曲库 · {songs.length} 首</h3>
      <p className="text-xs leading-5 opacity-75">
        含歌词、标签、歌单、自定义封面和最近 500
        条学习样本。文件仅保存在本机，不含密钥或体验码。请妥善保管。
      </p>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={audio}
          disabled={busy}
          onChange={(e) => setAudio(e.target.checked)}
        />
        包含导入的音频
      </label>
      <p className="text-xs opacity-75">
        {audio
          ? '适合换设备。大量音频可能需要较长时间和额外磁盘空间。'
          : '仅恢复已有归档的资料和内置曲目，缺少原音频的记录会跳过。'}
      </p>
      <button
        disabled={busy}
        onClick={download}
        className="accent-btn flex items-center gap-2 rounded-xl px-4 py-3 text-white"
      >
        <Download size={16} />
        导出备份
      </button>
      <h3 className="border-t border-slate-400/20 pt-4 font-bold">恢复曲库</h3>
      <input
        hidden
        ref={input}
        type="file"
        accept=".echo"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void inspect(f);
        }}
      />
      <button
        disabled={busy}
        className="flex items-center gap-2 rounded-xl border border-slate-400/30 px-4 py-3 hover:bg-slate-400/10"
        onClick={() => input.current?.click()}
      >
        <FolderOpen size={16} />
        选择备份文件
      </button>
      {data && counts && (
        <div className="space-y-3 rounded-xl bg-slate-400/10 p-4">
          <p>
            新增 {counts.add} 首 · 已有 {counts.duplicates} 首 · 缺音频跳过{' '}
            {counts.missing} 首
          </p>
          <p className="text-xs leading-5 opacity-75">
            按归档 ID
            判断重复，同名不同记录会保留。默认只添加新记录，已有歌曲和歌单不变。恢复后将刷新页面。
          </p>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={busy}
              checked={replace}
              onChange={(e) => setReplace(e.target.checked)}
            />
            用备份更新重复记录的资料和歌单
          </label>
          <p className="text-xs opacity-80">
            {nothingNew
              ? '没有可新增的记录。如需还原旧版歌词，请勾选更新重复记录。'
              : '新增歌单 ' + counts.newLists + ' 个'}
          </p>
          <div className="flex justify-end gap-4">
            <button disabled={busy} onClick={() => setData(undefined)}>
              取消
            </button>
            <button
              disabled={busy || !!nothingNew}
              className="accent-btn rounded-xl px-4 py-2 text-white disabled:opacity-50"
              onClick={apply}
            >
              确认恢复
            </button>
          </div>
        </div>
      )}
      <p role="status" className="text-xs leading-5">
        {message}
      </p>
    </section>
  );
}
