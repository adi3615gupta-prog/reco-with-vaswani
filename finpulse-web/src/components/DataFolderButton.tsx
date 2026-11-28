import { useEffect, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { toast } from 'sonner';
import { getFolderName, isFolderStorageSupported, onFolderChange, pickFolder, restoreFolder, ensureFolder, getSavedFolder } from '@/lib/webFolderStore';

/** Website only: shows and changes the folder where the website saves data. */
export const DataFolderButton = () => {
  const [name, setName] = useState<string | null>(getFolderName());
  const [remembered, setRemembered] = useState(false);

  useEffect(() => {
    const off = onFolderChange(() => setName(getFolderName()));
    restoreFolder().catch(() => undefined);
    getSavedFolder().then((h) => setRemembered(Boolean(h))).catch(() => undefined);
    return () => { off(); };
  }, []);

  // Firefox/Safari: data stays in the browser's own storage; say so instead of offering a folder.
  if (!isFolderStorageSupported()) {
    return (
      <span
        className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-semibold min-h-8"
        title="Data isi browser mein save hota hai. Apna folder chunne ke liye Chrome ya Edge use karein."
      >
        <FolderOpen className="w-3.5 h-3.5 text-amber-500" />
        <span className="hidden sm:inline">Browser storage</span>
      </span>
    );
  }

  const onClick = async () => {
    try {
      // A remembered folder only needs permission again; otherwise (or when already in use) pick one.
      const folder = !name && remembered ? (await ensureFolder()).name : await pickFolder();
      toast.success('Data folder set', { description: `Data "${folder}" folder mein save hoga.` });
      // Reload so open screens read the data already in that folder.
      setTimeout(() => window.location.reload(), 800);
    } catch (e: any) {
      if (e?.name !== 'AbortError') toast.error('Data folder', { description: e?.message || String(e) });
    }
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-all cursor-pointer shadow-2xs min-h-8"
      title={name ? `Data folder: ${name} (change)` : 'Choose the folder where the website saves your data'}
    >
      <FolderOpen className={`w-3.5 h-3.5 ${name ? 'text-emerald-600' : 'text-slate-400'}`} />
      <span className="hidden sm:inline text-[11px] max-w-[9rem] truncate">{name ? name : remembered ? 'Data folder kholo' : 'Data folder chunein'}</span>
    </button>
  );
};
