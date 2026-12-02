/**
 * Report builders call writeWorkbook() instead of XLSX.writeFile() directly.
 * Normally that downloads the file as before. While captureWorkbooks() runs, the
 * workbooks are collected (as base64) so the Save button can store them in the
 * Reco Data folder without changing the report code.
 */
import * as XLSX from 'xlsx-js-style';

export interface CapturedWorkbook {
  name: string;
  base64: string;
}

type Sink = (name: string, wb: XLSX.WorkBook) => void;
let sink: Sink | null = null;

export function writeWorkbook(wb: XLSX.WorkBook, name: string): void {
  if (sink) sink(name, wb);
  else XLSX.writeFile(wb, name);
}

export async function captureWorkbooks(run: () => void | Promise<void>): Promise<CapturedWorkbook[]> {
  const out: CapturedWorkbook[] = [];
  sink = (name, wb) => {
    out.push({ name, base64: XLSX.write(wb, { bookType: 'xlsx', type: 'base64', cellStyles: true }) as string });
  };
  try {
    await run();
  } finally {
    sink = null;
  }
  return out;
}

/** UTF-8 text to base64, safe for large strings (no spread into fromCharCode). */
export function textToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}
