import { IS_WEB_BUILD } from './webBuild';
import { getApiBase, authHeaders } from './api';

export interface ChatMessage {
  role: 'user' | 'model';
  text: string;
}

export interface AiAssistantContext {
  clientName?: string;
  gstin?: string;
  fy?: string;
  module?: string;
  userName?: string;
}

export type GeminiContext = AiAssistantContext;

export interface AiAssistantStatus {
  configured: boolean;
  origin?: 'cloud_office' | 'cloud_global' | 'local_manual' | 'env' | string | null;
}

export type GeminiStatus = AiAssistantStatus;

export interface ChatMetaResponse {
  reply: string;
  fastPath?: boolean;
  matchedClients?: Array<{ gstin: string; name: string }>;
  target?: string;
  fy?: string;
  month?: string;
}

/**
 * Send user message with full metadata return (including instant fastPath flags).
 */
export async function sendChatMessageWithMeta(
  message: string,
  context: GeminiContext = {},
  history: ChatMessage[] = []
): Promise<ChatMetaResponse> {
  const res = await fetch(`${getApiBase()}/api/gemini/chat`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ message, context, history }),
  });

  const data = await res.json();
  if (!res.ok) {
    const errorMsg = data.error || `HTTP ${res.status}: Failed to get response from AI Assistant`;
    const err: any = new Error(errorMsg);
    err.unconfigured = data.unconfigured;
    err.status = res.status;
    throw err;
  }

  return {
    reply: (data.reply as string) || '',
    fastPath: Boolean(data.fastPath),
    matchedClients: data.matchedClients,
    target: data.target,
    fy: data.fy,
    month: data.month,
  };
}

/**
 * Send user message and conversation context to the backend AI Assistant chat API.
 */
export async function sendChatMessage(
  message: string,
  context: GeminiContext = {},
  history: ChatMessage[] = []
): Promise<string> {
  const meta = await sendChatMessageWithMeta(message, context, history);
  return meta.reply;
}

export interface DuplicatePartyAiInput {
  key: string;
  name: string;
  gstin: string;
  prCount: number;
  tbCount: number;
  totalDiff?: number;
}

export interface DuplicatePartyAiGroup {
  keys: string[];
  primaryKey?: string;
  confidence: number;
  reason: string;
}

/**
 * Ask Gemini AI backend to detect subtle duplicate counterparties (Trade vs Legal names, abbreviations, typos).
 */
export async function findDuplicatePartiesWithAi(
  parties: DuplicatePartyAiInput[]
): Promise<{ groups: DuplicatePartyAiGroup[]; unconfigured?: boolean }> {
  const res = await fetch(`${getApiBase()}/api/gemini/find-duplicate-parties`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ parties }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data.error || `HTTP ${res.status}: Failed to scan duplicate parties with AI`);
    err.unconfigured = Boolean(data.unconfigured);
    err.status = res.status;
    throw err;
  }

  return {
    groups: Array.isArray(data.groups) ? data.groups : [],
  };
}

/**
 * Check if the AI Assistant API key has been configured in the backend and return origin telemetry.
 */
export async function getGeminiStatus(): Promise<GeminiStatus> {
  if (IS_WEB_BUILD) return { configured: false, origin: null }; // no local server on the website
  try {
    const res = await fetch(`${getApiBase()}/api/gemini/status`, {
      headers: authHeaders(),
    });
    if (!res.ok) return { configured: false, origin: null };
    return await res.json();
  } catch (err) {
    console.warn('[AI API] Failed to fetch status:', err);
    return { configured: false, origin: null };
  }
}
export const getAiStatus = getGeminiStatus;

/**
 * Persist the AI activation key in the backend SQLite app_config table locally.
 */
export async function saveGeminiApiKey(apiKey: string): Promise<{ ok: boolean; message?: string; origin?: string }> {
  const res = await fetch(`${getApiBase()}/api/gemini/config`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ apiKey }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to save AI activation key');
  }

  return data;
}
export const saveAiApiKey = saveGeminiApiKey;

/**
 * Trigger immediate cloud synchronization of the AI key from Centralized License.
 */
export async function syncGeminiFromCloud(): Promise<{
  ok: boolean;
  configured: boolean;
  origin?: 'cloud_office' | 'cloud_global' | string;
  message?: string;
  error?: string;
}> {
  const res = await fetch(`${getApiBase()}/api/gemini/sync-cloud`, {
    method: 'POST',
    headers: authHeaders(),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to sync AI activation key from Cloud License');
  }

  return data;
}
export const syncAiFromCloud = syncGeminiFromCloud;

/**
 * Push AI key to Centralized Cloud for centralized office or global distribution.
 */
export async function pushGeminiToCloud(
  apiKey: string,
  scope: 'office' | 'global' = 'office'
): Promise<{ ok: boolean; origin?: string; message: string }> {
  const res = await fetch(`${getApiBase()}/api/gemini/push-cloud`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ apiKey, scope }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to push AI key to Cloud');
  }

  return data;
}
export const pushAiToCloud = pushGeminiToCloud;

/**
 * Action target to human-readable label and navigation route mapping.
 */
export const ACTION_NAV_TARGETS: Record<string, { label: string; tabId?: string; route?: string; isControl?: boolean }> = {
  reco: { label: 'Open 2B vs Books Reco', route: 'reco' },
  ims: { label: 'Open IMS Decision Hub', route: 'returns', tabId: 'ims' },
  '3b': { label: 'Open GSTR-3B Working Sheet', route: 'returns', tabId: 'gstr3b' },
  reversal: { label: 'Open GSTR-3B Table 4(B) Reversals & Allocations', route: 'returns', tabId: 'gstr3b' },
  reversals: { label: 'Open GSTR-3B Table 4(B) Reversals & Allocations', route: 'returns', tabId: 'gstr3b' },
  view_allocations: { label: 'Open GSTR-3B Table 4(B) Reversals & Allocations', route: 'returns', tabId: 'gstr3b' },
  matrix: { label: 'Open 12-Month Comparative FY Matrix', route: 'returns', tabId: 'matrix' },
  export_excel: { label: 'Download GSTR-3B Working Excel', route: 'returns', tabId: 'gstr3b', isControl: true },
  export_pdf: { label: 'Download GSTR-3B Statement PDF', route: 'returns', tabId: 'gstr3b', isControl: true },
  toggle_edit: { label: 'Toggle Working Sheet Edit Mode', route: 'returns', tabId: 'gstr3b', isControl: true },
  lock_sheet: { label: 'Lock Active Month Working Sheet', route: 'returns', tabId: 'gstr3b', isControl: true },
  gstr1: { label: 'Open GSTR-1 Sales Console', route: 'returns', tabId: 'gstr1' },
  notices: { label: 'Open Notices & Orders Suite', route: 'notices' },
  tds: { label: 'Open TDS Consolidator', route: 'tds-reco' },
  tally: { label: 'Open Tally Direct Bridge', route: 'tally-direct' },
  incometax: { label: 'Open Income Tax Engine', route: 'income-tax' },
  cma: { label: 'Open Bank CMA Appraisal', route: 'bank-cma' },
  bankcma: { label: 'Open Bank CMA Appraisal', route: 'bank-cma' },
  finstatements: { label: 'Open Schedule III Financial Statements', route: 'fin-statements' },
  audit: { label: 'Open Statutory Audit Suite', route: 'audit' },
  clause44: { label: 'Open Tax Audit Clause 44', route: 'clause44' },
  settings: { label: 'Open Settings', route: 'settings' },
};

export interface ParsedAction {
  target: string;
  label: string;
  gstin?: string;
  clientName?: string;
  fy?: string;
  month?: string;
  isControlAction?: boolean;
}

/**
 * Standardize financial year strings (e.g. "26-27", "2026-27", "2627") to "2026-27".
 */
export function normalizeActionFy(input?: string): string | undefined {
  if (!input) return undefined;
  const trimmed = input.trim();
  const m = trimmed.match(/^(?:20)?(\d{2})[-/]?(\d{2}|\d{4})$/);
  if (m) {
    const start = m[1];
    const end = m[2].length === 4 ? m[2].slice(-2) : m[2];
    return `20${start}-${end}`;
  }
  return trimmed;
}

/**
 * Standardize month names (e.g. "sept", "sep", "09", "september") to Titlecase "September".
 */
export function normalizeActionMonth(input?: string): string | undefined {
  if (!input) return undefined;
  const clean = input.trim().toLowerCase();
  const map: Record<string, string> = {
    jan: 'January', january: 'January', '01': 'January', '1': 'January',
    feb: 'February', february: 'February', '02': 'February', '2': 'February',
    mar: 'March', march: 'March', '03': 'March', '3': 'March',
    apr: 'April', april: 'April', '04': 'April', '4': 'April',
    may: 'May', '05': 'May', '5': 'May',
    jun: 'June', june: 'June', '06': 'June', '6': 'June',
    jul: 'July', july: 'July', '07': 'July', '7': 'July',
    aug: 'August', august: 'August', '08': 'August', '8': 'August',
    sep: 'September', sept: 'September', september: 'September', '09': 'September', '9': 'September',
    oct: 'October', october: 'October', '10': 'October',
    nov: 'November', november: 'November', '11': 'November',
    dec: 'December', december: 'December', '12': 'December',
  };
  return map[clean] || (clean.length > 0 ? clean.charAt(0).toUpperCase() + clean.slice(1) : undefined);
}

/**
 * Trigger direct software control action across all mounted components.
 */
export function triggerSoftwareAction(detail: {
  action: string;
  target?: string;
  gstin?: string;
  clientName?: string;
  fy?: string;
  month?: string;
}) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('software-action', { detail }));
}

/**
 * Parse [ACTION:navigate:<target>] or [ACTION:control:<target>] tags with optional :gstin, :fy, and :month parameters.
 * Examples:
 *   [ACTION:navigate:3b]
 *   [ACTION:navigate:3b:27AAGCD4105L1ZO]
 *   [ACTION:navigate:reversal:27AAGCD4105L1ZO:2026-27:September]
 *   [ACTION:control:export_excel:27AAGCD4105L1ZO:2026-27:September]
 *   [ACTION:control:toggle_edit]
 */
export function extractActionTags(rawText: string): {
  cleanText: string;
  actions: ParsedAction[];
} {
  const actions: ParsedAction[] = [];
  const regex = /\[ACTION:(navigate|control):([^\]]+)\]/gi;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawText)) !== null) {
    const actionType = match[1].toLowerCase();
    const rawContent = match[2].trim();
    const parts = rawContent.split(':').map(p => p.trim());
    if (parts.length === 0) continue;

    const targetKey = parts[0].toLowerCase();
    const targetInfo = ACTION_NAV_TARGETS[targetKey];
    if (!targetInfo) continue;

    let gstinParam: string | undefined;
    let fyParam: string | undefined;
    let monthParam: string | undefined;

    for (let i = 1; i < parts.length; i++) {
      const part = parts[i];
      if (!part) continue;

      // 1. Check if FY (e.g. 26-27, 2026-27, 2024-25)
      if (!fyParam && /^(?:20)?\d{2}[-/]?\d{2}$/.test(part)) {
        fyParam = normalizeActionFy(part);
        continue;
      }

      // 2. Check if Month (e.g. sept, sep, september, october, 09, etc.)
      const isMonthToken = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december|0[1-9]|1[0-2])$/i.test(part);
      if (!monthParam && isMonthToken) {
        monthParam = normalizeActionMonth(part);
        continue;
      }

      // 3. Otherwise if length >= 8, treat as GSTIN/Client identifier
      if (!gstinParam && part.length >= 8) {
        gstinParam = part.toUpperCase();
        continue;
      }
    }

    const isControlAction = actionType === 'control' || Boolean(targetInfo.isControl);
    const actionKey = [targetKey, gstinParam, fyParam, monthParam].filter(Boolean).join(':');
    if (!actions.some(a => [a.target, a.gstin, a.fy, a.month].filter(Boolean).join(':') === actionKey)) {
      let label = targetInfo.label;
      const contextTags: string[] = [];
      if (gstinParam) contextTags.push(gstinParam);
      if (monthParam) contextTags.push(monthParam);
      if (fyParam) contextTags.push(fyParam);

      if (contextTags.length > 0) {
        label = `${targetInfo.label} (${contextTags.join(' • ')})`;
      }

      actions.push({
        target: targetKey,
        label,
        gstin: gstinParam,
        fy: fyParam,
        month: monthParam,
        isControlAction,
      });
    }
  }

  // Remove the action tags from the display text for clean reading
  const cleanText = rawText.replace(regex, '').trim();

  return { cleanText, actions };
}
