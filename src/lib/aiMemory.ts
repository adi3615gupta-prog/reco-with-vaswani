/**
 * Per-company memory of ledger labels the user confirmed (ticked or changed).
 * Stored only on this PC (localStorage). The model is never retrained; this memory
 * is used as direct answers and as examples in the prompt.
 */
import type { AiExample, AiLedgerInput, TaxCategory, TaxType } from './localAi';

export interface RememberedLabel {
  name: string;
  group: string;
  category: TaxCategory;
  type: TaxType;
}

/** Keyed by normalizeLedgerName(). */
export type LabelMemory = Record<string, RememberedLabel>;

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const storageKey = (company: string) => `tallyAiLedgerMemory_${company.trim() || 'default'}`;

export const normalizeLedgerName = (name: string) => name.replace(/\s+/g, ' ').trim().toUpperCase();

export function loadLabelMemory(company: string, store: KeyValueStore = localStorage): LabelMemory {
  try {
    const parsed: unknown = JSON.parse(store.getItem(storageKey(company)) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as LabelMemory) : {};
  } catch {
    return {};
  }
}

function saveLabelMemory(company: string, memory: LabelMemory, store: KeyValueStore) {
  store.setItem(storageKey(company), JSON.stringify(memory));
}

export function rememberLabel(company: string, label: RememberedLabel, store: KeyValueStore = localStorage) {
  const memory = loadLabelMemory(company, store);
  const key = normalizeLedgerName(label.name);
  // Delete first so a re-confirmed ledger moves to the end (object keys keep insertion order).
  delete memory[key];
  memory[key] = label;
  saveLabelMemory(company, memory, store);
}

export function forgetLabel(company: string, name: string, store: KeyValueStore = localStorage) {
  const memory = loadLabelMemory(company, store);
  delete memory[normalizeLedgerName(name)];
  saveLabelMemory(company, memory, store);
}

export function clearLabelMemory(company: string, store: KeyValueStore = localStorage) {
  store.removeItem(storageKey(company));
}

/** Most recent confirmations, capped so the prompt stays small. */
export function memoryExamples(memory: LabelMemory, limit = 20): AiExample[] {
  return Object.values(memory)
    .slice(-limit)
    .map(({ name, group, category, type }) => ({ name, group, category, type }));
}

/** Splits ledgers into ones answered from memory and ones the model still has to classify. */
export function splitByMemory(ledgers: AiLedgerInput[], memory: LabelMemory) {
  const remembered: { ledger: AiLedgerInput; label: RememberedLabel }[] = [];
  const unknown: AiLedgerInput[] = [];
  for (const ledger of ledgers) {
    const label = memory[normalizeLedgerName(ledger.name)];
    if (label) remembered.push({ ledger, label });
    else unknown.push(ledger);
  }
  return { remembered, unknown };
}
