import { useEffect, useState } from 'react';
import { FolderOpen, Loader2, Download } from 'lucide-react';
import { toast } from 'sonner';
import { safeApiFetch } from '@/lib/api';
import { booksRoleFor, type ReconMode } from '@/lib/tallySnapshot';

interface SnapshotFolder {
  stamp: string;
  files: string[];
}

export interface LoadedSnapshotFile {
  file: File;
  docType: string;
}

interface SnapshotPickerProps {
  mode: ReconMode;
  onLoad: (items: LoadedSnapshotFile[]) => void;
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const base64ToBytes = (b64: string): Uint8Array => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};

/** Pick company > date-time folder from the reco history folder, then load its files into Books. */
export function SnapshotPicker({ mode, onLoad }: SnapshotPickerProps) {
  const [companies, setCompanies] = useState<string[]>([]);
  const [company, setCompany] = useState('');
  const [folders, setFolders] = useState<SnapshotFolder[]>([]);
  const [stamp, setStamp] = useState('');
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await safeApiFetch('/api/tally-snapshots/companies');
        const data = await res.json();
        if (res.ok && data.success) setCompanies(data.companies);
      } catch {
        // Server offline: the picker stays empty.
      }
    })();
  }, []);

  useEffect(() => {
    setFolders([]);
    setStamp('');
    if (!company) return;
    setIsLoadingList(true);
    (async () => {
      try {
        const res = await safeApiFetch(`/api/tally-snapshots/folders?company=${encodeURIComponent(company)}`);
        const data = await res.json();
        if (res.ok && data.success) setFolders(data.folders);
      } finally {
        setIsLoadingList(false);
      }
    })();
  }, [company]);

  const selected = folders.find(f => f.stamp === stamp);

  const loadFiles = async () => {
    if (!selected) return;
    setIsLoadingFiles(true);
    const loaded: LoadedSnapshotFile[] = [];
    const skipped: string[] = [];
    try {
      for (const name of selected.files) {
        const docType = booksRoleFor(name, mode);
        if (!docType) {
          skipped.push(name);
          continue;
        }
        const q = `company=${encodeURIComponent(company)}&stamp=${encodeURIComponent(stamp)}&name=${encodeURIComponent(name)}`;
        const res = await safeApiFetch(`/api/tally-snapshots/file?${q}`);
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || `Could not read ${name}`);
        loaded.push({ file: new File([base64ToBytes(data.base64)], name, { type: XLSX_MIME }), docType });
      }
      if (loaded.length === 0) {
        toast.error('Nothing to load for this mode', { description: `Files in this folder: ${selected.files.join(', ')}` });
        return;
      }
      onLoad(loaded);
      toast.success(`Loaded ${loaded.length} file${loaded.length > 1 ? 's' : ''} from ${stamp}`, {
        description: skipped.length ? `Not used in ${mode === 'input' ? 'Input' : 'Output'} reco: ${skipped.join(', ')}` : undefined,
      });
    } catch (err) {
      toast.error('Snapshot load failed', { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setIsLoadingFiles(false);
    }
  };

  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
      <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
        <FolderOpen className="w-4 h-4 text-emerald-700" aria-hidden="true" />
        Load from saved snapshot
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <select
          aria-label="Client company"
          value={company}
          onChange={e => setCompany(e.target.value)}
          className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
        >
          <option value="">{companies.length ? 'Choose client...' : 'No saved clients yet'}</option>
          {companies.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select
          aria-label="Snapshot date and time"
          value={stamp}
          onChange={e => setStamp(e.target.value)}
          disabled={!company || isLoadingList}
          className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
        >
          <option value="">
            {isLoadingList ? 'Loading...' : folders.length ? 'Choose date and time...' : company ? 'No snapshots for this client' : 'Choose client first'}
          </option>
          {folders.map(f => <option key={f.stamp} value={f.stamp}>{f.stamp.replace('_', '  ')}</option>)}
        </select>
        <button
          type="button"
          onClick={loadFiles}
          disabled={!selected || isLoadingFiles}
          className="h-9 px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 disabled:opacity-50 flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
        >
          {isLoadingFiles ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
          {isLoadingFiles ? 'Loading...' : 'Load files'}
        </button>
      </div>
      {selected && (
        <p className="text-[11px] text-slate-600">Files in this snapshot: {selected.files.join(', ')}</p>
      )}
    </div>
  );
}
