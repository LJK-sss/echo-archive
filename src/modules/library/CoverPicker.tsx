import { useState, useEffect, type ReactNode } from 'react';
import { Camera, X } from 'lucide-react';
import { accessArchivedAudio } from '../../utils/archivedAudio';
import { useMusicStore } from '../../store/useMusicStore';

async function thumbnail(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw Error();
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const side = Math.min(bitmap.width, bitmap.height);
    canvas.width = canvas.height = Math.min(640, side);
    canvas
      .getContext('2d')!
      .drawImage(
        bitmap,
        (bitmap.width - side) / 2,
        (bitmap.height - side) / 2,
        side,
        side,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject()), 'image/webp', 0.88),
    );
  } finally {
    bitmap.close();
  }
}

export function CoverPicker({
  storageKey,
  name,
  className,
  children,
}: {
  storageKey: string;
  name: string;
  className: string;
  children: ReactNode;
}) {
  const [blob, setBlob] = useState<Blob>();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(true);
  const toast = useMusicStore((s) => s.showToast);
  useEffect(() => {
    let live = true;
    accessArchivedAudio('readonly', (store) => store.get(storageKey))
      .then((value) => {
        if (live) setBlob(value);
      })
      .catch(() => {
        if (live) toast('error', '无法读取本地封面');
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [storageKey, toast]);
  useEffect(() => {
    const src = blob ? URL.createObjectURL(blob) : '';
    setUrl(src);
    return () => {
      if (src) URL.revokeObjectURL(src);
    };
  }, [blob]);
  async function save(file?: File) {
    setBusy(true);
    try {
      const next = file ? await thumbnail(file) : undefined;
      if (next)
        await accessArchivedAudio('readwrite', (store) => store.put(next, storageKey));
      else await accessArchivedAudio('readwrite', (store) => store.delete(storageKey));
      setBlob(next);
      toast('success', next ? '封面已保存' : '已恢复默认封面');
    } catch {
      toast('error', '封面更新失败，请检查图片格式或浏览器存储空间');
    } finally {
      setBusy(false);
    }
  }
  const label = '更换封面 · ' + name;
  return (
    <div className={'relative group/cover ' + className}>
      <label
        title={label}
        className="relative flex h-full w-full cursor-pointer items-center justify-center overflow-hidden rounded-[inherit] focus-within:ring-2"
      >
        {url ? (
          <img className="h-full w-full object-cover" alt={name + '封面'} src={url} />
        ) : (
          children
        )}
        <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-white opacity-0 transition group-hover/cover:opacity-100 group-focus-within/cover:opacity-100">
          <Camera size={18} />
        </span>
        <input
          type="file"
          className="sr-only"
          aria-label={label}
          disabled={busy}
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void save(file);
          }}
        />
      </label>
      {url && (
        <button
          type="button"
          disabled={busy}
          title="恢复默认封面"
          aria-label={'恢复默认封面 · ' + name}
          className="absolute -right-2 -top-2 rounded-full bg-slate-800 p-1 text-white sm:opacity-0 sm:group-hover/cover:opacity-100 sm:group-focus-within/cover:opacity-100"
          onClick={() => void save()}
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}
