/**
 * Local AI client. Talks to Ollama running on this PC (no API key, no cloud).
 * The model only suggests labels. Totals and tax amounts never come from the model.
 */

export const OLLAMA_URL = 'http://127.0.0.1:11434';
// Small model: this PC has about 8 GB RAM. The 7B model (4.7 GB) froze it while loading.
export const LOCAL_AI_MODEL = 'qwen2.5:3b';

export const TAX_CATEGORIES = ['CGST', 'SGST', 'IGST'] as const;
export const TAX_TYPES = ['Input', 'Output', 'RCM'] as const;

export type TaxCategory = (typeof TAX_CATEGORIES)[number];
export type TaxType = (typeof TAX_TYPES)[number];

export interface AiLedgerInput {
  name: string;
  group: string;
}

export interface AiLedgerSuggestion {
  name: string;
  isGst: boolean;
  category: TaxCategory;
  type: TaxType;
  /** Where the label came from: the user's earlier confirmations or the model. */
  source?: 'memory' | 'model';
}

/** A label the user confirmed earlier for this company, shown to the model as an example. */
export interface AiExample {
  name: string;
  group: string;
  category: TaxCategory;
  type: TaxType;
}

const BATCH_SIZE = 8;
const REQUEST_TIMEOUT_MS = 5 * 60_000;

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          is_gst: { type: 'boolean' },
          category: { type: 'string', enum: [...TAX_CATEGORIES] },
          type: { type: 'string', enum: [...TAX_TYPES] },
        },
        required: ['name', 'is_gst', 'category', 'type'],
      },
    },
  },
  required: ['items'],
};

const PROMPT_RULES = `You classify ledgers from an Indian TallyPrime chart of accounts (Duties & Taxes group).
For each ledger return:
- name: exactly as given.
- is_gst: true only for GST ledgers (CGST, SGST, IGST, RCM, ITC, GST payable). false for TDS, TCS, professional tax, etc.
- category: CGST, SGST or IGST. Use the name first, then the group path.
- type: Input = GST paid on purchases (ITC). Output = GST collected on sales. RCM = reverse charge.
Reply with JSON only: {"items":[...]}.`;

/** Turns the model's raw JSON text into validated suggestions. Unknown names are dropped. */
export function parseSuggestions(raw: string, requested: AiLedgerInput[]): AiLedgerSuggestion[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const items = (parsed as { items?: unknown })?.items;
  if (!Array.isArray(items)) return [];

  // Same key rule as normalizeLedgerName in aiMemory.ts: the model may collapse double spaces.
  const keyOf = (name: string) => name.replace(/\s+/g, ' ').trim().toUpperCase();
  const known = new Map(requested.map(r => [keyOf(r.name), r.name]));
  const out: AiLedgerSuggestion[] = [];
  for (const item of items) {
    const rec = item as Record<string, unknown>;
    const key = keyOf(String(rec.name ?? ''));
    const name = known.get(key);
    if (!name) continue;
    const category = String(rec.category ?? '').toUpperCase() as TaxCategory;
    const type = String(rec.type ?? '') as TaxType;
    if (!TAX_CATEGORIES.includes(category) || !TAX_TYPES.includes(type)) continue;
    out.push({ name, isGst: rec.is_gst === true, category, type });
  }
  return out;
}

/** True when Ollama answers on this PC. */
export async function isLocalAiRunning(): Promise<boolean> {
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function classifyBatch(batch: AiLedgerInput[], examples: AiExample[]): Promise<AiLedgerSuggestion[]> {
  const exampleText = examples.length
    ? `\n\nConfirmed examples from this company. Follow these choices for similar ledgers:\n${JSON.stringify(examples)}`
    : '';
  const prompt = `${PROMPT_RULES}${exampleText}\n\nLedgers:\n${JSON.stringify(batch)}`;
  const res = await fetch(`${OLLAMA_URL}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: LOCAL_AI_MODEL,
      prompt,
      stream: false,
      format: RESPONSE_SCHEMA,
      keep_alive: '1m',
      options: { temperature: 0, num_ctx: 2048 },
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Local AI returned ${res.status}`);
  const body = (await res.json()) as { response?: string };
  return parseSuggestions(body.response ?? '', batch);
}

/**
 * Classifies ledgers in small batches. onProgress reports how many batches are done.
 * Throws if Ollama is not reachable or the model is not pulled.
 */
export async function classifyTaxLedgersLocally(
  ledgers: AiLedgerInput[],
  onProgress?: (done: number, total: number) => void,
  examples: AiExample[] = []
): Promise<AiLedgerSuggestion[]> {
  const results: AiLedgerSuggestion[] = [];
  const batches: AiLedgerInput[][] = [];
  for (let i = 0; i < ledgers.length; i += BATCH_SIZE) batches.push(ledgers.slice(i, i + BATCH_SIZE));

  for (let i = 0; i < batches.length; i++) {
    results.push(...(await classifyBatch(batches[i], examples)));
    onProgress?.(i + 1, batches.length);
  }
  return results;
}
