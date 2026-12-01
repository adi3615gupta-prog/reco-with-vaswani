/**
 * One workbook can hold several portal sheets (GSTR-2B downloads: B2B, CDNR, ISD, IMPG ...).
 * Each recognised sheet becomes its own file with the right portal role, so the user can
 * drop one workbook instead of several.
 */
import * as XLSX from 'xlsx-js-style';

export interface PortalSheetItem {
  id: string;
  file: File;
  docType: string;
  sheet: string;
}

/** Input (GSTR-2B) portal sheets: exact sheet names -> reco portal role. */
export const GSTR2B_INPUT_SHEET_ROLES: Record<string, string> = {
  B2B: 'primary',
  CDNR: 'debit_note', // shown as "Portal Adjustments" in the Input reco
};

export interface SplitResult {
  items: PortalSheetItem[];
  skipped: string[]; // sheets in the workbook that this mode does not use
}

/** Returns null when the file is not a workbook with any recognised sheet. */
export async function splitPortalWorkbook(
  file: File,
  roles: Record<string, string>,
  newId: () => string
): Promise<SplitResult | null> {
  if (!/\.(xlsx|xls)$/i.test(file.name)) return null;
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const used = wb.SheetNames.filter(name => name in roles);
  if (used.length === 0) return null;

  const base = file.name.replace(/\.(xlsx|xls)$/i, '');
  const items = used.map(name => {
    const one = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(one, wb.Sheets[name], name);
    const bytes = XLSX.write(one, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const part = new File([bytes], `${base} - ${name}.xlsx`, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    return { id: newId(), file: part, docType: roles[name], sheet: name };
  });
  const skipped = wb.SheetNames.filter(name => !(name in roles));
  return { items, skipped };
}
