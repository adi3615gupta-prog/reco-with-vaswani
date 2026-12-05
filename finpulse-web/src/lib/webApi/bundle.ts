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

/** Natural key per table; keep in step with BUNDLE_KEYS in monthly_audit_routes.js. */
export const BUNDLE_KEYS: Record<string, string[]> = {
  monthly_audits: ['id'],
  audit_checklists: ['id'],
  audit_observations: ['id'],
  audit_pending_points: ['id'],
  audit_verification_data: ['audit_id'],
  audit_voucher_samples: ['id'],
  monthly_audit_clients: ['id'],
  monthly_audit_cash_scans: ['client_gstin', 'fy'],
};

const keyOf = (row: Row, keys: string[]): string | null => {
  const parts = keys.map((k) => row[k]);
  return parts.every((v) => v !== undefined && v !== null) ? parts.map(String).join('\u0001') : null;
};

/** Merges by the table key: incoming rows replace existing ones; rows without a key are appended. */
export function mergeRows(existing: Row[], incoming: Row[], keys: string[] = ['id']): Row[] {
  const out: Row[] = [];
  const index = new Map<string, number>();
  for (const row of existing) {
    const key = keyOf(row, keys);
    if (key !== null) index.set(key, out.length);
    out.push(row);
  }
  for (const row of incoming) {
    const key = keyOf(row, keys);
    if (key !== null && index.has(key)) {
      out[index.get(key) as number] = row;
    } else {
      if (key !== null) index.set(key, out.length);
      out.push(row);
    }
  }
  return out;
}
