import React, { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Sparkles,
  GitMerge,
  Search,
  Building2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Brain,
  RotateCcw,
  Loader2,
  ShieldAlert,
  Download,
} from 'lucide-react';
import {
  type DuplicatePartyGroup,
  getDisplayPartyName,
  getPartySideCounts,
  extractValidGstins,
  saveDismissedPartyGroup,
  getDismissedPartyPairsCount,
  clearDismissedPartyPairs,
} from '@/lib/duplicatePartyFinder';
import {
  extractTallyGstinFixesFromMerges,
  type MergeWithMeta,
} from '@/lib/tallyGstinFixExport';
import { cn } from '@/lib/utils';

export interface DuplicatePartyReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  groups: DuplicatePartyGroup[];
  isAiScanning: boolean;
  aiScanNote?: string | null;
  onRunGeminiDeepScan: () => void;
  onDismissGroup: (group: DuplicatePartyGroup) => void;
  onRescanLocal: () => void;
  onApplyMerges: (approved: MergeWithMeta[]) => void;
  onExportFixPreview?: (merges: MergeWithMeta[]) => void;
}

const fmtCurrency = (val: number) =>
  val === 0
    ? '₹0'
    : `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.abs(val))}`;

function sourceBadgeInfo(source: DuplicatePartyGroup['matchSource']) {
  if (source === 'GEMINI_AI') {
    return { label: 'Gemini AI', cls: 'bg-purple-50 text-purple-700 border-purple-200' };
  }
  if (source === 'LOCAL_PAN') {
    return { label: 'Same PAN', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
  }
  if (source === 'HYBRID') {
    return { label: 'PAN + Fuzzy', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
  }
  return { label: 'Smart Fuzzy', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
}

export const DuplicatePartyReviewModal: React.FC<DuplicatePartyReviewModalProps> = ({
  isOpen,
  onClose,
  groups,
  isAiScanning,
  aiScanNote,
  onRunGeminiDeepScan,
  onDismissGroup,
  onRescanLocal,
  onApplyMerges,
  onExportFixPreview,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [primaryKeyMap, setPrimaryKeyMap] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [dismissedCount, setDismissedCount] = useState<number>(() => getDismissedPartyPairsCount());

  // Initialize selection and primary map when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setSearch('');
    setDismissedCount(getDismissedPartyPairsCount());
    const initialSelected = new Set<string>();
    const initialPrimary: Record<string, string> = {};
    for (const g of groups) {
      if (g.defaultChecked) initialSelected.add(g.id);
      initialPrimary[g.id] = g.suggestedPrimaryKey;
    }
    setSelectedIds(initialSelected);
    setPrimaryKeyMap(initialPrimary);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Merge newly discovered groups (e.g. from async Gemini scan) without resetting user's manual selections
  useEffect(() => {
    if (!isOpen) return;
    setPrimaryKeyMap((prev) => {
      const next = { ...prev };
      for (const g of groups) {
        if (!next[g.id]) next[g.id] = g.suggestedPrimaryKey;
      }
      return next;
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const g of groups) {
        if (g.matchSource === 'GEMINI_AI' && g.defaultChecked && !primaryKeyMap[g.id]) {
          next.add(g.id);
        }
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.reason.toLowerCase().includes(q) ||
        g.parties.some(
          (p) =>
            getDisplayPartyName(p).toLowerCase().includes(q) ||
            (p.gstin || '').toLowerCase().includes(q)
        )
    );
  }, [groups, search]);

  const toggleGroup = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    const visibleSafeIds = filteredGroups.filter((g) => !g.hasDifferentPans).map((g) => g.id);
    const allSelected = visibleSafeIds.length > 0 && visibleSafeIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        visibleSafeIds.forEach((id) => next.delete(id));
      } else {
        visibleSafeIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleDismiss = (group: DuplicatePartyGroup) => {
    saveDismissedPartyGroup(group.parties);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(group.id);
      return next;
    });
    setDismissedCount(getDismissedPartyPairsCount());
    onDismissGroup(group);
  };

  const handleClearMemory = () => {
    clearDismissedPartyPairs();
    setDismissedCount(0);
    onRescanLocal();
  };

  const selectedGroups = useMemo(
    () => groups.filter((g) => selectedIds.has(g.id)),
    [groups, selectedIds]
  );

  const totalSourceLedgersToMerge = useMemo(
    () => selectedGroups.reduce((acc, g) => acc + Math.max(0, g.parties.length - 1), 0),
    [selectedGroups]
  );

  const buildApprovedMerges = (): MergeWithMeta[] => {
    const approved: MergeWithMeta[] = [];
    for (const g of selectedGroups) {
      const pKey = primaryKeyMap[g.id] || g.suggestedPrimaryKey;
      const primaryParty = g.parties.find((p) => p.key === pKey) || g.parties[0];
      const sourceParties = g.parties.filter((p) => p.key !== primaryParty.key);
      if (primaryParty && sourceParties.length > 0) {
        approved.push({
          primaryParty,
          sourceParties,
          matchInfo: `${g.confidence}% (${g.matchSource}) • ${g.reason}`,
        });
      }
    }
    return approved;
  };

  const pendingTallyFixCount = useMemo(
    () => extractTallyGstinFixesFromMerges(buildApprovedMerges()).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedGroups, primaryKeyMap]
  );

  const handleApply = () => {
    const approved = buildApprovedMerges();
    if (approved.length === 0) return;
    onApplyMerges(approved);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] bg-slate-50 border border-slate-200/90 shadow-2xl rounded-3xl p-0 overflow-hidden flex flex-col text-slate-900">
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-purple-950 to-slate-900 p-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-purple-200">
              <GitMerge className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-black uppercase tracking-wider text-purple-300">
                  AI Suggested • Review Before Merge
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-white/10 text-slate-200 border border-white/15">
                  {groups.length} Group{groups.length === 1 ? '' : 's'} Found
                </span>
              </div>
              <DialogTitle className="text-lg font-black tracking-tight text-white mt-0.5">
                AI Duplicate Party Finder & Review
              </DialogTitle>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onRunGeminiDeepScan}
              disabled={isAiScanning}
              className="h-8 px-3.5 rounded-xl bg-gradient-to-r from-amber-400/25 to-purple-500/35 hover:from-amber-400/35 hover:to-purple-500/45 border border-amber-300/60 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-60 cursor-pointer"
              title="Run Gemini AI scan for Trade Name vs Legal Name duplicates"
            >
              {isAiScanning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              )}
              <span>{isAiScanning ? 'Scanning with Gemini...' : 'Deep AI Scan'}</span>
            </button>

            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/10 border border-white/15 text-slate-200 text-xs font-semibold">
              <Brain className="w-3.5 h-3.5 text-amber-300" />
              <span>{dismissedCount} Ignored</span>
            </div>
            {dismissedCount > 0 && (
              <button
                type="button"
                onClick={handleClearMemory}
                title="Reset ignored 'Not Duplicate' rules and rescan"
                className="p-1.5 rounded-lg bg-white/10 hover:bg-rose-500/25 text-slate-300 hover:text-rose-200 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Status / Search Toolbar */}
        <div className="bg-white px-5 py-3 border-b border-slate-200 space-y-2.5">
          {(isAiScanning || aiScanNote) && (
            <div
              className={cn(
                'px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2',
                isAiScanning
                  ? 'bg-purple-50 border-purple-200 text-purple-800'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              )}
            >
              {isAiScanning ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-600 shrink-0" />
                  <span>
                    Local matches are ready below. Gemini AI is checking tricky Trade vs Legal names in the background...
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                  <span>{aiScanNote}</span>
                </>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter suggested parties or GSTIN..."
                className="w-full h-8 pl-9 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-purple-500 focus:bg-white transition-all font-medium"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="text-xs font-bold text-purple-800 bg-purple-50 hover:bg-purple-100 border border-purple-200 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
              >
                Toggle Select All Safe
              </button>
              <div className="text-xs font-bold text-slate-700 bg-slate-100 border border-slate-200 px-2.5 py-1.5 rounded-xl">
                Selected: <span className="text-purple-700">{selectedGroups.length}</span> / {groups.length}
              </div>
            </div>
          </div>
        </div>

        {/* Suggested Groups List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {filteredGroups.length === 0 ? (
            <div className="text-center py-12 text-slate-500 bg-white rounded-2xl border border-slate-200/80 p-6">
              <CheckCircle2 className="w-9 h-9 mx-auto text-emerald-500 mb-2" />
              <p className="text-sm font-bold text-slate-800">
                {groups.length === 0
                  ? 'No duplicate parties detected right now'
                  : 'No suggested groups match your search'}
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                {groups.length === 0
                  ? 'Try running Deep AI Scan for Trade-vs-Legal name matches, or use Manual Merge Mode from Tools.'
                  : 'Clear the search box to review all suggested duplicate groups.'}
              </p>
            </div>
          ) : (
            filteredGroups.map((group) => {
              const isChecked = selectedIds.has(group.id);
              const chosenPrimaryKey = primaryKeyMap[group.id] || group.suggestedPrimaryKey;
              const badge = sourceBadgeInfo(group.matchSource);

              return (
                <div
                  key={group.id}
                  className={cn(
                    'border rounded-2xl p-4 transition-all',
                    group.hasDifferentPans
                      ? 'bg-rose-50/40 border-rose-200'
                      : isChecked
                      ? 'bg-white border-purple-300 shadow-xs'
                      : 'bg-slate-100/70 border-slate-200'
                  )}
                >
                  {/* Card Top Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleGroup(group.id)}
                        className="w-4 h-4 rounded accent-purple-600 cursor-pointer"
                        id={`dup-cb-${group.id}`}
                      />
                      <label htmlFor={`dup-cb-${group.id}`} className="cursor-pointer flex items-center gap-2 flex-wrap">
                        <Badge variant="outline" className="text-[10px] font-black bg-purple-600 text-white border-purple-600">
                          {group.confidence}% Match
                        </Badge>
                        <Badge variant="outline" className={cn('text-[10px] font-bold', badge.cls)}>
                          {badge.label}
                        </Badge>
                        <span className="text-xs font-semibold text-slate-700">{group.reason}</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-2">
                      {group.hasDifferentPans && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300">
                          <ShieldAlert className="w-3 h-3" />
                          Different PANs
                        </span>
                      )}
                      {group.hasSamePanDifferentState && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                          <AlertTriangle className="w-3 h-3" />
                          Diff State GSTINs
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDismiss(group)}
                        className="text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                        title="Mark these parties as Not Duplicate so they are not suggested again"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Not Duplicate</span>
                      </button>
                    </div>
                  </div>

                  {/* Candidate Parties Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {group.parties.map((p) => {
                      const isPrimary = p.key === chosenPrimaryKey;
                      const { prCount, tbCount } = getPartySideCounts(p);
                      const validGstins = extractValidGstins(p.gstin);
                      const displayGstin = validGstins.length > 0 ? validGstins.join(' / ') : p.gstin || 'NO GSTIN';

                      return (
                        <div
                          key={p.key}
                          onClick={() => setPrimaryKeyMap((prev) => ({ ...prev, [group.id]: p.key }))}
                          className={cn(
                            'rounded-xl p-3 border text-xs transition-all cursor-pointer',
                            isPrimary
                              ? 'bg-purple-50/70 border-purple-300 ring-1 ring-purple-200'
                              : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                          )}
                          title="Click to set this party as Primary target"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex items-center gap-1.5">
                              <Building2 className={cn('w-3.5 h-3.5 shrink-0', isPrimary ? 'text-purple-600' : 'text-slate-400')} />
                              <span className="font-bold text-slate-900 truncate">
                                {getDisplayPartyName(p)}
                              </span>
                            </div>
                            {isPrimary ? (
                              <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-purple-600 text-white shadow-2xs shrink-0">
                                Primary
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 hover:border-purple-300 hover:text-purple-700 shrink-0">
                                Set Primary
                              </span>
                            )}
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span
                              className={cn(
                                'font-mono px-1.5 py-0.5 rounded font-semibold',
                                validGstins.length > 0
                                  ? 'bg-white border border-slate-200 text-slate-700'
                                  : 'bg-amber-50 border border-amber-200 text-amber-800'
                              )}
                            >
                              {displayGstin}
                            </span>
                            <div className="flex items-center gap-2 font-mono text-slate-600">
                              <span>PR: <strong className="text-slate-900">{prCount}</strong></span>
                              <span>2B: <strong className="text-slate-900">{tbCount}</strong></span>
                              <span>Diff: <strong className="text-slate-900">{fmtCurrency(p.totals.totalDiff)}</strong></span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Primary Selector Dropdown */}
                  <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-600">Keep Primary Name & GSTIN:</span>
                    <select
                      value={chosenPrimaryKey}
                      onChange={(e) => setPrimaryKeyMap((prev) => ({ ...prev, [group.id]: e.target.value }))}
                      className="h-8 px-2.5 rounded-lg bg-white border border-purple-200 text-xs font-bold text-slate-900 outline-none focus:border-purple-500 max-w-md cursor-pointer"
                    >
                      {group.parties.map((p) => (
                        <option key={p.key} value={p.key}>
                          {getDisplayPartyName(p)} ({extractValidGstins(p.gstin)[0] || p.gstin || 'NO GSTIN'})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="bg-white px-6 py-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            Nothing changes until you review and confirm.
            {selectedGroups.length > 0 && (
              <span className="ml-1 font-semibold text-slate-700">
                ({totalSourceLedgersToMerge} duplicate ledger{totalSourceLedgersToMerge === 1 ? '' : 's'} will merge into {selectedGroups.length} primary party)
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            {onExportFixPreview && pendingTallyFixCount > 0 && (
              <Button
                type="button"
                onClick={() => onExportFixPreview(buildApprovedMerges())}
                className="text-xs font-bold rounded-xl h-9 px-4 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-200 flex items-center gap-1.5 cursor-pointer"
                title="Download Excel list of Tally ledgers needing GSTIN update"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Tally Fix Sheet ({pendingTallyFixCount})</span>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="text-xs font-bold rounded-xl h-9 px-4 border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleApply}
              disabled={selectedGroups.length === 0}
              className="text-xs font-bold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white rounded-xl h-9 px-5 flex items-center gap-1.5 shadow-md shadow-purple-200 cursor-pointer disabled:opacity-50"
            >
              <GitMerge className="w-4 h-4" />
              <span>Merge Approved Groups ({selectedGroups.length})</span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
