import * as XLSX from 'xlsx-js-style';
import type { PartySummary } from './partyWise';
import {
  extractValidGstins,
  getDisplayPartyName,
  getPartySideCounts,
  type ApprovedDuplicateMerge,
} from './duplicatePartyFinder';

export interface TallyGstinFixRecord {
  id: string;
  sourceLedgerName: string;
  currentSourceGstin: string;
  targetLegalName: string;
  targetGstin: string;
  stateName: string;
  prInvoiceCount: number;
  taxImpact: number;
  matchInfo: string;
  mergedAt: string;
}

const GST_STATE_MAP: Record<string, string> = {
  '01': '01 - Jammu & Kashmir',
  '02': '02 - Himachal Pradesh',
  '03': '03 - Punjab',
  '04': '04 - Chandigarh',
  '05': '05 - Uttarakhand',
  '06': '06 - Haryana',
  '07': '07 - Delhi',
  '08': '08 - Rajasthan',
  '09': '09 - Uttar Pradesh',
  '10': '10 - Bihar',
  '11': '11 - Sikkim',
  '12': '12 - Arunachal Pradesh',
  '13': '13 - Nagaland',
  '14': '14 - Manipur',
  '15': '15 - Mizoram',
  '16': '16 - Tripura',
  '17': '17 - Meghalaya',
  '18': '18 - Assam',
  '19': '19 - West Bengal',
  '20': '20 - Jharkhand',
  '21': '21 - Odisha',
  '22': '22 - Chhattisgarh',
  '23': '23 - Madhya Pradesh',
  '24': '24 - Gujarat',
  '25': '25 - Daman & Diu',
  '26': '26 - Dadra & Nagar Haveli',
  '27': '27 - Maharashtra',
  '28': '28 - Andhra Pradesh (Old)',
  '29': '29 - Karnataka',
  '30': '30 - Goa',
  '31': '31 - Lakshadweep',
  '32': '32 - Kerala',
  '33': '33 - Tamil Nadu',
  '34': '34 - Puducherry',
  '35': '35 - Andaman & Nicobar',
  '36': '36 - Telangana',
  '37': '37 - Andhra Pradesh',
  '38': '38 - Ladakh',
  '97': '97 - Other Territory',
};

export interface MergeWithMeta extends ApprovedDuplicateMerge {
  matchInfo?: string;
}

export function getStateFromGstin(gstin: string): string {
  const code = (gstin || '').trim().slice(0, 2);
  return GST_STATE_MAP[code] || (code ? `${code} - India` : '—');
}

/**
 * Extracts ledgers that need a Tally Master GSTIN/Name update from approved or manual party merges.
 * Focuses on source ledgers that had missing/invalid GSTIN (or a wrong GSTIN differing from target).
 */
export function extractTallyGstinFixesFromMerges(merges: MergeWithMeta[]): TallyGstinFixRecord[] {
  const fixes: TallyGstinFixRecord[] = [];
  const now = new Date().toISOString();

  for (const merge of merges) {
    const targetGstin = extractValidGstins(merge.primaryParty.gstin)[0] || '';
    if (!targetGstin) continue; // Only actionable in Tally if target has a valid 15-char GSTIN

    const targetLegalName = getDisplayPartyName(merge.primaryParty);
    const stateName = getStateFromGstin(targetGstin);

    for (const sp of merge.sourceParties) {
      if (sp.key === merge.primaryParty.key) continue;
      const sourceValidGstins = extractValidGstins(sp.gstin);
      const sourceGstin = sourceValidGstins[0] || '';

      // Skip if source already has the exact same valid GSTIN
      if (sourceGstin === targetGstin) continue;

      const sourceName = sp.partyNamePR || getDisplayPartyName(sp);
      const { prCount } = getPartySideCounts(sp);
      const taxImpact = Math.round(
        Math.abs((sp.totals.igstPR || 0) + (sp.totals.cgstPR || 0) + (sp.totals.sgstPR || 0)) ||
          Math.abs(sp.totals.totalDiff || 0)
      );

      fixes.push({
        id: `${sourceName.toUpperCase()}__${targetGstin}`,
        sourceLedgerName: sourceName,
        currentSourceGstin: sourceGstin || 'NO GSTIN (Missing in Tally)',
        targetLegalName,
        targetGstin,
        stateName,
        prInvoiceCount: prCount || sp.invoices.length,
        taxImpact,
        matchInfo: merge.matchInfo || 'AI Reviewed Merge',
        mergedAt: now,
      });
    }
  }

  return fixes;
}

export function mergeTallyFixLists(
  existing: TallyGstinFixRecord[],
  incoming: TallyGstinFixRecord[]
): TallyGstinFixRecord[] {
  if (incoming.length === 0) return existing;
  const map = new Map<string, TallyGstinFixRecord>();
  for (const item of existing) map.set(item.id, item);
  for (const item of incoming) map.set(item.id, item);
  return Array.from(map.values());
}

/**
 * Defense-in-depth Zero-Merge sanitizer: strips all cell merges from every worksheet.
 */
function stripAllMerges(wb: XLSX.WorkBook): void {
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (ws && ws['!merges']) {
      delete ws['!merges'];
    }
  }
}

export function buildTallyGstinFixWorkbook(
  records: TallyGstinFixRecord[],
  companyName: string
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const dateStr = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const rows: any[][] = [
    ['TALLY MASTER GSTIN UPDATE LIST (ROOT-CAUSE FIX)'],
    [`Client: ${companyName || 'GST Client'} | Generated: ${dateStr} | Ledgers to Update in Tally: ${records.length}`],
    [],
    [
      'Sr. No.',
      'Tally Ledger Name (Search & Alter)',
      'Current Tally GSTIN',
      'GSTR-2B Legal / Trade Name',
      'Correct GSTIN to Update in Tally',
      'State',
      'Registration Type',
      'Books Invoices',
      'Books Tax Impact (₹)',
      'Match Source',
      'Tally Update Status',
    ],
  ];

  records.forEach((rec, idx) => {
    rows.push([
      idx + 1,
      rec.sourceLedgerName,
      rec.currentSourceGstin,
      rec.targetLegalName,
      rec.targetGstin,
      rec.stateName,
      'Regular',
      rec.prInvoiceCount,
      rec.taxImpact,
      rec.matchInfo,
      'Pending in Tally',
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(rows);

  const titleStyle = {
    font: { bold: true, sz: 13, color: { rgb: '1E1B4B' } },
  };
  const subtitleStyle = {
    font: { italic: true, sz: 10, color: { rgb: '475569' } },
  };
  const headerStyle = {
    font: { bold: true, sz: 10, color: { rgb: 'FFFFFF' } },
    fill: { fgColor: { rgb: '312E81' } },
    alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: true },
    border: {
      top: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
      bottom: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
      left: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
      right: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
    },
  };
  const cellBorder = {
    top: { style: 'thin' as const, color: { rgb: 'E2E8F0' } },
    bottom: { style: 'thin' as const, color: { rgb: 'E2E8F0' } },
    left: { style: 'thin' as const, color: { rgb: 'E2E8F0' } },
    right: { style: 'thin' as const, color: { rgb: 'E2E8F0' } },
  };

  if (ws['A1']) ws['A1'].s = titleStyle;
  if (ws['A2']) ws['A2'].s = subtitleStyle;

  const colCount = 11;
  for (let c = 0; c < colCount; c++) {
    const addr = XLSX.utils.encode_cell({ r: 3, c });
    if (ws[addr]) ws[addr].s = headerStyle;
  }

  for (let r = 4; r < 4 + records.length; r++) {
    const isAlt = (r - 4) % 2 === 1;
    const baseFill = isAlt ? { fgColor: { rgb: 'F8FAFC' } } : undefined;
    for (let c = 0; c < colCount; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (!cell) continue;
      const isGstinCol = c === 4;
      const isOldGstinCol = c === 2;
      const isNumCol = c === 0 || c === 7 || c === 8;

      cell.s = {
        font: {
          sz: 10,
          bold: isGstinCol || c === 1,
          color: { rgb: isGstinCol ? '065F46' : isOldGstinCol ? '9F1239' : '0F172A' },
          name: isGstinCol || isOldGstinCol ? 'Consolas' : 'Calibri',
        },
        fill: isGstinCol
          ? { fgColor: { rgb: 'ECFDF5' } }
          : isOldGstinCol
          ? { fgColor: { rgb: 'FFF1F2' } }
          : baseFill,
        alignment: {
          horizontal: isNumCol ? (c === 0 || c === 7 ? 'center' : 'right') : 'left',
          vertical: 'center',
        },
        border: cellBorder,
        ...(c === 8 ? { numFmt: '#,##0' } : {}),
      };
    }
  }

  ws['!cols'] = [
    { wch: 8 },
    { wch: 38 },
    { wch: 26 },
    { wch: 38 },
    { wch: 22 },
    { wch: 24 },
    { wch: 16 },
    { wch: 14 },
    { wch: 18 },
    { wch: 30 },
    { wch: 18 },
  ];
  ws['!rows'] = [{ hpt: 22 }, { hpt: 18 }, { hpt: 8 }, { hpt: 28 }];
  ws['!autofilter'] = { ref: `A4:K${Math.max(4, 3 + records.length)}` };

  XLSX.utils.book_append_sheet(wb, ws, 'Tally GSTIN Fix List');

  // Sheet 2: Tally Prime Step-by-Step Guide (Zero Merges)
  const guideRows = [
    ['HOW TO UPDATE THESE GSTINs IN TALLY PRIME (1-TIME ROOT-CAUSE FIX)'],
    [],
    ['Step', 'Action in TallyPrime', 'Details'],
    [1, 'Open Alter Ledger', 'Gateway of Tally → Alter → Ledger → Search the name from Column B ("Tally Ledger Name").'],
    [2, 'Verify State', 'Under Mailing Details, set State to match Column F ("State").'],
    [3, 'Set Registration Type', 'Under Tax Registration Details, set Registration Type = Regular.'],
    [4, 'Paste Correct GSTIN', 'Copy the 15-digit GSTIN from Column E ("Correct GSTIN to Update in Tally") and paste into GSTIN/UIN.'],
    [5, 'Save (Ctrl+A)', 'Press Ctrl+A to save. Next month when you export Purchase Register, GSTIN will come automatically!'],
  ];
  const guideWs = XLSX.utils.aoa_to_sheet(guideRows);
  if (guideWs['A1']) guideWs['A1'].s = titleStyle;
  for (let c = 0; c < 3; c++) {
    const addr = XLSX.utils.encode_cell({ r: 2, c });
    if (guideWs[addr]) guideWs[addr].s = headerStyle;
  }
  guideWs['!cols'] = [{ wch: 8 }, { wch: 28 }, { wch: 88 }];
  XLSX.utils.book_append_sheet(wb, guideWs, 'Tally Update Steps');

  stripAllMerges(wb);
  return wb;
}

export function exportTallyGstinFixExcel(
  records: TallyGstinFixRecord[],
  companyName: string
): string {
  const cleanComp = (companyName || 'GST').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `${cleanComp}_Tally_GSTIN_Fix_List.xlsx`;
  const wb = buildTallyGstinFixWorkbook(records, companyName);
  XLSX.writeFile(wb, filename);
  return filename;
}
