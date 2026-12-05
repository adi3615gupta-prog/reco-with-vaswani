/**
 * Shared Monthly Audit data bundle. The website writes it from its JSON tables;
 * the desktop app imports it into SQLite (monthly_audit_routes.js). Keep the
 * table list and version in step with the desktop import.
 */

export type Row = Record<string, any>;

export const BUNDLE_FORMAT = 'finpulse-monthly-audit';
export const BUNDLE_VERSION = 1;

export const MONTHLY_AUDIT_TABLES: readonly string[] = [
  'monthly_audits',
  'audit_checklists',
  'audit_observations',
  'audit_pending_points',
  'audit_verification_data',
  'audit_voucher_samples',
  'monthly_audit_clients',
  'monthly_audit_cash_scans',
];

export interface Bundle {
  format: string;
  version: number;
  exportedAt: string;
  tables: Record<string, Row[]>;
}

/** Builds a bundle from the given tables, keeping only the Monthly Audit tables. */
export function buildBundle(tables: Record<string, Row[]>, now: Date = new Date()): Bundle {
  const kept: Record<string, Row[]> = {};
  for (const name of MONTHLY_AUDIT_TABLES) {
    if (tables[name]) kept[name] = tables[name];
  }
  return { format: BUNDLE_FORMAT, version: BUNDLE_VERSION, exportedAt: now.toISOString(), tables: kept };
}

/** Validates a bundle from JSON. Throws on wrong format or a version this app does not know. */
export function parseBundle(input: unknown): Bundle {
  const b = input as Partial<Bundle> | null;
  if (!b || b.format !== BUNDLE_FORMAT) throw new Error('Not a FinPulse Monthly Audit data file (wrong format).');
  if (typeof b.version !== 'number' || b.version > BUNDLE_VERSION) {
    throw new Error(`Unsupported data file version ${String(b.version)}. Update the app to open it.`);
  }
  const tables: Record<string, Row[]> = {};
  for (const name of MONTHLY_AUDIT_TABLES) {
    const rows = b.tables?.[name];
    if (Array.isArray(rows)) tables[name] = rows;
  }
  return { format: BUNDLE_FORMAT, version: b.version, exportedAt: String(b.exportedAt || ''), tables };
}

/** Merges by `id`: incoming rows replace existing ones; rows without an id are appended. */
export function mergeRows(existing: Row[], incoming: Row[]): Row[] {
  const out: Row[] = [];
  const index = new Map<string, number>();
  for (const row of existing) {
    if (row.id !== undefined && row.id !== null) index.set(String(row.id), out.length);
    out.push(row);
  }
  for (const row of incoming) {
    const key = row.id !== undefined && row.id !== null ? String(row.id) : null;
    if (key !== null && index.has(key)) {
      out[index.get(key) as number] = row;
    } else {
      if (key !== null) index.set(key, out.length);
      out.push(row);
    }
  }
  return out;
}
