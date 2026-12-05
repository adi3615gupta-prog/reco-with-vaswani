export {};
/**
 * tallyApi.ts — Standalone Tally XML HTTP API connector.
 * 
 * Connects to TallyPrime running on localhost via its XML API (default port 9000).
 * Fetches Purchase / Sales / Journal / Credit Note / Debit Note vouchers
 * and transforms them into a flat array that can be directly fed into the 
 * GST Consolidator's reconciliation engine.
 * 
 * ═══════════════════════════════════════════════════════════════
 * THIS FILE IS A COMPLETELY NEW MODULE.
 * IT DOES NOT MODIFY ANY EXISTING FILE.
 * ═══════════════════════════════════════════════════════════════
 */

// ─── Types ───────────────────────────────────────────────────

export type TallyVoucherType =
  | 'Purchase'
  | 'Sales'
  | 'Journal'
  | 'Credit Note'
  | 'Debit Note'
  | 'Payment';

export interface TallyConnectionConfig {
  host: string;   // e.g. "localhost"
  port: number;   // e.g. 9000
  company?: string; // optional company name filter
}

export interface TallyFlatVoucher {
  voucherType: string;
  voucherNumber: string;
  date: string;
  partyName: string;
  gstin: string;
  invoiceNo: string;
  igst: number;
  cgst: number;
  sgst: number;
  taxableValue: number;
  totalAmount: number;
  anomalies: string[];
  taxLedgersBreakdown: { ledgerName: string; amount: number; category: string; type: string }[];
  debugLog?: string;
  originalVoucherType?: string;
  cgstLedger?: string;
  sgstLedger?: string;
  igstLedger?: string;
  // New field: list of ledger names involved in this voucher (for UI filtering)
  ledgerNames?: string[];
}

export interface TallyCompanyInfo {
  name: string;
  companyName?: string;
  formalName?: string;
  guid?: string;
  address: string;
  gstin: string;
  state: string;
  financialYear: string;
}

export function extractLedgerNameFromBlock(tagHeader: string, blockContent: string): string {
  const attrMatch = tagHeader.match(/NAME="([^"]+)"/i);
  if (attrMatch && attrMatch[1].trim()) {
    return unescapeXml(attrMatch[1]).replace(/\s+/g, ' ').trim();
  }
  const listMatch = blockContent.match(/<NAME\.LIST[^>]*>[\s\S]*?<NAME\b[^>]*>([^<]+)<\/NAME>/i);
  if (listMatch && listMatch[1].trim()) {
    return unescapeXml(listMatch[1]).replace(/\s+/g, ' ').trim();
  }
  const tagMatch = blockContent.match(/<NAME\b[^>]*>([^<]+)<\/NAME>/i);
  if (tagMatch && tagMatch[1].trim()) {
    return unescapeXml(tagMatch[1]).replace(/\s+/g, ' ').trim();
  }
  return '';
}

// ─── XML Request Builders ────────────────────────────────────

function buildCompanyInfoXml(): string {
  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>ListOfCompanies</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="ListOfCompanies">
            <TYPE>Company</TYPE>
            <NATIVEMETHOD>Name</NATIVEMETHOD>
            <NATIVEMETHOD>Address</NATIVEMETHOD>
            <NATIVEMETHOD>GSTIN</NATIVEMETHOD>
            <NATIVEMETHOD>State</NATIVEMETHOD>
            <NATIVEMETHOD>BooksFrom</NATIVEMETHOD>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

export function formatToTallyDate(dateStr: string): string {
  if (!dateStr) return '';
  const clean = dateStr.trim();
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(clean)) {
    const parts = clean.split(/[-/]/);
    return `${parts[0]}${parts[1].padStart(2, '0')}${parts[2].padStart(2, '0')}`;
  }
  if (/^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(clean)) {
    const parts = clean.split(/[-/]/);
    return `${parts[2]}${parts[1].padStart(2, '0')}${parts[0].padStart(2, '0')}`;
  }
  return clean.replace(/[^0-9]/g, '');
}

function buildVoucherNumberQueryXml(voucherType: string, fromDate: string, toDate: string): string {
  const from = formatToTallyDate(fromDate);
  const to = formatToTallyDate(toDate);
  const baseName = voucherType.replace(/[\s&]/g, '');
  const collName = `VoucherNumbers_${baseName}`;

  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>${collName}</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVFROMDATE>${from}</SVFROMDATE>
        <SVTODATE>${to}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="${collName}">
            <TYPE>Voucher</TYPE>
            <FILTER>IsMyVoucherType</FILTER>
            <FETCH>VoucherNumber, Date, VoucherTypeName, GUID, Narration, PartyLedgerName</FETCH>
          </COLLECTION>
          <SYSTEM TYPE="FORMULAS" NAME="IsMyVoucherType">
            $VoucherTypeName = "${escapeXml(voucherType)}" AND NOT $IsCancelled AND NOT $IsOptional
          </SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

function buildForensicVoucherQueryXml(voucherType: string, fromDate: string, toDate: string): string {
  const from = formatToTallyDate(fromDate);
  const to = formatToTallyDate(toDate);
  const baseName = voucherType.replace(/[\s&]/g, '');
  const collName = `VoucherNumbers_Forensic_${baseName}`;

  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>${collName}</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVFROMDATE>${from}</SVFROMDATE>
        <SVTODATE>${to}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="${collName}">
            <TYPE>Voucher</TYPE>
            <FILTER>IsMyVoucherTypeForensic</FILTER>
            <FETCH>VoucherNumber, Date, VoucherTypeName, GUID, Narration, PartyLedgerName, Amount, IsCancelled, IsOptional, IsDeemedPositive</FETCH>
          </COLLECTION>
          <SYSTEM TYPE="FORMULAS" NAME="IsMyVoucherTypeForensic">
            ($$Is${voucherType.replace(/\s/g, '')}:$VoucherTypeName OR $VoucherTypeName = "${escapeXml(voucherType)}")
          </SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

function buildVoucherQueryXml(voucherTypes: string[], fromDate: string, toDate: string): string {
  // Convert any date format to YYYYMMDD for Tally
  const from = formatToTallyDate(fromDate);
  const to = formatToTallyDate(toDate);

  const baseName = voucherTypes[0].replace(/[\s&]/g, '');
  const collName = `MyLedgerEntries_${baseName}`;
  const srcCollName = `MyVouchers_${baseName}`;
  const filterName = `Is${baseName}`;

  const typesCondition = voucherTypes.map(t => {
    const tUpper = t.toUpperCase();
    if (tUpper === 'PURCHASE') return `($$IsPurchase:$VoucherTypeName OR $VoucherTypeName = "${t}")`;
    if (tUpper === 'JOURNAL') return `($$IsJournal:$VoucherTypeName OR $VoucherTypeName = "${t}")`;
    if (tUpper === 'PAYMENT') return `($$IsPayment:$VoucherTypeName OR $VoucherTypeName = "${t}")`;
    if (tUpper === 'SALES') return `($$IsSales:$VoucherTypeName OR $VoucherTypeName = "${t}")`;
    if (tUpper === 'RECEIPT') return `($$IsReceipt:$VoucherTypeName OR $VoucherTypeName = "${t}")`;
    if (tUpper === 'CREDIT NOTE') return `($$IsCreditNote:$VoucherTypeName OR $VoucherTypeName = "${t}")`;
    if (tUpper === 'DEBIT NOTE') return `($$IsDebitNote:$VoucherTypeName OR $VoucherTypeName = "${t}")`;
    if (tUpper === 'CONTRA') return `($$IsContra:$VoucherTypeName OR $VoucherTypeName = "${t}")`;
    return `$VoucherTypeName = "${t}"`;
  }).join(' OR ');

  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>${collName}</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVFROMDATE>${from}</SVFROMDATE>
        <SVTODATE>${to}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="${srcCollName}">
            <TYPE>Voucher</TYPE>
            <FILTER>${filterName}</FILTER>
          </COLLECTION>
          <SYSTEM TYPE="FORMULAS" NAME="${filterName}">(${typesCondition}) AND NOT $IsCancelled AND NOT $IsOptional</SYSTEM>
          
          <COLLECTION NAME="${collName}">
            <SOURCECOLLECTION>${srcCollName}</SOURCECOLLECTION>
            <WALK>AllLedgerEntries</WALK>
            <COMPUTE>Guid : $..GUID</COMPUTE>
            <COMPUTE>VchDate : $..Date</COMPUTE>
            <COMPUTE>VchNumber : $..VoucherNumber</COMPUTE>
            <COMPUTE>VchType : $..VoucherTypeName</COMPUTE>
            <COMPUTE>PartyGSTIN : $..PartyGSTIN</COMPUTE>
            <COMPUTE>ConsigneeGSTIN : $..ConsigneeGSTIN</COMPUTE>
            <COMPUTE>BasicBuyerName : $..BasicBuyerName</COMPUTE>
            <COMPUTE>PartyName : $..PartyLedgerName</COMPUTE>
            <COMPUTE>Reference : $..Reference</COMPUTE>
            <COMPUTE>LedgerName : $LedgerName</COMPUTE>
            <COMPUTE>Amount : $Amount</COMPUTE>
            <COMPUTE>IsDeemedPositive : $IsDeemedPositive</COMPUTE>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

function buildGroupsXml(): string {
  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>List of Groups</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="List of Groups">
            <TYPE>Group</TYPE>
            <FETCH>Name, Parent</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

function buildLedgerGstinXml(): string {
  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>MyLedgerMaster</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="MyLedgerMaster">
            <TYPE>Ledger</TYPE>
                    <FETCH>Name, Parent, PartyGSTIN, GSTRegistrationType, IncomeTaxNumber, PartxPan, LEDGSTREGDETAILS.LIST.*</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

// ─── XML Response Parsers ────────────────────────────────────

function parseXml(xmlStr: string): Document {
  // Tally often exports unescaped '&' in ledger names, which breaks DOMParser.
  // We need to escape them properly without breaking valid XML entities
  let sanitized = xmlStr.replace(/&(?!amp;|lt;|gt;|quot;|apos;|#x?\d+;)/g, '&amp;');

  // Clean invalid XML 1.0 control character entities (like &#4;)
  // XML 1.0 permits only 0x09, 0x0A, 0x0D, and 0x20-0xD7FF, 0xE000-0xFFFD, 0x10000-0x10FFFF.
  // We strip character entities representing character codes < 32 except 9, 10, and 13.
  sanitized = sanitized.replace(/&#(\d+);/g, (_, dec) => {
    const num = parseInt(dec, 10);
    if (num === 9 || num === 10 || num === 13 || num >= 32) return `&#${dec};`;
    return '';
  }).replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
    const num = parseInt(hex, 16);
    if (num === 9 || num === 10 || num === 13 || num >= 32) return `&#x${hex};`;
    return '';
  });

  const parser = new DOMParser();
  const doc = parser.parseFromString(sanitized, 'text/xml');
  const errorNode = doc.querySelector('parsererror');
  if (errorNode) {
    console.error("XML Parsing Error detected:", errorNode.textContent);
    console.error("Snippet of failed XML:", sanitized.substring(0, 500) + "...");
    throw new Error("XML parsing failed: " + errorNode.textContent);
  }
  return doc;
}

export function unescapeXml(safe: string): string {
  if (!safe) return '';
  return safe
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function escapeXml(unsafe: string): string {
  if (!unsafe) return '';
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}


function getTextContent(el: Element | null, tag: string): string {
  if (!el) return '';
  // Tally native collections often export Name as an attribute rather than a child tag
  if (el.hasAttribute(tag)) {
    return el.getAttribute(tag) || '';
  }
  let child = el.getElementsByTagName(tag)[0];
  if (!child) {
    child = el.getElementsByTagName(tag.toUpperCase())[0];
  }
  if (!child) {
    child = el.getElementsByTagName(tag.toLowerCase())[0];
  }
  return child?.textContent?.trim() || '';
}

function getAllElements(el: Element | Document, tag: string): Element[] {
  return Array.from(el.getElementsByTagName(tag));
}

function tallyDateToISO(tallyDate: string): string {
  // Tally returns dates like "20260415" → "2026-04-15"
  if (!tallyDate || tallyDate.length < 8) return tallyDate;
  const clean = tallyDate.replace(/[^0-9]/g, '');
  if (clean.length >= 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  }
  return tallyDate;
}

function safeNum(val: string | undefined | null): number {
  if (!val) return 0;
  const cleaned = val.replace(/[₹,\s]/g, '').replace(/Dr|Cr/gi, '').trim();
  const n = parseFloat(cleaned);
  return isNaN(n) ? 0 : Math.abs(n);
}

// ─── Core API Functions ──────────────────────────────────────

export const DEFAULT_CONFIG: TallyConnectionConfig = {
  host: 'localhost',
  port: 9000,
};

import { getApiBase, getToken, safeApiFetch } from '@/lib/api';
import { resolveInvoiceNumbers } from '@/lib/tallyInvoiceNo';
import { IS_WEB_BUILD } from '@/lib/webBuild';

/** Toast text when Tally does not answer: on the website the usual cause is the missing extension. */
export const tallyOfflineHint = (port: number): string =>
  IS_WEB_BUILD && document.documentElement.dataset.finpulseTallyBridge !== '1'
    ? '"FinPulse Tally Bridge" Chrome extension install karein, phir page reload karein.'
    : `TallyPrime is not responding on port ${port}. Make sure Tally is open and set as Server.`;

/** Website only: send the XML through the "FinPulse Tally Bridge" Chrome extension (tally-bridge-extension/). */
function sendViaTallyBridge(xml: string, port: number, timeoutMs: number): Promise<string> {
  if (document.documentElement.dataset.finpulseTallyBridge !== '1') {
    return Promise.reject(new Error('Tally se judne ke liye "FinPulse Tally Bridge" Chrome extension install karein, phir page reload karein.'));
  }
  const id = `${Date.now()}-${Math.random()}`;
  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (event.source !== window || !msg || msg.type !== 'FINPULSE_TALLY_RESPONSE' || msg.id !== id) return;
      window.removeEventListener('message', onMessage);
      if (msg.ok) resolve(msg.text);
      else if (msg.error === 'timeout') reject(new Error(`Tally connection timed out (${Math.round(timeoutMs / 1000)}s limit). Ensure TallyPrime is open, responsive, and no dialog popups are active.`));
      else reject(new Error(`Tally connection failed. Is TallyPrime running on port ${port}? (${msg.error})`));
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ type: 'FINPULSE_TALLY_REQUEST', id, xml, port, timeoutMs }, window.location.origin);
  });
}

export async function sendTallyRequest(
  xml: string,
  config: TallyConnectionConfig = DEFAULT_CONFIG,
  timeoutMs = 15000
): Promise<string> {
  if (typeof process !== 'undefined' && process.env.NODE_ENV === 'test') { timeoutMs = Math.min(timeoutMs, 500); }
  if (IS_WEB_BUILD) return sendViaTallyBridge(xml, config.port || 9000, timeoutMs);
  // In Electron, make the request via IPC to the Node.js main process to bypass CORS restrictions (webSecurity is enabled).
  // For Web Clients, we proxy the request through the Express backend so it can hit Tally running on the Server PC.
  const isElectron = typeof window !== 'undefined' && !!(window as any).electronAPI;

  if (isElectron && (window as any).electronAPI?.fetchTallyData) {
    try {
      const responseText = await (window as any).electronAPI.fetchTallyData(config.port, xml);
      return responseText;
    } catch (err) {
      throw new Error(`Tally connection failed. Is TallyPrime running on port ${config.port}? Error: ${err}`);
    }
  }

  const isDev = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.DEV : true;
  let url = `http://${config.host || 'localhost'}:${config.port}`;

  if (!isElectron) {
    const isBrowser = typeof window !== 'undefined' && !isElectron;
    if (isBrowser) {
      // Route through Express backend proxy (/api/tally-proxy) which gracefully handles offline Tally without noisy Vite proxy errors
      url = `${getApiBase()}/api/tally-proxy`;
    }
  }

  let controller: AbortController | null = null;
  let timeoutId: any = null;
  try {
    if (typeof AbortController !== 'undefined') {
      controller = new AbortController();
      timeoutId = setTimeout(() => controller?.abort(), timeoutMs);
    }
  } catch (e) {}

  try {
    const port = config.port || 9000;
    const reqHeaders: Record<string, string> = {
      'Content-Type': 'text/xml; charset=utf-8',
      'x-tally-port': port.toString()
    };
    const token = getToken();
    if (token && token !== 'null' && token !== 'undefined') {
      reqHeaders['Authorization'] = `Bearer ${token}`;
    }

    const fetchOptions: RequestInit = {
      method: 'POST',
      headers: reqHeaders,
      body: xml
    };

    if (controller && controller.signal) {
      fetchOptions.signal = controller.signal as any;
    }

    let response: Response;
    try {
      response = (typeof window !== 'undefined' && !isElectron) ? await safeApiFetch('/api/tally-proxy', fetchOptions) : await fetch(url, fetchOptions);
    } catch (fetchErr: any) {
      if (typeof window !== 'undefined' && !isElectron) {
        if (port === 9000) {
          try {
            const fallbackResp = await fetch('/tally-api', {
              method: 'POST',
              headers: { 'Content-Type': 'text/xml; charset=utf-8' },
              body: xml,
              signal: controller?.signal as any
            });
            if (fallbackResp.ok) {
              if (timeoutId) clearTimeout(timeoutId);
              return await fallbackResp.text();
            }
          } catch {}
        }
        try {
          const fallbackResp2 = await safeApiFetch('/api/tally-proxy', fetchOptions);
          if (fallbackResp2.ok) {
            if (timeoutId) clearTimeout(timeoutId);
            return await fallbackResp2.text();
          }
        } catch {}
      }
      throw fetchErr;
    }

    if (timeoutId) clearTimeout(timeoutId);

    if (!response.ok) {
      if (typeof window !== 'undefined' && !isElectron && port === 9000) {
        try {
          const fallbackResp = await fetch('/tally-api', {
            method: 'POST',
            headers: { 'Content-Type': 'text/xml; charset=utf-8' },
            body: xml,
            signal: controller?.signal as any
          });
          if (fallbackResp.ok) {
            return await fallbackResp.text();
          }
        } catch {}
      }
      throw new Error(`Tally connection failed (HTTP ${response.status}). Is TallyPrime running on port ${config.port}?`);
    }

    return response.text();
  } catch (err: any) {
    if (timeoutId) clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      const limitSec = Math.round(timeoutMs / 1000);
      throw new Error(`Tally connection timed out (${limitSec}s limit). Ensure TallyPrime is open, responsive, and no dialog popups are active.`);
    }
    throw err;
  }
}

/** Check if Tally is reachable */
export async function pingTally(config: TallyConnectionConfig = DEFAULT_CONFIG): Promise<boolean> {
  try {
    const xml = buildCompanyInfoXml();
    const resp = await sendTallyRequest(xml, config, 3000);
    return resp.includes('COMPANY') || resp.includes('NAME');
  } catch {
    return false;
  }
}

/** Fetch company info from the active Tally company */
export async function fetchCompanyInfo(config: TallyConnectionConfig = DEFAULT_CONFIG): Promise<TallyCompanyInfo> {
  const xml = buildCompanyInfoXml();
  const resp = await sendTallyRequest(xml, config, 5000);
  const doc = parseXml(resp);

  const companies = getAllElements(doc, 'COMPANY');
  const co = companies.find(c => c.getAttribute('NAME')) || companies[0];

  return {
    name: getTextContent(co, 'NAME') || getTextContent(co, 'COMPANYNAME') || co?.getAttribute('NAME') || 'Unknown',
    companyName: getTextContent(co, 'NAME') || getTextContent(co, 'COMPANYNAME') || co?.getAttribute('NAME') || 'Unknown',
    formalName: getTextContent(co, 'FORMALNAME') || getTextContent(co, 'NAME') || '',
    guid: getTextContent(co, 'GUID') || '',
    address: getTextContent(co, 'ADDRESS') || '',
    gstin: getTextContent(co, 'GSTIN') || '',
    state: getTextContent(co, 'STATE') || '',
    financialYear: getTextContent(co, 'BOOKSFROM') || '',
  };
}

export interface TaxLedgerInfo {
  gstin: string;
  isITC: boolean;
  isOutput: boolean;
  isRCM: boolean;
  taxCategory: 'CGST' | 'SGST' | 'IGST' | null;
}

export interface TallyMetadata {
  gstinMap: Map<string, string>;
  taxMap: Map<string, TaxLedgerInfo>;
  panMap: Map<string, string>;
  groupParentMap: Map<string, string>;
  ledgerParentMap: Map<string, string>;
  /** UPPER-CASE key -> original display name (group names / ledger names) */
  groupDisplayNames?: Map<string, string>;
  ledgerDisplayNames?: Map<string, string>;
}

/**
 * Tally returns some names/parents with control-character entities (e.g. "&#4; Primary").
 * Reduce them to clean display text; the root pseudo-group "Primary" becomes an empty parent.
 */
function cleanTallyName(raw: string): string {
  return unescapeXml(raw)
    .replace(/[\u0000-\u001F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Fetch GSTIN and Tax Classification mapping for all ledgers */
let metadataCachePromise: Promise<TallyMetadata> | null = null;

export async function fetchTallyMetadata(
  config: TallyConnectionConfig = DEFAULT_CONFIG,
  customInputTaxGroups: string[] = ['ITC', 'DUTIES & TAXES', 'DUTIES AND TAXES', 'INPUT'],
  customOutputTaxGroups: string[] = ['OUTPUT', 'DUTIES & TAXES', 'DUTIES AND TAXES'],
  customTaxLedgers: { name: string, category: 'CGST' | 'SGST' | 'IGST', type: 'Input' | 'Output' | 'RCM' }[] = []
): Promise<TallyMetadata> {
  if (metadataCachePromise) {
    return metadataCachePromise;
  }

  metadataCachePromise = (async () => {
    // 1. Fetch Groups
    const groupXml = buildGroupsXml();
    const groupResp = await sendTallyRequest(groupXml, config, 10000);

    const groupParentMap = new Map<string, string>();
    const groupDisplayNames = new Map<string, string>();
    const ledgerDisplayNames = new Map<string, string>();

    // Parse groups using robust regex instead of DOMParser
    const groupBlockRegex = /<GROUP[^>]*>([\s\S]*?)<\/GROUP>/g;
    let gMatch: RegExpExecArray | null;
    while ((gMatch = groupBlockRegex.exec(groupResp)) !== null) {
      const block = gMatch[1];
      let name = '';
      const nameAttrMatch = gMatch[0].match(/<GROUP\s+NAME="([^"]*)"/i);
      if (nameAttrMatch) {
        name = unescapeXml(nameAttrMatch[1]);
      } else {
        const nameTagMatch = block.match(/<NAME\b[^>]*>([^<]+)<\/NAME>/i);
        if (nameTagMatch) name = unescapeXml(nameTagMatch[1]);
      }
      const displayName = cleanTallyName(name);
      name = displayName.toUpperCase();

      const parentMatch = block.match(/<PARENT[^>]*>([^<]+)<\/PARENT>/i);
      let parent = parentMatch ? cleanTallyName(parentMatch[1]).toUpperCase() : '';
      if (parent === 'PRIMARY') parent = '';

      if (name) {
        groupParentMap.set(name, parent);
        groupDisplayNames.set(name, displayName);
      }
    }

    // Helper to get full parent group hierarchy for a group
    const getGroupHierarchy = (groupName: string): string[] => {
      let current = groupName.toUpperCase();
      const path: string[] = [];
      const visited = new Set<string>();

      while (current && !visited.has(current)) {
        path.push(current);
        visited.add(current);
        current = groupParentMap.get(current) || '';
      }
      return path;
    };

    const belongsTo = (groupName: string, targetGroup: string): boolean => {
      return getGroupHierarchy(groupName).includes(targetGroup.toUpperCase());
    };

    const getTaxCategory = (ledgerName: string, startGroup: string): 'CGST' | 'SGST' | 'IGST' | null => {
      const normName = ledgerName.replace(/\s+/g, ' ').toUpperCase();
      // Check ledger name first
      if (normName.includes('IGST') || normName.includes('INTEGRATED') || normName.includes('I GST')) return 'IGST';
      if (normName.includes('CGST') || normName.includes('CENTRAL') || normName.includes('C GST')) return 'CGST';
      if (normName.includes('SGST') || normName.includes('STATE') || normName.includes('UTGST') || normName.includes('S GST')) return 'SGST';

      // Check parent groups in hierarchy
      const hierarchy = getGroupHierarchy(startGroup);
      for (const current of hierarchy) {
        const normGroup = current.replace(/\s+/g, ' ').toUpperCase();
        if (normGroup.includes('IGST') || normGroup.includes('INTEGRATED') || normGroup.includes('I GST')) return 'IGST';
        if (normGroup.includes('CGST') || normGroup.includes('CENTRAL') || normGroup.includes('C GST')) return 'CGST';
        if (normGroup.includes('SGST') || normGroup.includes('STATE') || normGroup.includes('UTGST') || normGroup.includes('S GST')) return 'SGST';
      }
      return null;
    };

    // 2. Fetch Ledgers
    const ledgerXml = buildLedgerGstinXml();
    const ledgerResp = await sendTallyRequest(ledgerXml, config, 20000);

    // ── GSTIN Map: Use regex on raw XML ──
    const gstinMap = new Map<string, string>();
    const panMap = new Map<string, string>();
    const ledgerParentMap = new Map<string, string>();

    // Extract GSTIN and Parent from each <LEDGER> block using regex
    const ledgerBlockRegex = /<LEDGER([^>]*)>([\s\S]*?)<\/LEDGER>/gi;
    let match: RegExpExecArray | null;
    while ((match = ledgerBlockRegex.exec(ledgerResp)) !== null) {
      const ledgerName = extractLedgerNameFromBlock(match[1], match[2]);
      const block = match[0];

      let gstinMatch = block.match(/<PARTYGSTIN[^>]*>([^<]+)<\/PARTYGSTIN>/i);
      let gstin = gstinMatch ? gstinMatch[1].replace(/\s+/g, '').trim() : '';

      if (!gstin || gstin.length < 15) {
        const regDetailMatch = block.match(/<LEDGSTREGDETAILS\.LIST>[\s\S]*?<GSTIN[^>]*>([^<]+)<\/GSTIN>[\s\S]*?<\/LEDGSTREGDETAILS\.LIST>/i);
        if (regDetailMatch) {
          gstin = regDetailMatch[1].replace(/\s+/g, '').trim();
        }
      }

      if (!gstin || gstin.length < 15) {
        const directMatch = block.match(/<GSTIN[^>]*>([^<]{15,})<\/GSTIN>/i);
        if (directMatch) {
          gstin = directMatch[1].replace(/\s+/g, '').trim();
        }
      }

      if (ledgerName && gstin && gstin.length >= 15) {
        gstinMap.set(ledgerName.toUpperCase(), gstin.toUpperCase());
      }

      let panMatch = block.match(/<INCOMETAXNUMBER[^>]*>([^<]+)<\/INCOMETAXNUMBER>/i) || block.match(/<PARTXPAN[^>]*>([^<]+)<\/PARTXPAN>/i);
      if (panMatch && ledgerName) {
        panMap.set(ledgerName.toUpperCase(), panMatch[1].replace(/\s+/g, '').trim());
      }

      let parentMatch = block.match(/<PARENT[^>]*>([^<]+)<\/PARENT>/i);
      if (parentMatch && ledgerName) {
        let ledgerParent = cleanTallyName(parentMatch[1]).toUpperCase();
        if (ledgerParent === 'PRIMARY') ledgerParent = '';
        ledgerParentMap.set(ledgerName.toUpperCase(), ledgerParent);
        ledgerDisplayNames.set(ledgerName.toUpperCase(), cleanTallyName(ledgerName));
      }
    }

    console.log(`[TallyAPI] Regex GSTIN extraction: ${gstinMap.size} entries`);

    // ── Tax Map: Parse via Regex instead of DOMParser ──
    const taxMap = new Map<string, TaxLedgerInfo>();
    ledgerBlockRegex.lastIndex = 0;
    while ((match = ledgerBlockRegex.exec(ledgerResp)) !== null) {
      const ledgerName = extractLedgerNameFromBlock(match[1], match[2]);
      const normLedgerName = ledgerName.replace(/\s+/g, ' ').trim().toUpperCase();
      const block = match[0];

      const parentMatch = block.match(/<PARENT[^>]*>([^<]+)<\/PARENT>/i);
      const parent = parentMatch ? unescapeXml(parentMatch[1]).replace(/\s+/g, ' ').trim() : '';

      const customLedger = customTaxLedgers.find(cl => cl.name.replace(/\s+/g, ' ').trim().toUpperCase() === normLedgerName);

      let isITC = false, isOutput = false, isRCM = false, taxCategory: any = null;

      if (customLedger) {
        const typeUpper = (customLedger.type || '').toUpperCase();
        isITC = typeUpper === 'INPUT';
        isOutput = typeUpper === 'OUTPUT';
        isRCM = typeUpper === 'RCM';
        taxCategory = (customLedger.category || '').toUpperCase() as any;
      } else {
        const hierarchy = getGroupHierarchy(parent);
        isRCM = hierarchy.some(g => g === 'RCM' || g.includes('REVERSE'));

        const hasInputKeyword = hierarchy.some(g => g.includes('INPUT') || g.includes('IN PUT') || g === 'ITC' || g.includes('INWARD')) ||
          normLedgerName.includes('INPUT') ||
          normLedgerName.includes('IN PUT') ||
          normLedgerName.includes('ITC') ||
          normLedgerName.includes('INWARD');

        const hasOutputKeyword = hierarchy.some(g => g.includes('OUTPUT') || g.includes('OUTWARD')) ||
          normLedgerName.includes('OUTPUT') ||
          normLedgerName.includes('OUTWARD');

        if (hasInputKeyword) {
          isITC = true;
        } else if (hasOutputKeyword) {
          isOutput = true;
        } else {
          const underDuties = hierarchy.some(g => g === 'DUTIES & TAXES' || g === 'DUTIES AND TAXES' || g === 'GST');
          if (underDuties) {
            isITC = true; // default
          }
        }

        taxCategory = getTaxCategory(normLedgerName, parent.toUpperCase());
      }

      if (isITC || isOutput || isRCM) {
        const gstin = gstinMap.get(ledgerName.toUpperCase()) || '';
        const info = {
          gstin,
          isOutput,
          isRCM,
          isITC,
          taxCategory,
        };
        taxMap.set(normLedgerName, info);
        taxMap.set(ledgerName.toUpperCase(), info);
        taxMap.set(ledgerName.trim().toUpperCase(), info);
      }
    }

    // @ts-ignore
    window.tallyDebugTaxMapSize = taxMap.size;
    // @ts-ignore
    window.tallyDebugGstinMapSize = gstinMap.size;
    // @ts-ignore
    window.tallyDebugGstinMap = Object.fromEntries(gstinMap);
    console.log(`[TallyAPI] GSTIN Map loaded: ${gstinMap.size} entries, Tax Map: ${taxMap.size} entries`);
    console.log(`[TallyAPI] Sample entries:`, Array.from(gstinMap.entries()).slice(0, 5));

    return { gstinMap, taxMap, panMap, groupParentMap, ledgerParentMap, groupDisplayNames, ledgerDisplayNames };
  })();

  return metadataCachePromise.catch(err => {
    metadataCachePromise = null;
    throw err;
  });
}

export interface LedgerClassifications {
  revenueLedgers: string[];
  expenseLedgers: string[];
  allLedgers: { name: string; parent: string }[];
}

/**
 * Fetches all ledgers and classifies them into Revenue and Expense categories
 * by tracing their parent group hierarchy.
 */
export async function fetchLedgerClassifications(
  config: TallyConnectionConfig = DEFAULT_CONFIG
): Promise<LedgerClassifications> {
  const { ledgerParentMap, groupParentMap } = await fetchTallyMetadata(config);

  const revenueLedgers: string[] = [];
  const expenseLedgers: string[] = [];
  const allLedgers: { name: string; parent: string }[] = [];

  const REVENUE_GROUPS = new Set(['SALES ACCOUNTS', 'DIRECT INCOMES', 'INDIRECT INCOMES']);
  const EXPENSE_GROUPS = new Set(['PURCHASE ACCOUNTS', 'DIRECT EXPENSES', 'INDIRECT EXPENSES']);

  for (const [ledgerName, parentGroup] of ledgerParentMap.entries()) {
    allLedgers.push({ name: ledgerName, parent: parentGroup });
    let currentGroup = parentGroup.toUpperCase();
    const visited = new Set<string>();

    while (currentGroup && !visited.has(currentGroup)) {
      visited.add(currentGroup);

      if (REVENUE_GROUPS.has(currentGroup)) {
        revenueLedgers.push(ledgerName);
        break;
      }
      if (EXPENSE_GROUPS.has(currentGroup)) {
        expenseLedgers.push(ledgerName);
        break;
      }
      currentGroup = groupParentMap.get(currentGroup) || '';
    }
  }
  return { revenueLedgers, expenseLedgers, allLedgers };
}

// ─── TDS: full expense ledger master ────────────────────────

/** Top-level expense roots whose descendants are TDS-relevant expense ledgers */
const TDS_EXPENSE_ROOT_GROUPS = new Set(['DIRECT EXPENSES', 'INDIRECT EXPENSES', 'PURCHASE ACCOUNTS']);
/** Duties & Taxes side: TDS payable and other tax ledgers */
const TDS_TAX_ROOT_GROUPS = new Set(['DUTIES AND TAXES', 'DUTIES & TAXES']);

export interface TdsMasterLedger {
  ledgerName: string;
  parentGroup: string;
  parentGroupPath: string;
  /** Nearest parent first, root last */
  parentGroupHierarchy: string[];
}

/**
 * Reads the full Tally ledger master and returns EVERY ledger that sits under an expense root
 * (Direct / Indirect Expenses, Purchase Accounts) at any depth.
 * Unlike fetchTdsTransactions this does not depend on the date range or on which vouchers were posted.
 */
export async function fetchExpenseLedgerMaster(
  config: TallyConnectionConfig = DEFAULT_CONFIG
): Promise<TdsMasterLedger[]> {
  return fetchLedgerMasterUnder(TDS_EXPENSE_ROOT_GROUPS, config);
}

/** Every ledger under Duties & Taxes (TDS payable etc.), at any depth. */
export async function fetchTaxLedgerMaster(
  config: TallyConnectionConfig = DEFAULT_CONFIG
): Promise<TdsMasterLedger[]> {
  return fetchLedgerMasterUnder(TDS_TAX_ROOT_GROUPS, config);
}

async function fetchLedgerMasterUnder(
  roots: Set<string>,
  config: TallyConnectionConfig
): Promise<TdsMasterLedger[]> {
  const meta = await fetchTallyMetadata(config);
  const displayOf = (upper: string, map?: Map<string, string>) => map?.get(upper) ?? upper;

  const result: TdsMasterLedger[] = [];
  for (const [ledgerUpper, parentUpper] of meta.ledgerParentMap.entries()) {
    const chainUpper: string[] = [];
    const visited = new Set<string>();
    let current = parentUpper;
    while (current && !visited.has(current)) {
      visited.add(current);
      chainUpper.push(current);
      current = meta.groupParentMap.get(current) || '';
    }
    if (!chainUpper.some(g => roots.has(g))) continue;

    const chain = chainUpper.map(g => displayOf(g, meta.groupDisplayNames));
    result.push({
      ledgerName: displayOf(ledgerUpper, meta.ledgerDisplayNames),
      parentGroup: chain[0] || 'Expense',
      parentGroupPath: chain.join(', '),
      parentGroupHierarchy: chain
    });
  }
  return result;
}

// ─── Fixed Assets API ───────────────────────────────────────

/** Voucher types defined in the open Tally company, e.g. "Purchase", "GST Purchase". */
export async function fetchVoucherTypeNames(
  config: TallyConnectionConfig = DEFAULT_CONFIG
): Promise<string[]> {
  const xml = `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>List of Voucher Types</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="List of Voucher Types">
            <TYPE>VoucherType</TYPE>
            <FETCH>Name</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
  const resp = await sendTallyRequest(xml, config, 15000);

  const names = new Set<string>();
  // Matches <VOUCHERTYPE .../> and <VOUCHERTYPE ...>...</VOUCHERTYPE>
  const blockRegex = /<VOUCHERTYPE\b([^>]*?)(?:\/>|>([\s\S]*?)<\/VOUCHERTYPE>)/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRegex.exec(resp)) !== null) {
    const attrName = m[1].match(/\bNAME="([^"]*)"/i);
    const tagName = m[2]?.match(/<NAME\b[^>]*>([^<]+)<\/NAME>/i);
    const name = unescapeXml(attrName ? attrName[1] : tagName ? tagName[1] : '').replace(/\s+/g, ' ').trim();
    if (name) names.add(name);
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

export interface TallyFixedAsset {
  ledgerName?: string;
  name?: string; // for compatibility
  openingBalance: number; // positive = debit
  closingBalance?: number;
  additions: any[];
  deletions?: any[];
  parentGroup: string;
}

export async function fetchFixedAssets(
  fromDate: string,
  toDate: string,
  config: TallyConnectionConfig = DEFAULT_CONFIG
): Promise<TallyFixedAsset[]> {
  const meta = await fetchTallyMetadata(config);

  // Find all groups under Fixed Assets (case-insensitive)
  const fixedAssetGroups = new Set<string>();
  fixedAssetGroups.add('FIXED ASSETS');
  for (const [groupName, parentName] of meta.groupParentMap.entries()) {
    let current = groupName;
    const visited = new Set<string>();
    while (current && !visited.has(current)) {
      visited.add(current);
      if (current.toUpperCase().trim() === 'FIXED ASSETS') {
        fixedAssetGroups.add(groupName.toUpperCase().trim());
        break;
      }
      current = meta.groupParentMap.get(current) || '';
    }
  }

  // Find all ledgers under those groups (case-insensitive)
  const fixedAssetLedgers = new Set<string>();
  for (const [ledgerName, parentName] of meta.ledgerParentMap.entries()) {
    const parentUpper = parentName.toUpperCase().trim();
    let isFA = parentUpper === 'FIXED ASSETS' || fixedAssetGroups.has(parentUpper);
    if (!isFA) {
      let current = parentUpper;
      const visited = new Set<string>();
      while (current && !visited.has(current)) {
        visited.add(current);
        if (current === 'FIXED ASSETS' || fixedAssetGroups.has(current)) {
          isFA = true;
          break;
        }
        current = (meta.groupParentMap.get(current) || '').toUpperCase().trim();
      }
    }
    if (isFA) {
      fixedAssetLedgers.add(ledgerName.toUpperCase().trim());
    }
  }

  // Fetch opening balances for these ledgers
  const ledgerXml = `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>FALedgers</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="FALedgers">
            <TYPE>Ledger</TYPE>
            <FETCH>Name, Parent, OpeningBalance</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;

  const ledgerResp = await sendTallyRequest(ledgerXml, config, 15000);
  const ledgerDoc = parseXml(ledgerResp);

  const faMap = new Map<string, TallyFixedAsset>();

  const ledgerNodes = getAllElements(ledgerDoc, 'LEDGER');
  for (const node of ledgerNodes) {
    const name = unescapeXml(node.getAttribute('NAME') || '').trim().toUpperCase();
    if (fixedAssetLedgers.has(name)) {
      const parent = unescapeXml(getTextContent(node, 'PARENT')).trim().toUpperCase();
      const obStr = getTextContent(node, 'OPENINGBALANCE');
      // In Tally, Debit balance is positive for assets. Often it has "Dr" suffix or just negative in XML.
      // We will parse safely.
      let ob = 0;
      if (obStr) {
        ob = parseFloat(obStr.replace(/[^0-9.-]/g, ''));
        // If it ends with Cr, it's credit (negative asset).
        if (obStr.includes('Cr')) ob = -Math.abs(ob);
        else if (obStr.includes('Dr')) ob = Math.abs(ob);
        // Sometimes Tally outputs negative for Debit. We'll use Math.abs if it's typical.
        // Actually, Tally XML opening balance: negative = Debit, positive = Credit.
        if (!obStr.includes('Dr') && !obStr.includes('Cr')) {
          ob = -ob; // Debit is negative in Tally XML
        }
      }

      faMap.set(name, {
        ledgerName: name,
        name: name,
        parentGroup: parent,
        openingBalance: ob,
        additions: [],
        deletions: []
      });
    }
  }

  // Now fetch vouchers for these ledgers to get additions/deletions
  const from = fromDate.replace(/-/g, '');
  const to = toDate.replace(/-/g, '');
  const ledgerNames = Array.from(faMap.keys());
  if (ledgerNames.length === 0) {
    return Array.from(faMap.values());
  }

  const allVoucherEntries: { date: string; vNum: string; ledgerName: string; amount: number; isDeemedPos: boolean }[] = [];

  const xml = `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>MyLedgerEntries_FA</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVFROMDATE>${from}</SVFROMDATE>
        <SVTODATE>${to}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="MyVouchers_FA">
            <TYPE>Voucher</TYPE>
            <FILTER>IsFAVch</FILTER>
          </COLLECTION>
          <SYSTEM TYPE="FORMULAS" NAME="IsFAVch">
            ($$IsJournal:$VoucherTypeName OR $$IsPayment:$VoucherTypeName OR $$IsPurchase:$VoucherTypeName OR $$IsReceipt:$VoucherTypeName OR $VoucherTypeName = "Journal" OR $VoucherTypeName = "Payment" OR $VoucherTypeName = "Purchase" OR $VoucherTypeName = "Receipt") AND NOT $IsCancelled AND NOT $IsOptional
          </SYSTEM>
          
          <COLLECTION NAME="MyLedgerEntries_FA">
            <SOURCECOLLECTION>MyVouchers_FA</SOURCECOLLECTION>
            <WALK>AllLedgerEntries</WALK>
            <COMPUTE>VchDate : $..Date</COMPUTE>
            <COMPUTE>VchNumber : $..VoucherNumber</COMPUTE>
            <COMPUTE>LedgerName : $LedgerName</COMPUTE>
            <COMPUTE>Amount : $Amount</COMPUTE>
            <COMPUTE>IsDeemedPositive : $IsDeemedPositive</COMPUTE>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;

  try {
    // Single request for the period (increased timeout to 30s as it fetches the full company data in one go)
    const resp = await sendTallyRequest(xml, config, 30000);
    const doc = parseXml(resp);
    const entryNodes = getAllElements(doc, 'LEDGERENTRY');

    for (const node of entryNodes) {
      const lName = unescapeXml(getTextContent(node, 'LEDGERNAME')).trim().toUpperCase();
      if (faMap.has(lName)) {
        const vDate = tallyDateToISO(getTextContent(node, 'VCHDATE'));
        // Discard any entries that fall outside our targeted date range
        if (vDate >= fromDate && vDate <= toDate) {
          const vNum = getTextContent(node, 'VCHNUMBER');
          const amtStr = getTextContent(node, 'AMOUNT');
          const isDeemedPos = getTextContent(node, 'ISDEEMEDPOSITIVE') === 'Yes';
          const amt = safeNum(amtStr);
          if (amt > 0) {
            allVoucherEntries.push({ date: vDate, vNum, ledgerName: lName, amount: amt, isDeemedPos });
          }
        }
      }
    }
  } catch (err) {
    console.warn(`Failed to fetch FA vouchers:`, err);
  }

  // Populate additions/deletions in faMap
  for (const entry of allVoucherEntries) {
    const asset = faMap.get(entry.ledgerName)!;
    if (entry.isDeemedPos) {
      asset.additions.push({ date: entry.date, amount: entry.amount, voucherNumber: entry.vNum });
    } else {
      asset.deletions.push({ date: entry.date, amount: entry.amount, voucherNumber: entry.vNum });
    }
  }

  return Array.from(faMap.values());
}


/** Call this when switching companies to force a fresh ledger metadata fetch */
export function clearTallyMetadataCache() {
  metadataCachePromise = null;
}

export function getTallyMetadataStats() {
  if (!metadataCachePromise) return { status: 'Not fetched' };
  return metadataCachePromise.then(meta => ({
    status: 'Fetched',
    groups: meta.gstinMap.size, // Note: gstinMap isn't groups, but we can return taxMap size
    taxLedgers: meta.taxMap.size
  })).catch(err => ({
    status: 'Failed',
    error: String(err)
  }));
}

export async function fetchVouchers(
  baseVoucherType: TallyVoucherType,
  customVoucherTypes: string[],
  fromDate: string,
  toDate: string,
  config: TallyConnectionConfig = DEFAULT_CONFIG,
  customInputTaxGroups: string[] = ['ITC', 'DUTIES & TAXES', 'DUTIES AND TAXES', 'INPUT'],
  customOutputTaxGroups: string[] = ['OUTPUT', 'DUTIES & TAXES', 'DUTIES AND TAXES'],
  customTaxLedgers: { name: string, category: 'CGST' | 'SGST' | 'IGST', type: 'Input' | 'Output' | 'RCM' }[] = [],
  strictMode: boolean = false
): Promise<TallyFlatVoucher[]> {
  clearTallyMetadataCache();
  const xml = buildVoucherQueryXml(customVoucherTypes, fromDate, toDate);
  const resp = await sendTallyRequest(xml, config, 120000);
  return parseTallyVouchers([resp], config, baseVoucherType, customInputTaxGroups, customOutputTaxGroups, customTaxLedgers, strictMode);
}

export async function fetchTallyVouchers(options: { company?: string } = {}): Promise<TallyFlatVoucher[]> {
  const config = options.company ? { host: 'localhost', port: 9000, company: options.company } : DEFAULT_CONFIG;
  return fetchVouchers('Sales', ['Sales', 'Tax Invoice', 'Credit Note', 'Debit Note'], '', '', config);
}

export async function parseTallyVouchers(
  xmlStrings: string[],
  config: TallyConnectionConfig = DEFAULT_CONFIG,
  baseVoucherTypeOverride?: TallyVoucherType,
  customInputTaxGroups: string[] = ['ITC', 'DUTIES & TAXES', 'DUTIES AND TAXES', 'INPUT'],
  customOutputTaxGroups: string[] = ['OUTPUT', 'DUTIES & TAXES', 'DUTIES AND TAXES'],
  customTaxLedgers: { name: string, category: 'CGST' | 'SGST' | 'IGST', type: 'Input' | 'Output' | 'RCM' }[] = [],
  strictMode: boolean = false
): Promise<TallyFlatVoucher[]> {
  let gstinMap: Map<string, string>;
  let taxMap: Map<string, TaxLedgerInfo>;
  let ledgerParentMap: Map<string, string> = new Map();
  let groupParentMap: Map<string, string> = new Map();
  try {
    const meta = await fetchTallyMetadata(config, customInputTaxGroups, customOutputTaxGroups, customTaxLedgers);
    gstinMap = meta.gstinMap;
    taxMap = meta.taxMap;
    ledgerParentMap = meta.ledgerParentMap;
    groupParentMap = meta.groupParentMap;
  } catch (err) {
    console.error("Failed to fetch Tally metadata:", err);
    gstinMap = new Map();
    taxMap = new Map();
  }

  const getLedgerHierarchy = (lName: string): string[] => {
    const path: string[] = [];
    let currentGroup = ledgerParentMap.get(lName.toUpperCase());
    const visited = new Set<string>();
    while (currentGroup && !visited.has(currentGroup)) {
      path.push(currentGroup.toUpperCase());
      visited.add(currentGroup.toUpperCase());
      currentGroup = groupParentMap.get(currentGroup.toUpperCase()) || '';
    }
    return path;
  };

  const isMainSalesOrPurchaseLedger = (lName: string, vType: string): boolean => {
    const lUpper = lName.toUpperCase().trim();
    const hierarchy = getLedgerHierarchy(lUpper);

    if (hierarchy.length > 0) {
      if (vType === 'Sales' || vType === 'Credit Note') {
        return hierarchy.some(g => g === 'SALES ACCOUNTS' || g === 'SALES ACCOUNT' || g === 'SALES');
      } else if (vType === 'Purchase' || vType === 'Debit Note') {
        return hierarchy.some(g => g === 'PURCHASE ACCOUNTS' || g === 'PURCHASE ACCOUNT' || g === 'PURCHASE');
      }
    }

    // Secondary fallback ONLY if group hierarchy is completely missing:
    const isExcl = lUpper.includes('FREIGHT') ||
      lUpper.includes('INSURANCE') ||
      lUpper.includes('PACKING') ||
      lUpper.includes('ROUND') ||
      lUpper.includes('TCS') ||
      lUpper.includes('TRANSPORT') ||
      lUpper.includes('DISCOUNT') ||
      lUpper.includes('EXPENSE') ||
      lUpper.includes('CHARGE') ||
      lUpper.includes('DUTY') ||
      lUpper.includes('TAX');

    if (isExcl) return false;

    if (vType === 'Sales' || vType === 'Credit Note') {
      return lUpper.includes('SALE') || lUpper.includes('SALES');
    } else if (vType === 'Purchase' || vType === 'Debit Note') {
      return lUpper.includes('PURCHASE') || lUpper.includes('BUY');
    }
    return true;
  };

  const results: TallyFlatVoucher[] = [];

  for (const xml of xmlStrings) {
    const doc = parseXml(xml);
    const ledgerEntries = getAllElements(doc, 'LEDGERENTRY');

    // Group ledger entries by Guid (or VchNumber if Guid is missing)
    const vouchersByGuid = new Map<string, Element[]>();
    for (const entry of ledgerEntries) {
      let guid = getTextContent(entry, 'GUID');
      if (!guid) {
        guid = getTextContent(entry, 'VCHNUMBER');
      }
      if (!guid) continue;
      if (!vouchersByGuid.has(guid)) vouchersByGuid.set(guid, []);
      vouchersByGuid.get(guid)!.push(entry);
    }

    for (const [guid, entries] of vouchersByGuid.entries()) {
      // The first entry has all the voucher-level compute fields
      const firstEntry = entries[0];

      const date = tallyDateToISO(getTextContent(firstEntry, 'VCHDATE'));
      const voucherNumber = getTextContent(firstEntry, 'VCHNUMBER');
      let originalVoucherType = getTextContent(firstEntry, 'VCHTYPE') || '';
      let voucherType = originalVoucherType;
      if (baseVoucherTypeOverride) {
        voucherType = baseVoucherTypeOverride;
      }

      let partyName = (getTextContent(firstEntry, 'PARTYNAME') || getTextContent(firstEntry, 'PARTYLEDGERNAME')).replace(/\s+/g, ' ').trim();
      const reference = getTextContent(firstEntry, 'REFERENCE');
      // NOTE: We do NOT read PARTYGSTIN/CONSIGNEEGSTIN from the voucher XML here because
      // Tally stores the COMPANY'S OWN GSTIN in those fields, not the supplier's GSTIN.
      // The correct GSTIN is fetched from the Ledger Master (gstinMap) by party name below.
      let partyGstin = '';
      const knownPartyName = (partyName || getTextContent(firstEntry, 'BASICBUYERNAME') || '').toUpperCase().trim();

      // Parse all ledger entries for tax classification and amounts
      let igst = 0, cgst = 0, sgst = 0, taxableValue = 0, maxAmount = 0;
      let cgstLedgers: string[] = [];
      let sgstLedgers: string[] = [];
      let igstLedgers: string[] = [];
      let fallbackPartyName = '';
      const debugLog: string[] = [];
      const anomalies: string[] = [];
      const taxLedgersBreakdown: { ledgerName: string; amount: number; category: string; type: string }[] = [];

      let partyAmount = 0;
      let nonTaxRevenueAmount = 0;

      for (const entry of entries) {
        const ledgerNameRaw = getTextContent(entry, 'LEDGERNAME');
        const ledgerName = ledgerNameRaw.replace(/\s+/g, ' ').toUpperCase().trim();
        const amountStr = getTextContent(entry, 'AMOUNT');
        const amount = safeNum(amountStr);
        const isDeemedPositiveStr = getTextContent(entry, 'ISDEEMEDPOSITIVE');
        const isDebit = isDeemedPositiveStr === 'Yes';

        let taxInfo = undefined;

        const customMapping = customTaxLedgers.find(l => l.name.replace(/\s+/g, ' ').trim().toUpperCase() === ledgerName);

        if (customMapping) {
          const typeUpper = (customMapping.type || '').toUpperCase();
          taxInfo = {
            gstin: '',
            isOutput: typeUpper === 'OUTPUT',
            isRCM: typeUpper === 'RCM',
            isITC: typeUpper === 'INPUT',
            taxCategory: (customMapping.category || '').toUpperCase() as any
          };
        } else if (!strictMode) {
          // Auto-detection Mode: Rely on Tally Group inheritance and aggressive string matching
          taxInfo = taxMap.get(ledgerName) || taxMap.get(ledgerNameRaw.toUpperCase().trim()) || taxMap.get(ledgerNameRaw.replace(/\s+/g, ' ').trim().toUpperCase());

          // Hard fallback: ONLY if it's NOT a Sales/Purchase/Service/Supply/Income/Expense ledger!
          if (
            !taxInfo &&
            ledgerName !== knownPartyName &&
            !ledgerName.includes('SALE') &&
            !ledgerName.includes('SALES') &&
            !ledgerName.includes('PURCHASE') &&
            !ledgerName.includes('SERVICE') &&
            !ledgerName.includes('SUPPLY') &&
            !ledgerName.includes('INCOME') &&
            !ledgerName.includes('EXPENSE') &&
            !ledgerName.includes('DISCOUNT') &&
            !ledgerName.includes('ROUND')
          ) {
            const isOut = voucherType === 'Sales' || ledgerName.includes('OUTPUT');
            const isIn = voucherType === 'Purchase' || voucherType === 'Journal' || voucherType === 'Debit Note' || voucherType === 'Credit Note' || ledgerName.includes('INPUT') || ledgerName.includes('IN PUT') || ledgerName.includes('ITC') || ledgerName.includes('INWARD');
            if (ledgerName.includes('IGST') || ledgerName.includes('INTEGRATED TAX') || ledgerName.includes('I GST')) {
              taxInfo = { gstin: '', isOutput: isOut, isRCM: false, isITC: !isOut, taxCategory: 'IGST' as const };
            } else if (ledgerName.includes('CGST') || ledgerName.includes('CENTRAL TAX') || ledgerName.includes('C GST')) {
              taxInfo = { gstin: '', isOutput: isOut, isRCM: false, isITC: !isOut, taxCategory: 'CGST' as const };
            } else if (ledgerName.includes('SGST') || ledgerName.includes('STATE TAX') || ledgerName.includes('UTGST') || ledgerName.includes('S GST')) {
              taxInfo = { gstin: '', isOutput: isOut, isRCM: false, isITC: !isOut, taxCategory: 'SGST' as const };
            }
          }
        }

        if (taxInfo) {
          debugLog.push(`Found tax ledger: ${ledgerName} (Amt: ${amountStr}, isDebit: ${isDebit})`);

          let isValidTax = false;
          let effectiveAmount = amount;
          const category = taxInfo.taxCategory;

          if (voucherType === 'Purchase') {
            isValidTax = taxInfo.isITC || taxInfo.isOutput || taxInfo.isRCM;
            if (isValidTax) {
              effectiveAmount = !isDebit ? -amount : amount;
              if (taxInfo.isOutput) {
                anomalies.push(`Output Tax on Purchase: ${category} ₹${amount.toFixed(2)}`);
              } else if (!isDebit) {
                anomalies.push(`Input Tax Reversal (Credit Balance): ${category} ₹${amount.toFixed(2)}`);
              }
            }
          } else if (voucherType === 'Sales') {
            isValidTax = taxInfo.isITC || taxInfo.isOutput || taxInfo.isRCM;
            if (isValidTax) {
              effectiveAmount = amount;
              if (taxInfo.isITC) {
                anomalies.push(`Input Tax on Sales: ${category} ₹${amount.toFixed(2)}`);
              }
            }
          } else if (voucherType === 'Credit Note') {
            isValidTax = taxInfo.isITC || taxInfo.isOutput || taxInfo.isRCM;
            if (isValidTax) {
              if (taxInfo.isITC) {
                effectiveAmount = !isDebit ? -amount : amount;
              } else {
                effectiveAmount = isDebit ? -amount : amount;
              }
            }
          } else if (voucherType === 'Debit Note') {
            isValidTax = taxInfo.isITC || taxInfo.isOutput || taxInfo.isRCM;
            if (isValidTax) {
              if (taxInfo.isITC) {
                effectiveAmount = !isDebit ? -amount : amount;
                if (!isDebit) {
                  anomalies.push(`Input Tax Reversal on Debit Note: ${category} ₹${amount.toFixed(2)}`);
                }
              } else {
                effectiveAmount = !isDebit ? amount : -amount;
              }
            }
          } else if (voucherType === 'Journal' || voucherType === 'Payment') {
            isValidTax = taxInfo.isITC || taxInfo.isOutput || taxInfo.isRCM;
            if (isValidTax) {
              effectiveAmount = !isDebit ? -amount : amount;
            }
          } else {
            isValidTax = taxInfo.isITC || taxInfo.isOutput || taxInfo.isRCM;
            effectiveAmount = amount;
          }

          if (isValidTax) {
            debugLog.push(` -> Valid for ${voucherType}, Category: ${category}, Eff Amt: ${effectiveAmount}`);
            if (category === 'IGST') { igst += effectiveAmount; igstLedgers.push(ledgerNameRaw); }
            else if (category === 'CGST') { cgst += effectiveAmount; cgstLedgers.push(ledgerNameRaw); }
            else if (category === 'SGST') { sgst += effectiveAmount; sgstLedgers.push(ledgerNameRaw); }

            taxLedgersBreakdown.push({
              ledgerName: ledgerNameRaw,
              amount: effectiveAmount,
              category,
              type: taxInfo.isITC ? 'Input' : taxInfo.isOutput ? 'Output' : 'RCM'
            });
          } else {
            debugLog.push(` -> INVALID for ${voucherType} (isITC:${taxInfo.isITC}, isOutput:${taxInfo.isOutput})`);
          }
        } else {
          // If it's not in the tax map, log it just in case it contains GST in the name
          if (ledgerName.includes('GST')) {
            debugLog.push(`Unmapped GST ledger: ${ledgerName} (Amt: ${amountStr})`);
          }

          // ── Party vs Sales/Purchase detection ──
          // PRIORITY 1: If the ledger name matches the known party name from the voucher header,
          // it is ALWAYS the party ledger — even if its group hierarchy includes Purchase/Sales Accounts.
          // This prevents doubling when party ledgers (e.g. Sundry Creditors) are under Purchase Accounts.
          const isExplicitPartyMatch = ledgerName === knownPartyName;

          // Check if ledger belongs to a party-type group (Sundry Creditors, Sundry Debtors, etc.)
          const ledgerGroupHierarchy = getLedgerHierarchy(ledgerName);
          const isUnderPartyGroup = ledgerGroupHierarchy.some(g =>
            g === 'SUNDRY CREDITORS' || g === 'SUNDRY DEBTORS' ||
            g === 'CURRENT LIABILITIES' || g === 'CURRENT ASSETS' ||
            g === 'LOANS & ADVANCES (ASSET)' || g === 'LOANS (LIABILITY)' ||
            g === 'BANK ACCOUNTS' || g === 'BANK OD A/C' || g === 'CASH-IN-HAND' ||
            g === 'SECURED LOANS' || g === 'UNSECURED LOANS'
          );

          const isSalesOrPurchase = isExplicitPartyMatch ? false :
            (isUnderPartyGroup ? false : isMainSalesOrPurchaseLedger(ledgerName, voucherType));

          const isPartyLedger = isExplicitPartyMatch || (!isSalesOrPurchase && (
            (voucherType === 'Sales' || voucherType === 'Credit Note') ? isDebit :
            (voucherType === 'Purchase' || voucherType === 'Debit Note') ? !isDebit :
            amount > maxAmount
          ));

          if (isPartyLedger && (isExplicitPartyMatch || amount >= partyAmount)) {
            partyAmount = amount;
            if (amount > maxAmount) {
              maxAmount = amount;
              fallbackPartyName = ledgerNameRaw;
            }
          } else if (isSalesOrPurchase) {
            // Only add to nonTaxRevenueAmount if it belongs to SALES ACCOUNTS or PURCHASE ACCOUNTS
            nonTaxRevenueAmount += amount;
          }
        }
      }

      // Party Name: Try explicit fields first, fallback to largest non-tax ledger
      if (!partyName) {
        partyName = (getTextContent(firstEntry, 'BASICBUYERNAME').replace(/\s+/g, ' ').trim()) || fallbackPartyName || 'Unknown Party';
      }

      const searchPartyName = partyName.toUpperCase().replace(/\s+/g, ' ');
      const searchFallbackName = fallbackPartyName ? fallbackPartyName.toUpperCase().replace(/\s+/g, ' ') : '';

      // Primary: look up GSTIN from ledger master map using party name
      if (gstinMap.has(searchPartyName)) {
        partyGstin = gstinMap.get(searchPartyName) || '';
      }
      // Secondary: try the fallback party name (largest non-tax ledger detected)
      if (!partyGstin && searchFallbackName && gstinMap.has(searchFallbackName)) {
        partyGstin = gstinMap.get(searchFallbackName) || '';
      }

      // Log unmatched for debugging
      if (!partyGstin) {
        console.log(`[TallyAPI] GSTIN not found for: '${searchPartyName}'`);
      }

      // Determine invoice number: prefer Reference (supplier invoice), fallback to VoucherNumber
      const invoiceNo = reference || voucherNumber;

      const totalGst = igst + cgst + sgst;

      // For Payment vouchers, ONLY keep vouchers that actually contain GST tax!
      if (voucherType === 'Payment' && Math.abs(igst) < 0.01 && Math.abs(cgst) < 0.01 && Math.abs(sgst) < 0.01) {
        continue;
      }

      if (Math.abs(cgst - sgst) > 1.00 && (cgst > 0 || sgst > 0)) {
        anomalies.push(`CGST and SGST mismatch: CGST ₹${cgst.toFixed(2)}, SGST ₹${sgst.toFixed(2)}`);
      }

      let totalAmount = partyAmount > 0 ? partyAmount : (nonTaxRevenueAmount + totalGst);
      taxableValue = nonTaxRevenueAmount > 0 ? nonTaxRevenueAmount : Math.max(0, totalAmount - totalGst);

      results.push({
        voucherType,
        voucherNumber,
        date,
        partyName,
        gstin: partyGstin,
        invoiceNo,
        igst: +igst.toFixed(2),
        cgst: +cgst.toFixed(2),
        sgst: +sgst.toFixed(2),
        taxableValue: +taxableValue.toFixed(2),
        totalAmount: +Math.abs(totalAmount).toFixed(2),
        anomalies,
        taxLedgersBreakdown,
        debugLog: debugLog.join('\n'),
        originalVoucherType,
        cgstLedger: Array.from(new Set(cgstLedgers)).join(', '),
        sgstLedger: Array.from(new Set(sgstLedgers)).join(', '),
        igstLedger: Array.from(new Set(igstLedgers)).join(', ')
      });
    } // End vouchers loop
  } // End xml loop

  return resolveInvoiceNumbers(results);
}

export interface TallyTdsTransaction {
  date: Date;
  partyName: string;
  partyPan: string;
  ledgerName: string;
  amount: number;
  actualTdsDeducted: number;
  tdsLedgerName?: string;
  parentGroup?: string;
  parentGroupPath?: string;
  /** Full ancestor chain of the expense ledger, nearest parent first (e.g. ['Advocate Fees', 'Legal & Professional Charges', 'Indirect Expenses']) */
  parentGroupHierarchy?: string[];
  isPayment?: boolean;
  paymentAmount?: number;
}

export async function fetchTdsTransactions(
  fromDate: string,
  toDate: string,
  config: TallyConnectionConfig = DEFAULT_CONFIG,
  groupMappings?: { expenseGroup: string; subGroup?: string; subGroup2?: string; sectionCode: string }[],
  customPurchaseTypes: string[] = [],
  customJournalTypes: string[] = [],
  tdsLedgerNames: string[] = []
): Promise<TallyTdsTransaction[]> {
  const meta = await fetchTallyMetadata(config);
  const panMap = meta.panMap;

  const tdsLedgersSet = new Set(
    (tdsLedgerNames || []).map(name => name.toUpperCase().trim())
  );

  const purchaseList = ['Purchase', ...customPurchaseTypes];
  const journalList = ['Journal', ...customJournalTypes];
  const paymentList = ['Payment', 'Debit Note', 'Credit Note'];

  // Fetch Purchase, Journal, Payment, and Debit/Credit Note vouchers (which carry expense reversals)
  const xml = buildVoucherQueryXml([...purchaseList, ...journalList, ...paymentList], fromDate, toDate);
  const resp = await sendTallyRequest(xml, config, 60000);
  const doc = parseXml(resp);
  const ledgerEntries = getAllElements(doc, 'LEDGERENTRY');

  const vouchersByGuid = new Map<string, Element[]>();
  for (const entry of ledgerEntries) {
    let guid = getTextContent(entry, 'GUID') || getTextContent(entry, 'VCHNUMBER');
    if (!guid) continue;
    if (!vouchersByGuid.has(guid)) vouchersByGuid.set(guid, []);
    vouchersByGuid.get(guid)!.push(entry);
  }

  const results: TallyTdsTransaction[] = [];

  const getHierarchy = (ledgerName: string): string[] => {
    const path: string[] = [];
    const currentLedgerUpper = ledgerName.replace(/\s+/g, ' ').toUpperCase().trim();
    let currentGroup = meta.ledgerParentMap.get(currentLedgerUpper);
    const visited = new Set<string>();

    while (currentGroup && !visited.has(currentGroup)) {
      path.push(currentGroup);
      visited.add(currentGroup);
      currentGroup = meta.groupParentMap.get(currentGroup);
    }
    return path;
  };

  const matchesMapping = (ledgerHierarchy: string[], mapping: { expenseGroup: string; subGroup?: string; subGroup2?: string }) => {
    const normalize = (s: string) => s.replace(/\s+/g, ' ').toUpperCase().trim();
    const g1 = normalize(mapping.expenseGroup);
    const g2 = mapping.subGroup ? normalize(mapping.subGroup) : null;
    const g3 = mapping.subGroup2 ? normalize(mapping.subGroup2) : null;

    if (!ledgerHierarchy.includes(g1)) return false;
    if (g2 && !ledgerHierarchy.includes(g2)) return false;
    if (g3 && !ledgerHierarchy.includes(g3)) return false;
    return true;
  };

  for (const [guid, entries] of vouchersByGuid.entries()) {
    const firstEntry = entries[0];
    const dateStr = getTextContent(firstEntry, 'VCHDATE');
    const date = new Date(tallyDateToISO(dateStr));

    const isBankOrTaxLedger = (name: string, h: string[]): boolean => {
      const u = name.toUpperCase().trim();
      if (u.includes('BANK') || u.includes('CASH') || u.includes('TDS') || u.includes('CGST') || u.includes('SGST') || u.includes('IGST') || u.includes('ROUND OFF')) return true;
      return h.some(g =>
        g.includes('BANK ACCOUNTS') || g.includes('BANK OCC') || g.includes('BANK OD') ||
        g.includes('CASH-IN-HAND') || g.includes('DUTIES & TAXES') || g.includes('DUTIES AND TAXES')
      );
    };

    const isPartyLedger = (name: string, h: string[]): boolean => {
      const nameUpper = name.toUpperCase().trim();
      if (isBankOrTaxLedger(nameUpper, h)) return false;
      if (panMap.has(nameUpper)) return true;
      const clean = nameUpper.replace(/\s*\([^)]*\)/g, '').trim();
      if (clean && panMap.has(clean)) return true;
      const alpha = nameUpper.replace(/[^A-Z0-9]/g, '');
      if (alpha && panMap.has(alpha)) return true;
      return h.some(g =>
        g.includes('SUNDRY CREDITORS') || g.includes('SUNDRY DEBTORS') ||
        g.includes('CREDITOR') || g.includes('DEBTOR') || g.includes('VENDOR') ||
        g.includes('SUPPLIER') || g.includes('PARTY') || g.includes('TRANSPORTER') ||
        g.includes('CONTRACT DRIVERS')
      );
    };

    // Pre-classify entries in this voucher
    interface EntryInfo {
      ledgerNameRaw: string;
      ledgerNameUpper: string;
      hierarchy: string[];
      amount: number;
      isDebit: boolean;
      isParty: boolean;
      isBankOrTax: boolean;
      isTds: boolean;
    }

    const processedEntries: EntryInfo[] = entries.map(entry => {
      const ledgerNameRaw = getTextContent(entry, 'LEDGERNAME');
      const ledgerNameUpper = ledgerNameRaw.toUpperCase().trim();
      const hierarchy = getHierarchy(ledgerNameRaw);
      const amountStr = getTextContent(entry, 'AMOUNT');
      const amount = safeNum(amountStr);
      const isDebit = getTextContent(entry, 'ISDEEMEDPOSITIVE') === 'Yes';
      const isBankOrTax = isBankOrTaxLedger(ledgerNameUpper, hierarchy);
      const isParty = isPartyLedger(ledgerNameUpper, hierarchy);
      const isTds = tdsLedgersSet.has(ledgerNameUpper) || ledgerNameUpper.includes('TDS') || ledgerNameUpper.includes('TAX DEDUCTED');

      return {
        ledgerNameRaw,
        ledgerNameUpper,
        hierarchy,
        amount,
        isDebit,
        isParty,
        isBankOrTax,
        isTds
      };
    });

    // 1. Identify Party ledgers in voucher (never treat a party ledger as an expense of another party)
    const partyLedgerEntries = processedEntries.filter(e => e.isParty && !e.isBankOrTax);

    // 2. Identify Non-Party Expense ledgers in voucher
    const expenseEntries = processedEntries.filter(e => !e.isParty && !e.isBankOrTax && !e.isTds && e.amount > 0);

    // 3. Identify TDS ledgers
    const tdsEntries = processedEntries.filter(e => e.isTds);
    let totalTdsAmount = 0;
    let mainTdsLedgerName = '';
    for (const t of tdsEntries) {
      if (!t.isDebit) {
        totalTdsAmount += t.amount;
        mainTdsLedgerName = t.ledgerNameRaw;
      } else {
        totalTdsAmount -= t.amount;
      }
    }

    // Determine target parties in voucher
    const targetPartiesMap = new Map<string, { name: string; pan: string; creditAmount: number; debitAmount: number }>();

    if (partyLedgerEntries.length > 0) {
      for (const p of partyLedgerEntries) {
        const key = p.ledgerNameUpper;
        if (!targetPartiesMap.has(key)) {
          const cleanName = key.replace(/\s*\([^)]*\)/g, '').trim();
          const alphaName = key.replace(/[^A-Z0-9]/g, '');
          const pan = panMap.get(key) || panMap.get(cleanName) || panMap.get(alphaName) || '';
          targetPartiesMap.set(key, { name: p.ledgerNameRaw, pan, creditAmount: 0, debitAmount: 0 });
        }
        const partyObj = targetPartiesMap.get(key)!;
        if (p.isDebit) {
          partyObj.debitAmount += p.amount;
        } else {
          partyObj.creditAmount += p.amount;
        }
      }
    } else {
      // Fallback if no party ledger recognized
      const rawXmlParty = (
        getTextContent(firstEntry, 'PARTYLEDGERNAME') ||
        getTextContent(firstEntry, 'PARTYNAME') ||
        getTextContent(firstEntry, 'BASICBUYERNAME')
      ).replace(/\s+/g, ' ').trim();

      if (rawXmlParty && !isBankOrTaxLedger(rawXmlParty, getHierarchy(rawXmlParty))) {
        const key = rawXmlParty.toUpperCase().trim();
        const cleanName = key.replace(/\s*\([^)]*\)/g, '').trim();
        const alphaName = key.replace(/[^A-Z0-9]/g, '');
        const pan = panMap.get(key) || panMap.get(cleanName) || panMap.get(alphaName) || '';
        targetPartiesMap.set(key, { name: rawXmlParty, pan, creditAmount: 0, debitAmount: 0 });
      }
    }

    const targetParties = Array.from(targetPartiesMap.values());
    if (targetParties.length === 0) continue;

    const totalPartyWeight = targetParties.reduce((sum, p) => sum + (p.creditAmount || p.debitAmount || 1), 0);

    const hasBankOrCash = processedEntries.some(e =>
      e.hierarchy.some(g => g.includes('BANK ACCOUNTS') || g.includes('BANK OCC') || g.includes('BANK OD') || g.includes('CASH-IN-HAND')) ||
      e.ledgerNameUpper.includes('BANK') || e.ledgerNameUpper.includes('CASH')
    );

    for (const party of targetParties) {
      const partyWeight = totalPartyWeight > 0 ? (party.creditAmount || party.debitAmount || 1) / totalPartyWeight : 1;

      // Scenario 1: Bank Payment / Disbursement
      if (hasBankOrCash && party.debitAmount > 0) {
        const allocatedPaymentTds = Math.round((totalTdsAmount * partyWeight) * 100) / 100;
        results.push({
          date,
          partyName: party.name,
          partyPan: party.pan,
          ledgerName: 'Payments (TDS deducted)',
          amount: 0,
          actualTdsDeducted: allocatedPaymentTds,
          tdsLedgerName: allocatedPaymentTds > 0 ? (mainTdsLedgerName || 'TDS') : '',
          isPayment: true,
          paymentAmount: party.debitAmount
        });
      }
      // Scenario 2: Invoice / Expense Voucher
      else if (expenseEntries.length > 0) {
        const totalVoucherExpense = expenseEntries.reduce((sum, e) => sum + e.amount, 0);

        for (const exp of expenseEntries) {
          const expAmountForParty = exp.amount * partyWeight;
          if (expAmountForParty === 0) continue;

          const allocatedTds = totalVoucherExpense > 0
            ? Math.round(((exp.amount / totalVoucherExpense) * (totalTdsAmount * partyWeight)) * 100) / 100
            : 0;

          results.push({
            date,
            partyName: party.name,
            partyPan: party.pan,
            ledgerName: exp.ledgerNameRaw,
            amount: exp.isDebit ? expAmountForParty : -expAmountForParty,
            actualTdsDeducted: allocatedTds,
            tdsLedgerName: allocatedTds > 0 ? (mainTdsLedgerName || 'TDS') : '',
            parentGroup: exp.hierarchy[0] || 'Expense',
            parentGroupPath: exp.hierarchy.join(', '),
            parentGroupHierarchy: [...exp.hierarchy]
          });
        }
      }
      // Scenario 3: Pure TDS Adjustment / Journal Voucher (No bank/cash, no expense lines)
      else if (totalTdsAmount > 0 || party.creditAmount > 0) {
        const partyCreditExp = party.creditAmount;
        const allocatedTds = Math.round((totalTdsAmount * partyWeight) * 100) / 100;

        results.push({
          date,
          partyName: party.name,
          partyPan: party.pan,
          ledgerName: mainTdsLedgerName || 'Vehicle Hire / Journal Entry',
          amount: partyCreditExp,
          actualTdsDeducted: allocatedTds,
          tdsLedgerName: allocatedTds > 0 ? (mainTdsLedgerName || 'TDS') : '',
          // No real expense ledger on this voucher: leave the group empty rather than inventing one
          parentGroup: '',
          parentGroupPath: ''
        });
      }
    }
  }
  return results;
}

// ─── Forensic Audit Functions ────────────────────────────────

export interface TallyVoucherInfo {
  voucherNumber: string;
  date: string;
  voucherType: string;
  guid: string;
  narration: string;
  partyName: string;
  amount: number;
}

export interface ForensicVoucher {
  voucherNumber: string;
  voucherType?: string;
  date: string;
  narration: string;
  partyName: string;
  amount: number;
  isCancelled: boolean;
  isOptional: boolean;
  isDebit?: boolean;
}

function splitDateRangeIntoMonths(fromDate: string, toDate: string): { start: string; end: string }[] {
  const chunks: { start: string; end: string }[] = [];
  const start = new Date(fromDate);
  const end = new Date(toDate);
  
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
    return [{ start: fromDate, end: toDate }];
  }
  
  let currentStart = new Date(start);
  while (currentStart <= end) {
    const chunkStartStr = currentStart.toISOString().split('T')[0];
    
    // Set to the end of the current month
    const currentEnd = new Date(currentStart.getFullYear(), currentStart.getMonth() + 1, 0);
    let chunkEndStr: string;
    if (currentEnd >= end) {
      chunkEndStr = end.toISOString().split('T')[0];
      chunks.push({ start: chunkStartStr, end: chunkEndStr });
      break;
    } else {
      chunkEndStr = currentEnd.toISOString().split('T')[0];
      chunks.push({ start: chunkStartStr, end: chunkEndStr });
    }
    
    // Move to next month
    currentStart = new Date(currentStart.getFullYear(), currentStart.getMonth() + 1, 1);
  }
  return chunks;
}

/**
 * Fetches basic voucher information (number, date, etc.) for a specific voucher type.
 * This is optimized for gap detection and forensic analysis.
 */
export async function fetchVouchersForForensics(
  voucherType: string,
  fromDate: string,
  toDate: string,
  config: TallyConnectionConfig = DEFAULT_CONFIG
): Promise<ForensicVoucher[]> {
  // No catch: a Tally failure must show as an error, not as "0 vouchers, analysis complete"
  const xml = buildForensicVoucherQueryXml(voucherType, fromDate, toDate);
  const resp = await sendTallyRequest(xml, config, 60000);
  const doc = parseXml(resp);
  const voucherNodes = getAllElements(doc, 'VOUCHER');
  return voucherNodes.map(node => {
    const amtStr = getTextContent(node, 'AMOUNT').replace(/[₹,\s]/g, '').trim();
    let amount = parseFloat(amtStr);
    if (isNaN(amount)) amount = 0;

    const isCancelledStr = getTextContent(node, 'ISCANCELLED').toUpperCase();
    const isCancelled = isCancelledStr === 'YES' || isCancelledStr === 'TRUE';

    const isOptionalStr = getTextContent(node, 'ISOPTIONAL').toUpperCase();
    const isOptional = isOptionalStr === 'YES' || isOptionalStr === 'TRUE';

    const isDeemedPositiveStr = getTextContent(node, 'ISDEEMEDPOSITIVE').toUpperCase();
    const isDebit = isDeemedPositiveStr === 'YES' || isDeemedPositiveStr === 'TRUE' || amount < 0;

    return {
      voucherNumber: getTextContent(node, 'VOUCHERNUMBER'),
      voucherType: unescapeXml(getTextContent(node, 'VOUCHERTYPENAME')),
      date: tallyDateToISO(getTextContent(node, 'DATE')),
      narration: unescapeXml(getTextContent(node, 'NARRATION')),
      partyName: unescapeXml(getTextContent(node, 'PARTYLEDGERNAME')),
      amount: Math.abs(amount),
      isCancelled,
      isOptional,
      isDebit
    };
  });
}



// ─── Party Balance Functions ─────────────────────────────────

function buildLedgerBalanceXml(partyNames?: string[]): string {
  let collectionXml = '';
  if (partyNames && partyNames.length > 0 && partyNames.length <= 250) {
    const escapedNames = partyNames.map(name => escapeXml(name.replace(/\s+/g, ' ').trim()));
    const conditions = escapedNames.map(name => `$Name = "${name}"`).join(' OR ');
    collectionXml = `
          <COLLECTION NAME="PartyBalances">
            <TYPE>Ledger</TYPE>
            <FILTER>IsTargetParty</FILTER>
            <FETCH>Name, Parent, OpeningBalance, ClosingBalance</FETCH>
          </COLLECTION>
          <SYSTEM TYPE="FORMULAS" NAME="IsTargetParty">${conditions}</SYSTEM>`;
  } else {
    // Fetch all ledgers without restricted TDL filter to ensure no ledger balance is missed regardless of parent group
    collectionXml = `
          <COLLECTION NAME="PartyBalances">
            <TYPE>Ledger</TYPE>
            <FETCH>Name, Parent, OpeningBalance, ClosingBalance</FETCH>
          </COLLECTION>`;
  }

  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>PartyBalances</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>${collectionXml}</TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

/** Fetch closing balances for specified parties or all Sundry Creditor parties from Tally */
export async function fetchPartyBalances(
  fromDate: string,
  toDate: string,
  config: TallyConnectionConfig = DEFAULT_CONFIG,
  partyNames?: string[]
): Promise<Map<string, number>> {
  const xml = buildLedgerBalanceXml(partyNames);
  const resp = await sendTallyRequest(xml, config, 15000);

  const balanceMap = new Map<string, number>();
  const openingBalanceCrMap = new Map<string, number>();
  const openingBalanceDrMap = new Map<string, number>();

  // Parse using regex for robustness
  const ledgerBlockRegex = /<LEDGER([^>]*)>([\s\S]*?)<\/LEDGER>/gi;
  let match: RegExpExecArray | null;
  while ((match = ledgerBlockRegex.exec(resp)) !== null) {
    const ledgerName = extractLedgerNameFromBlock(match[1], match[2]);
    const block = match[0];

    const balMatch = block.match(/<CLOSINGBALANCE[^>]*>([^<]+)<\/CLOSINGBALANCE>/i);
    if (ledgerName && balMatch) {
      const balStr = balMatch[1].replace(/[₹,\s]/g, '').replace(/Dr|Cr/gi, '').trim();
      let balance = parseFloat(balStr);
      if (isNaN(balance)) balance = 0;

      // In Tally: credit balances end with "Cr" or are negative
      const isCredit = balMatch[1].toUpperCase().includes('CR') || parseFloat(balStr) < 0;
      if (isCredit) {
        balance = -Math.abs(balance);
      } else {
        balance = Math.abs(balance);
      }
      
      const nameUpper = ledgerName.toUpperCase().trim();
      balanceMap.set(nameUpper, balance);

      // Store normalized keys to ensure matching even if party names have extra suffixes like (Vendor)
      const cleanName = nameUpper.replace(/\s*\([^)]*\)/g, '').trim();
      if (cleanName && !balanceMap.has(cleanName)) {
        balanceMap.set(cleanName, balance);
      }
      const alphaKey = nameUpper.replace(/[^A-Z0-9]/g, '');
      if (alphaKey && !balanceMap.has(alphaKey)) {
        balanceMap.set(alphaKey, balance);
      }
    }

    const opMatch = block.match(/<OPENINGBALANCE[^>]*>([^<]+)<\/OPENINGBALANCE>/i);
    if (ledgerName && opMatch) {
      const opStr = opMatch[1].replace(/[₹,\s]/g, '').replace(/Dr|Cr/gi, '').trim();
      let opBal = parseFloat(opStr);
      if (isNaN(opBal)) opBal = 0;
      // Tally exports the amount without a Dr/Cr tag: for creditors a positive opening is a credit, otherwise negative is
      const parentOp = (block.match(/<PARENT[^>]*>([^<]*)<\/PARENT>/i) || [])[1] || '';
      const isCreditorLedger = /SUNDRY CREDITOR/i.test(parentOp);
      const isOpCredit = opMatch[1].toUpperCase().includes('CR') || (isCreditorLedger ? parseFloat(opStr) > 0 : parseFloat(opStr) < 0);
      const nameUpper = ledgerName.toUpperCase().trim();
      const cleanName = nameUpper.replace(/\s*\([^)]*\)/g, '').trim();
      const alphaKey = nameUpper.replace(/[^A-Z0-9]/g, '');
      const opVal = isOpCredit ? Math.abs(opBal) : 0;
      const opDrVal = isOpCredit ? 0 : Math.abs(opBal);
      openingBalanceDrMap.set(nameUpper, opDrVal);
      if (cleanName && !openingBalanceDrMap.has(cleanName)) openingBalanceDrMap.set(cleanName, opDrVal);
      if (alphaKey && !openingBalanceDrMap.has(alphaKey)) openingBalanceDrMap.set(alphaKey, opDrVal);

      openingBalanceCrMap.set(nameUpper, opVal);
      if (cleanName && !openingBalanceCrMap.has(cleanName)) openingBalanceCrMap.set(cleanName, opVal);
      if (alphaKey && !openingBalanceCrMap.has(alphaKey)) openingBalanceCrMap.set(alphaKey, opVal);
    }
  }

  (balanceMap as any).openingBalancesCr = openingBalanceCrMap;
  (balanceMap as any).openingBalancesDr = openingBalanceDrMap;

  console.log(`[TallyAPI] Party balances fetched: ${balanceMap.size} entries (filtered by: ${partyNames ? partyNames.length : 'All Ledgers'})`);
  return balanceMap;
}

// ─── Dual Depreciation API Functions ─────────────────────────

export interface TallyFixedAssetAdditions {
  date: string;
  voucherNo: string;
  voucherType: string;
  amount: number;
  type: 'Addition' | 'Deletion';
  narration: string;
}

// TallyFixedAsset is defined globally at line 744

function buildFixedAssetBalancesXml(): string {
  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>FixedAssetBalances</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="FixedAssetBalances">
            <TYPE>Ledger</TYPE>
            <FETCH>Name, Parent, OpeningBalance, ClosingBalance</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

function buildFixedAssetEntriesXml(fromDate: string, toDate: string): string {
  const from = fromDate.replace(/-/g, '');
  const to = toDate.replace(/-/g, '');

  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>FixedAssetEntries</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVFROMDATE>${from}</SVFROMDATE>
        <SVTODATE>${to}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="FixedAssetEntries">
            <TYPE>Voucher</TYPE>
            <WALK>AllLedgerEntries</WALK>
            <COMPUTE>VchDate : $..Date</COMPUTE>
            <COMPUTE>VchNumber : $..VoucherNumber</COMPUTE>
            <COMPUTE>VchType : $..VoucherTypeName</COMPUTE>
            <COMPUTE>AssetLedger : $LedgerName</COMPUTE>
            <COMPUTE>Amount : $Amount</COMPUTE>
            <COMPUTE>IsDeemedPositive : $IsDeemedPositive</COMPUTE>
            <COMPUTE>Narration : $..Narration</COMPUTE>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

export async function fetchFixedAssetsFromTally(
  fromDate: string,
  toDate: string,
  config: TallyConnectionConfig = DEFAULT_CONFIG
): Promise<TallyFixedAsset[]> {
  try {
    // 1. Fetch ledgers and their balances
    const balancesXml = buildFixedAssetBalancesXml();
    const balancesResp = await sendTallyRequest(balancesXml, config, 20000);
    const balancesDoc = parseXml(balancesResp);
    const ledgerNodes = getAllElements(balancesDoc, 'LEDGER');

    const assetsMap = new Map<string, TallyFixedAsset>();

    const meta = await fetchTallyMetadata(config);
    const fixedAssetGroups = new Set<string>();
    fixedAssetGroups.add('FIXED ASSETS');
    for (const [groupName, parentName] of meta.groupParentMap.entries()) {
      let current = groupName;
      const visited = new Set<string>();
      while (current && !visited.has(current)) {
        visited.add(current);
        if (current.toUpperCase().trim() === 'FIXED ASSETS') {
          fixedAssetGroups.add(groupName.toUpperCase().trim());
          break;
        }
        current = meta.groupParentMap.get(current) || '';
      }
    }

    ledgerNodes.forEach(node => {
      let name = getTextContent(node, 'NAME') || node.getAttribute('NAME') || '';
      name = unescapeXml(name).replace(/\s+/g, ' ').trim();
      if (!name) return;

      const parent = unescapeXml(getTextContent(node, 'PARENT')).replace(/\s+/g, ' ').trim();
      const parentUpper = parent.toUpperCase().trim();

      let isFA = parentUpper === 'FIXED ASSETS' || fixedAssetGroups.has(parentUpper);
      if (!isFA) {
        let current = parentUpper;
        const visited = new Set<string>();
        while (current && !visited.has(current)) {
          visited.add(current);
          if (current === 'FIXED ASSETS' || fixedAssetGroups.has(current)) {
            isFA = true;
            break;
          }
          current = (meta.groupParentMap.get(current) || '').toUpperCase().trim();
        }
      }

      if (!isFA) return;

      // shortcut: accumulated depreciation kept under Fixed Assets is a provision, not an asset; matched by name
      if (/accumulated|depreciation/i.test(name)) return;

      // Tally gives today's closing (it ignores the period here); Dr is negative unless the text says Dr/Cr
      const clText = getTextContent(node, 'CLOSINGBALANCE');
      const clNum = parseFloat(clText.replace(/[₹,\s]|Dr|Cr/gi, '')) || 0;
      const closingNow = /cr/i.test(clText) ? -Math.abs(clNum) : /dr/i.test(clText) ? Math.abs(clNum) : -clNum;

      assetsMap.set(name.toUpperCase(), {
        name,
        ledgerName: name,
        parentGroup: parent || 'Fixed Assets',
        openingBalance: closingNow, // moved back to the FY start below
        closingBalance: closingNow, // moved back to toDate below
        additions: [],
        deletions: []
      });
    });

    // 2. Ledger entries from the FY start to the current FY end; filtered to asset ledgers here
    // (a walked collection returns <LEDGERENTRY> rows, not vouchers)
    const fyStart = new Date();
    const currentFyEnd = `${fyStart.getMonth() >= 3 ? fyStart.getFullYear() + 1 : fyStart.getFullYear()}-03-31`;
    const fetchTo = currentFyEnd > toDate ? currentFyEnd : toDate;
    const entriesXml = buildFixedAssetEntriesXml(fromDate, fetchTo);
    const entriesResp = await sendTallyRequest(entriesXml, config, 120000); // FY start..current FY end can be years of vouchers
    const entriesDoc = parseXml(entriesResp);
    getAllElements(entriesDoc, 'LEDGERENTRY').forEach(entry => {
      let assetLedger = getTextContent(entry, 'ASSETLEDGER');
      assetLedger = unescapeXml(assetLedger).replace(/\s+/g, ' ').trim();
      if (!assetLedger) return;

      const asset = assetsMap.get(assetLedger.toUpperCase());
      if (!asset) return;

      const date = tallyDateToISO(getTextContent(entry, 'VCHDATE'));
      const voucherNo = getTextContent(entry, 'VCHNUMBER');
      const voucherType = getTextContent(entry, 'VCHTYPE');
      const narration = unescapeXml(getTextContent(entry, 'NARRATION'));

      const amtStr = getTextContent(entry, 'AMOUNT').replace(/[₹,\s]/g, '').trim();
      let amount = parseFloat(amtStr);
      if (isNaN(amount)) amount = 0;

      const isDeemedPositiveStr = getTextContent(entry, 'ISDEEMEDPOSITIVE').toUpperCase();
      // For Assets, Debit increases balance (Addition), Credit decreases (Deletion)
      // In Tally: $IsDeemedPositive = Yes means Debit. Credit amounts are negative in xml sometimes.
      const isDebit = isDeemedPositiveStr === 'YES' || isDeemedPositiveStr === 'TRUE' || amount < 0;
      const dr = isDebit ? Math.abs(amount) : -Math.abs(amount);
      asset.openingBalance -= dr;
      if (date > toDate) {
        asset.closingBalance! -= dr;
        return;
      }

      asset.additions.push({
        date,
        voucherNo,
        voucherType,
        amount: Math.abs(amount),
        type: isDebit ? 'Addition' : 'Deletion',
        narration
      });
    });

    return Array.from(assetsMap.values());
  } catch (err) {
    console.error('[TallyAPI] Error fetching fixed assets:', err);
    throw err; // the screen shows the error; an empty list would look like "no fixed assets"
  }
}

// ─── Direct Tally Finalisation Scrutiny API ─────────────────

export interface TallyFinalisationParty {
  partyName: string;
  parentGroup: string;
  /** Dr-positive, Cr-negative. */
  openingBalance: number;
  /** Dr-positive, Cr-negative. */
  closingBalance: number;
  vouchers: {
    date: string;
    voucherType: string;
    voucherNumber: string;
    /** Supplier invoice no. (Tally REFERENCE). Blank when not entered. */
    reference?: string;
    amount: number;
    isDebit: boolean;
    counterpartyLedger: string;
    narration: string;
  }[];
}

export interface TallyFinalisationData {
  parties: Map<string, TallyFinalisationParty>;
  allVouchers: {
    guid: string;
    date: string;
    voucherType: string;
    voucherNumber: string;
    reference?: string;
    narration: string;
    entries: {
      ledgerName: string;
      amount: number;
      isDebit: boolean;
    }[];
  }[];
}

export async function fetchFinalisationDataFromTally(
  fromDate: string,
  toDate: string,
  config: TallyConnectionConfig = DEFAULT_CONFIG
): Promise<TallyFinalisationData> {
  const meta = await fetchTallyMetadata(config);

  // 1. Identify all Sundry Creditors & Sundry Debtors ledgers
  const targetGroups = new Set<string>();
  for (const [groupName, parentName] of meta.groupParentMap.entries()) {
    let current = groupName;
    while (current) {
      const cu = current.toUpperCase().trim();
      if (cu === 'SUNDRY CREDITORS' || cu === 'SUNDRY DEBTORS') {
        targetGroups.add(groupName.toUpperCase().trim());
        break;
      }
      current = meta.groupParentMap.get(current) || '';
    }
  }
  targetGroups.add('SUNDRY CREDITORS');
  targetGroups.add('SUNDRY DEBTORS');

  const partyGroupMap = new Map<string, string>(); // Party -> 'Sundry Creditors' | 'Sundry Debtors'
  for (const [ledgerName, parentName] of meta.ledgerParentMap.entries()) {
    let current = parentName;
    while (current) {
      const cu = current.toUpperCase().trim();
      if (cu === 'SUNDRY CREDITORS') {
        partyGroupMap.set(ledgerName.toUpperCase().trim(), 'Sundry Creditors');
        break;
      }
      if (cu === 'SUNDRY DEBTORS') {
        partyGroupMap.set(ledgerName.toUpperCase().trim(), 'Sundry Debtors');
        break;
      }
      current = meta.groupParentMap.get(current) || '';
    }
  }

  // 2. Fetch Opening & Closing Balances for these ledgers
  const ledgerXml = `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>PartyScrutinyLedgers</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="PartyScrutinyLedgers">
            <TYPE>Ledger</TYPE>
            <FILTER>IsTargetPartyLedger</FILTER>
            <FETCH>Name, Parent, OpeningBalance, ClosingBalance</FETCH>
          </COLLECTION>
          <SYSTEM TYPE="FORMULAS" NAME="IsTargetPartyLedger">
            $$IsBelongsTo:$$GroupSundryCreditors OR $$IsBelongsTo:$$GroupSundryDebtors
          </SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;

  const partyMap = new Map<string, TallyFinalisationParty>();

  try {
    const ledgerResp = await sendTallyRequest(ledgerXml, config, 20000);
    const ledgerDoc = parseXml(ledgerResp);
    const ledgerNodes = getAllElements(ledgerDoc, 'LEDGER');

    for (const node of ledgerNodes) {
      let name = getTextContent(node, 'NAME') || node.getAttribute('NAME') || '';
      name = unescapeXml(name).replace(/\s+/g, ' ').trim();
      if (!name) continue;

      const nameUpper = name.toUpperCase();
      const parent = unescapeXml(getTextContent(node, 'PARENT')).trim();
      const groupType = partyGroupMap.get(nameUpper) || (parent.toUpperCase().includes('DEBTOR') ? 'Sundry Debtors' : 'Sundry Creditors');

      // Stored Dr-positive / Cr-negative. Tally XML has no Dr/Cr text here: positive = Cr, negative = Dr.
      const drCrBalance = (tag: string): number => {
        const raw = getTextContent(node, tag);
        let n = parseFloat(raw.replace(/[₹,\s]/g, '').trim());
        if (isNaN(n)) return 0;
        const text = raw.toUpperCase();
        if (text.includes('CR')) return -Math.abs(n);
        if (text.includes('DR')) return Math.abs(n);
        return -n;
      };
      const openingBalance = drCrBalance('OPENINGBALANCE');
      const closingBalance = drCrBalance('CLOSINGBALANCE');

      partyMap.set(nameUpper, {
        partyName: name,
        parentGroup: groupType,
        openingBalance,
        closingBalance,
        vouchers: []
      });
    }
  } catch (err) {
    console.error('[TallyAPI] Error fetching party ledger balances for finalisation scrutiny:', err);
  }

  // 3. Fetch Vouchers for the period
  const from = fromDate.replace(/-/g, '');
  const to = toDate.replace(/-/g, '');

  const vchXml = `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>ScrutinyVouchers</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVFROMDATE>${from}</SVFROMDATE>
        <SVTODATE>${to}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="MyScrutinyVch">
            <TYPE>Voucher</TYPE>
            <FILTER>IsScrutinyVch</FILTER>
          </COLLECTION>
          <SYSTEM TYPE="FORMULAS" NAME="IsScrutinyVch">
            NOT $IsCancelled AND NOT $IsOptional
          </SYSTEM>

          <COLLECTION NAME="ScrutinyVouchers">
            <SOURCECOLLECTION>MyScrutinyVch</SOURCECOLLECTION>
            <WALK>AllLedgerEntries</WALK>
            <COMPUTE>Guid : $..GUID</COMPUTE>
            <COMPUTE>VchDate : $..Date</COMPUTE>
            <COMPUTE>VchNumber : $..VoucherNumber</COMPUTE>
            <COMPUTE>VchType : $..VoucherTypeName</COMPUTE>
            <COMPUTE>Narration : $..Narration</COMPUTE>
            <COMPUTE>Reference : $..Reference</COMPUTE>
            <COMPUTE>LedgerName : $LedgerName</COMPUTE>
            <COMPUTE>Amount : $Amount</COMPUTE>
            <COMPUTE>IsDeemedPositive : $IsDeemedPositive</COMPUTE>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;

  const allVouchers: TallyFinalisationData['allVouchers'] = [];

  try {
    const vchResp = await sendTallyRequest(vchXml, config, 60000);
    const vchDoc = parseXml(vchResp);
    // The ScrutinyVouchers collection returns one LEDGERENTRY per ledger line (GUID, VCHDATE, VCHNUMBER, LEDGERNAME, AMOUNT),
    // not VOUCHER elements. Each line is grouped back into its voucher by GUID below.
    const vchNodes = getAllElements(vchDoc, 'LEDGERENTRY');

    const vchMap = new Map<string, { guid: string; date: string; voucherType: string; voucherNumber: string; reference: string; narration: string; entries: { ledgerName: string; amount: number; isDebit: boolean }[] }>();

    vchNodes.forEach(node => {
      const guid = getTextContent(node, 'GUID') || getTextContent(node, 'VCHNUMBER');
      if (!guid) return;

      if (!vchMap.has(guid)) {
        vchMap.set(guid, {
          guid,
          date: tallyDateToISO(getTextContent(node, 'VCHDATE')),
          voucherType: getTextContent(node, 'VCHTYPE'),
          voucherNumber: getTextContent(node, 'VCHNUMBER'),
          reference: unescapeXml(getTextContent(node, 'REFERENCE')).trim(),
          narration: unescapeXml(getTextContent(node, 'NARRATION')),
          entries: []
        });
      }

      const vch = vchMap.get(guid)!;
      let ledgerName = unescapeXml(getTextContent(node, 'LEDGERNAME')).replace(/\s+/g, ' ').trim();
      const amtStr = getTextContent(node, 'AMOUNT').replace(/[₹,\s]/g, '').trim();
      let amount = parseFloat(amtStr);
      if (isNaN(amount)) amount = 0;
      const isDebit = getTextContent(node, 'ISDEEMEDPOSITIVE').toUpperCase() === 'YES' || amount < 0;

      if (ledgerName) {
        vch.entries.push({ ledgerName, amount: Math.abs(amount), isDebit });
      }
    });

    for (const [, vch] of vchMap.entries()) {
      allVouchers.push(vch);

      // Link voucher entries to parties
      vch.entries.forEach(entry => {
        const partyKey = entry.ledgerName.toUpperCase().trim();
        let party = partyMap.get(partyKey);

        if (!party && (partyGroupMap.has(partyKey) || entry.ledgerName.toLowerCase().includes('enterprise') || entry.ledgerName.toLowerCase().includes('trader') || entry.ledgerName.toLowerCase().includes('pvt ltd'))) {
          party = {
            partyName: entry.ledgerName,
            parentGroup: partyGroupMap.get(partyKey) || 'Sundry Creditors',
            openingBalance: 0,
            closingBalance: 0,
            vouchers: []
          };
          partyMap.set(partyKey, party);
        }

        if (party) {
          const counterparty = vch.entries.find(e => e.ledgerName.toUpperCase().trim() !== partyKey)?.ledgerName || 'General Account';
          party.vouchers.push({
            date: vch.date,
            voucherType: vch.voucherType,
            voucherNumber: vch.voucherNumber,
            reference: vch.reference,
            amount: entry.amount,
            isDebit: entry.isDebit,
            counterpartyLedger: counterparty,
            narration: vch.narration
          });
        }
      });
    }
  } catch (err) {
    console.error('[TallyAPI] Error fetching vouchers for finalisation scrutiny:', err);
  }

  return { parties: partyMap, allVouchers };
}


// ─── Clause 44 (Form 3CD) ────────────────────────────────────

export interface Clause44Row {
  ledgerName: string;
  amount: number;
  primaryGroup?: string;
  subGroup1?: string;
  subGroup2?: string;
  /** Per-voucher breakdown for drill-down detail sheet */
  voucherBreakdown?: { voucherNumber: string; date: string; voucherType: string; amount: number; taxLedgersFound: string[] }[];
}

export interface Clause44ManualReview {
  voucherNumber: string;
  date: string;
  voucherType: string;
  expenseLedgers: { name: string; amount: number }[];
  taxLedgersFound: string[];
  reason: string;
}

export interface Clause44Result {
  /** Table A: Expenses where GST-tagged tax ledger found in same voucher */
  gstApplicable: Clause44Row[];
  /** Table B: Expenses where no tax ledger was found in voucher */
  nonGst: Clause44Row[];
  /** Table C: Composite vouchers that require human review */
  manualReview: Clause44ManualReview[];
  companyName: string;
}

/**
 * fetchClause44Data — Form 3CD, Clause 44 bifurcation engine.
 *
 * Queries TallyPrime for all vouchers in the date range, then:
 * 1. Builds a recursive ledger-hierarchy to identify ALL ledgers under
 *    "Direct Expenses", "Indirect Expenses", and "Purchase Accounts".
 * 2. For each voucher, reads ALLLEDGERENTRIES.LIST to get exact ledger names.
 * 3. Checks the user's custom tax-ledger list (strict trimmed match) against
 *    every entry in the same voucher.
 * 4. Bifurcates into GST-applicable, Non-GST, and Manual Review buckets.
 */
export async function fetchClause44Data(
  fromDate: string,
  toDate: string,
  taxLedgersRaw: string,    // comma-separated list of "Duties & Taxes" ledger names
  config: TallyConnectionConfig = DEFAULT_CONFIG
): Promise<Clause44Result> {
  // ── FIX 1: Bulletproof date → YYYYMMDD converter ─────────────────────────
  const toTallyDate = (d: string): string => {
    const s = d.replace(/[^0-9\/\-]/g, '').trim();
    if (/^\d{8}$/.test(s)) return s;
    if (/^\d{4}[\-\/]\d{2}[\-\/]\d{2}$/.test(s)) return s.replace(/[\-\/]/g, '');
    if (/^\d{2}[\-\/]\d{2}[\-\/]\d{4}$/.test(s)) {
      const p = s.split(/[\-\/]/);
      return `${p[2]}${p[1]}${p[0]}`;
    }
    return s.replace(/[\-\/]/g, '');
  };

  // ── FIX 2: Parse & normalise tax-ledger template with strict trimming ─────
  const userTaxLedgers = new Set<string>(
    taxLedgersRaw.split(',').map(s => s.trim().toUpperCase()).filter(Boolean)
  );

  const cleanName = (str: string): string =>
    unescapeXml(str)
      .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();


  // ── 2. Fetch all ledger master with parent groups ─────────────
  const ledgerMasterXml = `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>Clause44LedgerMaster</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="Clause44LedgerMaster">
            <TYPE>Ledger</TYPE>
            <FETCH>Name, Parent</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;

  // ── Step B: Fetch group hierarchy and ledger master in parallel ───────────
  const groupsXml = buildGroupsXml();

  let companyInfo: TallyCompanyInfo = { name: 'Unknown', address: '', gstin: '', state: '', financialYear: '' };
  try { companyInfo = await fetchCompanyInfo(config); } catch { /* non-fatal */ }

  const [groupResp, ledgerResp] = await Promise.all([
    sendTallyRequest(groupsXml, config, 60000),
    sendTallyRequest(ledgerMasterXml, config, 60000),
  ]);

  console.log('[Clause44] RAW TALLY RESPONSE (Groups, first 400 chars):', groupResp.substring(0, 400));
  console.log('[Clause44] RAW TALLY RESPONSE (Ledgers, first 400 chars):', ledgerResp.substring(0, 400));

  // Reserved Tally Primary Root Groups (must always have parent = "")
  const RESERVED_PRIMARY_NAMES = new Set([
    'DIRECT EXPENSES', 'EXPENSES (DIRECT)', 'DIRECT EXPENSE', 'EXPENSES DIRECT', 'DIRECT COSTS', 'DIRECT COST',
    'INDIRECT EXPENSES', 'EXPENSES (INDIRECT)', 'INDIRECT EXPENSE', 'EXPENSES INDIRECT', 'INDIRECT COSTS', 'INDIRECT COST',
    'PURCHASE ACCOUNTS', 'PURCHASE ACCOUNT', 'PURCHASES', 'PURCHASE', 'COST OF GOODS SOLD', 'COST OF SALES', 'MATERIAL CONSUMED',
    'MANUFACTURING EXPENSES', 'MANUFACTURING EXPENSE', 'ADMINISTRATIVE EXPENSES', 'ADMINISTRATIVE EXPENSE',
    'SELLING & DISTRIBUTION EXPENSES', 'SELLING EXPENSES', 'FINANCIAL EXPENSES', 'FINANCE COSTS', 'OVERHEADS', 'OPERATING EXPENSES',
    'FIXED ASSETS', 'FIXED ASSET', 'CAPITAL WORK IN PROGRESS', 'CWIP',
    'CURRENT LIABILITIES', 'CURRENT ASSETS', 'SUNDRY CREDITORS', 'SUNDRY DEBTORS',
    'DUTIES & TAXES', 'PROVISIONS', 'LOANS (LIABILITY)', 'LOANS & ADVANCES (ASSET)',
    'CAPITAL ACCOUNT', 'RESERVES & SURPLUS', 'SALES ACCOUNTS', 'SALES', 'BRANCH / DIVISIONS',
    'MISC. EXPENSES (ASSET)', 'SUSPENSE ACCOUNT', 'INCOME (DIRECT)', 'DIRECT INCOMES',
    'INCOME (INDIRECT)', 'INDIRECT INCOMES', 'PRIMARY'
  ]);

  // ── Step C: Build group → parent map via parseXml (FIX 3) ────────────────
  const groupParentMap = new Map<string, string>();
  // Pre-seed known Tally reserved primary root groups as top-level (parent = "")
  for (const root of RESERVED_PRIMARY_NAMES) {
    groupParentMap.set(root, '');
  }

  try {
    const groupDoc = parseXml(groupResp);
    const groupNodes = getAllElements(groupDoc, 'GROUP');
    for (const node of groupNodes) {
      const name = cleanName(node.getAttribute('NAME') || getTextContent(node, 'NAME') || '');
      const parent = cleanName(getTextContent(node, 'PARENT'));
      if (name && !RESERVED_PRIMARY_NAMES.has(name)) {
        if (parent && parent.toUpperCase() !== 'PRIMARY') {
          groupParentMap.set(name, parent);
        } else {
          groupParentMap.set(name, '');
        }
      }
    }
  } catch {
    const groupMatches = groupResp.match(/<GROUP\b[\s\S]*?<\/GROUP>/gi) || [];
    for (const block of groupMatches) {
      const nameMatch = block.match(/<GROUP\s+NAME="([^"]*)"/i) || block.match(/<NAME\b[^>]*>([^<]+)<\/NAME>/i);
      const parentMatch = block.match(/<PARENT\b[^>]*>([^<]+)<\/PARENT>/i);
      if (nameMatch) {
        const name = cleanName(nameMatch[1]);
        const parent = parentMatch ? cleanName(parentMatch[1]) : '';
        if (name && !RESERVED_PRIMARY_NAMES.has(name)) {
          if (parent && parent.toUpperCase() !== 'PRIMARY') {
            groupParentMap.set(name, parent);
          } else {
            groupParentMap.set(name, '');
          }
        }
      }
    }
  }

  console.log('[Clause44] Groups loaded:', groupParentMap.size);

  // Helper: walk parent chain to find the top-level primary root group of any group or ledger
  const getRootGroup = (groupName: string): string => {
    let current = cleanName(groupName);
    const visited = new Set<string>();
    let root = current;
    while (current && !visited.has(current)) {
      visited.add(current);
      root = current;
      const parent = groupParentMap.get(current);
      if (!parent || parent === 'PRIMARY') break;
      current = parent;
    }
    return root;
  };

  const isUnder = (groupName: string, target: string): boolean => {
    let current = cleanName(groupName);
    const targetClean = cleanName(target);
    const visited = new Set<string>();
    while (current && !visited.has(current)) {
      if (current === targetClean) return true;
      visited.add(current);
      current = groupParentMap.get(current) || '';
    }
    return false;
  };

  // ── Step D: Collect all expense & fixed asset groups recursively ─────────
  const ALLOWED_PNL_EXPENSE_ROOTS = new Set([
    'DIRECT EXPENSES', 'EXPENSES (DIRECT)', 'DIRECT EXPENSE', 'EXPENSES DIRECT', 'DIRECT COSTS', 'DIRECT COST',
    'INDIRECT EXPENSES', 'EXPENSES (INDIRECT)', 'INDIRECT EXPENSE', 'EXPENSES INDIRECT', 'INDIRECT COSTS', 'INDIRECT COST',
    'PURCHASE ACCOUNTS', 'PURCHASE ACCOUNT', 'PURCHASES', 'PURCHASE', 'COST OF GOODS SOLD', 'COST OF SALES', 'MATERIAL CONSUMED',
    'MANUFACTURING EXPENSES', 'MANUFACTURING EXPENSE', 'ADMINISTRATIVE EXPENSES', 'ADMINISTRATIVE EXPENSE',
    'SELLING & DISTRIBUTION EXPENSES', 'SELLING EXPENSES', 'FINANCIAL EXPENSES', 'FINANCE COSTS', 'OVERHEADS', 'OPERATING EXPENSES'
  ]);
  const ALLOWED_FIXED_ASSET_ROOTS = new Set([
    'FIXED ASSETS', 'FIXED ASSET', 'CAPITAL WORK IN PROGRESS', 'CWIP'
  ]);

  const pnlExpenseGroups = new Set<string>();
  const fixedAssetGroups = new Set<string>();

  for (const [grp] of groupParentMap.entries()) {
    const root = getRootGroup(grp);
    if (ALLOWED_PNL_EXPENSE_ROOTS.has(root)) {
      pnlExpenseGroups.add(grp);
    } else if (ALLOWED_FIXED_ASSET_ROOTS.has(root)) {
      fixedAssetGroups.add(grp);
    }
  }
  for (const root of ALLOWED_PNL_EXPENSE_ROOTS) pnlExpenseGroups.add(root);
  for (const root of ALLOWED_FIXED_ASSET_ROOTS) fixedAssetGroups.add(root);

  const expenseGroups = new Set<string>([...pnlExpenseGroups, ...fixedAssetGroups]);
  console.log('[Clause44] Groups loaded — P&L Expense groups:', pnlExpenseGroups.size, '| Fixed Asset groups:', fixedAssetGroups.size);

  // ── Step E: Build expense & fixed asset ledger sets ─────────────────────
  const pnlExpenseLedgerSet = new Set<string>();
  const fixedAssetLedgerSet = new Set<string>();
  const expenseLedgerSet    = new Set<string>();
  const ledgerParentMap     = new Map<string, string>();

  const categorizeLedger = (rawLedgerName: string, rawParent: string) => {
    if (!rawLedgerName || !rawParent) return;
    const name   = cleanName(rawLedgerName);
    const parent = cleanName(rawParent);
    if (!name || !parent) return;

    const rootGroup = getRootGroup(parent);

    const isPnl = ALLOWED_PNL_EXPENSE_ROOTS.has(rootGroup);
    const isFa  = ALLOWED_FIXED_ASSET_ROOTS.has(rootGroup);

    if (isPnl) {
      pnlExpenseLedgerSet.add(name);
      expenseLedgerSet.add(name);
      ledgerParentMap.set(name, parent);
    } else if (isFa) {
      fixedAssetLedgerSet.add(name);
      expenseLedgerSet.add(name);
      ledgerParentMap.set(name, parent);
    }
  };

  try {
    const ledgerDoc = parseXml(ledgerResp);
    const ledgerNodes = getAllElements(ledgerDoc, 'LEDGER');
    for (const node of ledgerNodes) {
      const name   = node.getAttribute('NAME') || getTextContent(node, 'NAME') || '';
      const parent = getTextContent(node, 'PARENT');
      categorizeLedger(name, parent);
    }
  } catch {
    const ledgerBlockRegex = /<LEDGER([^>]*)>([\s\S]*?)<\/LEDGER>/gi;
    let lMatch: RegExpExecArray | null;
    while ((lMatch = ledgerBlockRegex.exec(ledgerResp)) !== null) {
      let rawName = '';
      const nameAttrMatch = lMatch[0].match(/<LEDGER\s+NAME="([^"]*)"/i);
      if (nameAttrMatch) rawName = nameAttrMatch[1];
      else { const nt = lMatch[2].match(/<NAME\b[^>]*>([^<]+)<\/NAME>/i); if (nt) rawName = nt[1]; }
      const pm = lMatch[2].match(/<PARENT[^>]*>([^<]+)<\/PARENT>/i);
      if (rawName && pm) {
        categorizeLedger(rawName, pm[1]);
      }
    }
  }
  console.log('[Clause44] Ledgers identified — P&L Expenses:', pnlExpenseLedgerSet.size, '| Fixed Assets (Additions):', fixedAssetLedgerSet.size);

  // ── Step F: Optimized two-phase approach for large datasets ──────────────
  const from = toTallyDate(fromDate);
  const to   = toTallyDate(toDate);

  console.log('[Clause44] Date range sent to Tally:', from, '->', to);
  console.log('[Clause44] Tax ledgers to match:', [...userTaxLedgers]);

  // ── Phase 1: Get expense & fixed asset ledger closing balances & debit totals ──
  //    Uses Tally's native $$IsChildOf:$Parent:"ROOT_GROUP" for ultra-fast execution
  const escapeXmlForTdl = (str: string) =>
    str.replace(/&/g, '&amp;')
       .replace(/</g, '&lt;')
       .replace(/>/g, '&gt;')
       .replace(/"/g, '&quot;')
       .replace(/'/g, '&apos;');

  const primaryRootsForTdl = new Set<string>();
  for (const r of ALLOWED_PNL_EXPENSE_ROOTS) primaryRootsForTdl.add(r);
  for (const r of ALLOWED_FIXED_ASSET_ROOTS) primaryRootsForTdl.add(r);
  for (const [grp, parent] of groupParentMap.entries()) {
    if (!parent || parent === 'PRIMARY') {
      const root = getRootGroup(grp);
      if (ALLOWED_PNL_EXPENSE_ROOTS.has(root) || ALLOWED_FIXED_ASSET_ROOTS.has(root)) {
        primaryRootsForTdl.add(grp);
      }
    }
  }

  const childOfConditions = Array.from(primaryRootsForTdl)
    .filter(Boolean)
    .map(g => `$$IsChildOf:$Parent:"${escapeXmlForTdl(g)}"`);

  const balanceFilterXml = childOfConditions.length > 0 ? `<FILTER>Clause44ExpenseFilter</FILTER>` : ``;
  const balanceFormulaXml = childOfConditions.length > 0 ? `<SYSTEM TYPE="FORMULAS" NAME="Clause44ExpenseFilter">${childOfConditions.join(' OR ')}</SYSTEM>` : ``;

  const balanceXml = `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>Clause44LedgerBalances</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVFROMDATE>${from}</SVFROMDATE>
        <SVTODATE>${to}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="Clause44LedgerBalances">
            <TYPE>Ledger</TYPE>
            <FETCH>Name, Parent, ClosingBalance, OpeningBalance, DebitTotals, CreditTotals</FETCH>
            ${balanceFilterXml}
          </COLLECTION>
          ${balanceFormulaXml}
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;

  console.log('[Clause44] Phase 1: Fetching filtered expense ledger balances (', childOfConditions.length, 'conditions)...');
  let balanceResp: string;
  try {
    balanceResp = await sendTallyRequest(balanceXml, config, 30000);
  } catch (balErr: any) {
    if (balErr?.message?.includes('timed out')) {
      console.warn('[Clause44] Phase 1: Balance query timed out (30s). Retrying with 60s timeout...');
      balanceResp = await sendTallyRequest(balanceXml, config, 60000);
    } else {
      throw balErr;
    }
  }
  console.log('[Clause44] Phase 1: Ledger balances received. Length:', balanceResp.length);

  // Helper to parse Tally Dr/Cr or numerical balance values accurately
  const parseTallyBalance = (str: string): number => {
    if (!str) return 0;
    const cleanStr = str.replace(/[₹,\s]/g, '').trim();
    const isDr = cleanStr.toUpperCase().includes('DR') || cleanStr.startsWith('-');
    const isCr = cleanStr.toUpperCase().includes('CR');
    const num = Math.abs(parseFloat(cleanStr.replace(/[^0-9.-]/g, '')) || 0);
    if (isDr) return num;
    if (isCr) return -num;
    return parseFloat(cleanStr) < 0 ? num : -num;
  };

  const parseTallyPositiveAmount = (str: string): number => {
    if (!str) return 0;
    const cleanStr = str.replace(/[₹,\s]/g, '').trim();
    return Math.abs(parseFloat(cleanStr.replace(/[^0-9.-]/g, '')) || 0);
  };

  // Parse ledger balances — compute net expense for P&L and additions for Fixed Assets
  // Also recovers any ledgers missed by Step E categorization
  const expenseLedgerTotals = new Map<string, number>();
  let recoveredCount = 0;

  const processLedgerBalance = (name: string, parentName: string, closingStr: string, openingStr: string, debitTotalsStr: string) => {
    if (!name) return;
    if (name.includes('ROUND OFF') || name.includes('ROUNDING')) return;

    // If not already categorized as expense, try to recover using parent from balance response
    if (!expenseLedgerSet.has(name) && parentName) {
      const rootGroup = getRootGroup(parentName);
      if (ALLOWED_PNL_EXPENSE_ROOTS.has(rootGroup)) {
        pnlExpenseLedgerSet.add(name);
        expenseLedgerSet.add(name);
        ledgerParentMap.set(name, parentName);
        recoveredCount++;
        console.log('[Clause44] Phase 1 RECOVERY: Added expense ledger:', name, '| parent:', parentName, '| root:', rootGroup);
      } else if (ALLOWED_FIXED_ASSET_ROOTS.has(rootGroup)) {
        fixedAssetLedgerSet.add(name);
        expenseLedgerSet.add(name);
        ledgerParentMap.set(name, parentName);
        recoveredCount++;
        console.log('[Clause44] Phase 1 RECOVERY: Added fixed asset ledger:', name, '| parent:', parentName, '| root:', rootGroup);
      }
    }

    // Skip non-expense ledgers
    if (!expenseLedgerSet.has(name)) return;

    let netExpense = 0;
    if (fixedAssetLedgerSet.has(name)) {
      // Fixed Assets: Fetch ONLY addition of fixed assets (DebitTotals)
      netExpense = parseTallyPositiveAmount(debitTotalsStr);
    } else {
      // P&L Expenses: Fetch net expense incurred in FY (Closing - Opening)
      const closing = parseTallyBalance(closingStr);
      const opening = parseTallyBalance(openingStr);
      netExpense = closing - opening;
    }

    if (Math.abs(netExpense) > 0.01) {
      expenseLedgerTotals.set(name, netExpense);
    }
  };

  try {
    const balDoc = parseXml(balanceResp);
    const balNodes = getAllElements(balDoc, 'LEDGER');
    console.log('[Clause44] Phase 1: Total LEDGER nodes parsed:', balNodes.length);
    for (const node of balNodes) {
      const name = cleanName(node.getAttribute('NAME') || getTextContent(node, 'NAME') || '');
      const parentName = cleanName(getTextContent(node, 'PARENT'));
      const closingStr = getTextContent(node, 'CLOSINGBALANCE');
      const openingStr = getTextContent(node, 'OPENINGBALANCE');
      const debitTotalsStr = getTextContent(node, 'DEBITTOTALS');
      processLedgerBalance(name, parentName, closingStr, openingStr, debitTotalsStr);
    }
  } catch (balErr) {
    // Fallback: regex-based parsing
    const ledgerBlockRegex = /<LEDGER([^>]*)>([\s\S]*?)<\/LEDGER>/gi;
    let lMatch: RegExpExecArray | null;
    while ((lMatch = ledgerBlockRegex.exec(balanceResp)) !== null) {
      const rawName = extractLedgerNameFromBlock(lMatch[1], lMatch[2]);
      if (!rawName) continue;
      const name = cleanName(rawName);
      const parentMatch = lMatch[2].match(/<PARENT[^>]*>([^<]+)<\/PARENT>/i);
      const parentName = parentMatch ? cleanName(parentMatch[1]) : '';
      const closingMatch = lMatch[2].match(/<CLOSINGBALANCE[^>]*>([^<]*)<\/CLOSINGBALANCE>/i);
      const openingMatch = lMatch[2].match(/<OPENINGBALANCE[^>]*>([^<]*)<\/OPENINGBALANCE>/i);
      const debitMatch = lMatch[2].match(/<DEBITTOTALS[^>]*>([^<]*)<\/DEBITTOTALS>/i);
      processLedgerBalance(name, parentName, closingMatch?.[1] || '', openingMatch?.[1] || '', debitMatch?.[1] || '');
    }
  }

  // ── Diagnostic: Show totals by primary group for P&L verification ─────────
  const groupTotalsDebug = new Map<string, number>();
  for (const [ledgerName, amount] of expenseLedgerTotals.entries()) {
    const parent = ledgerParentMap.get(ledgerName) || '';
    const root = parent ? getRootGroup(parent) : 'UNKNOWN';
    groupTotalsDebug.set(root, (groupTotalsDebug.get(root) || 0) + amount);
  }
  console.log('[Clause44] Phase 1 complete. Expense ledgers:', expenseLedgerTotals.size,
    '| Recovered:', recoveredCount,
    '| TOTALS BY PRIMARY GROUP:');
  for (const [group, total] of groupTotalsDebug.entries()) {
    console.log(`  [Clause44]   ${group}: Rs. ${total.toFixed(2)}`);
  }

  // ── Phase 2: Fetch ONLY vouchers containing tax ledgers (GST vouchers) ────
  //    Uses $$FilterCount TDL to filter at Tally-server level.
  //    This returns only ~10-30% of all vouchers (those with GST).
  const taxLedgerNames = [...userTaxLedgers];
  const taxLedgerCondition = taxLedgerNames
    .map(name => `$LedgerName = "${name}"`)
    .join(' OR ');

  const buildGSTVoucherXml = (chunkFrom: string, chunkTo: string) => `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>GSTVoucherEntries</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVFROMDATE>${chunkFrom}</SVFROMDATE>
        <SVTODATE>${chunkTo}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="GSTVouchers">
            <TYPE>Voucher</TYPE>
            <FILTER>IsGSTVoucher</FILTER>
          </COLLECTION>
          <SYSTEM TYPE="FORMULAS" NAME="IsGSTVoucher">NOT $IsCancelled AND NOT $IsOptional AND $$FilterCount:AllLedgerEntries:IsTaxEntry > 0</SYSTEM>
          <SYSTEM TYPE="FORMULAS" NAME="IsTaxEntry">${taxLedgerCondition}</SYSTEM>

          <COLLECTION NAME="GSTVoucherEntries">
            <SOURCECOLLECTION>GSTVouchers</SOURCECOLLECTION>
            <WALK>AllLedgerEntries</WALK>
            <COMPUTE>VchGuid    : $..GUID</COMPUTE>
            <COMPUTE>VchDate    : $..Date</COMPUTE>
            <COMPUTE>VchNumber  : $..VoucherNumber</COMPUTE>
            <COMPUTE>VchType    : $..VoucherTypeName</COMPUTE>
            <COMPUTE>LedgerName : $LedgerName</COMPUTE>
            <COMPUTE>Amount     : $Amount</COMPUTE>
            <COMPUTE>IsDeemedPositive : $IsDeemedPositive</COMPUTE>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;

  // Helper: generate quarterly date chunks for fallback
  const generateQuarterlyChunks = (startYMD: string, endYMD: string): { from: string; to: string; label: string }[] => {
    const chunks: { from: string; to: string; label: string }[] = [];
    const startYear = parseInt(startYMD.substring(0, 4), 10);
    const startMonth = parseInt(startYMD.substring(4, 6), 10);

    const monthNames = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    let y = startYear, m = startMonth;

    while (true) {
      const chunkFrom = `${y}${String(m).padStart(2, '0')}01`;
      let endM = m + 2;
      let endY = y;
      if (endM > 12) { endM -= 12; endY++; }
      const lastDay = new Date(endY, endM, 0).getDate();
      let chunkTo = `${endY}${String(endM).padStart(2, '0')}${String(lastDay).padStart(2, '0')}`;
      if (chunkTo > endYMD) chunkTo = endYMD;

      chunks.push({ from: chunkFrom, to: chunkTo, label: `${monthNames[m]}-${monthNames[endM]} ${endY}` });

      m = endM + 1;
      if (m > 12) { m -= 12; y = endY + 1; } else { y = endY; }
      if (`${y}${String(m).padStart(2, '0')}01` > endYMD) break;
    }
    return chunks;
  };

  console.log('[Clause44] Phase 2: Fetching GST-filtered vouchers directly in quarterly chunks (Q1..Q4) to prevent Port 9000 XML timeouts...');
  const quarters = generateQuarterlyChunks(from, to);
  const quarterlyResponses: string[] = [];

  for (let i = 0; i < quarters.length; i++) {
    const q = quarters[i];
    console.log(`[Clause44] Phase 2: Fetching quarter ${i + 1}/${quarters.length}: ${q.label} (${q.from} -> ${q.to})`);
    try {
      const qXml = buildGSTVoucherXml(q.from, q.to);
      const qResp = await sendTallyRequest(qXml, config, 60000);
      quarterlyResponses.push(qResp);
      console.log(`[Clause44] Phase 2: Quarter ${q.label} fetched successfully.`);
    } catch (qErr: any) {
      console.error(`[Clause44] Phase 2: Quarter ${q.label} failed:`, qErr?.message);
    }
  }

  let gstVoucherResp: string;
  if (quarterlyResponses.length === 0) {
    console.warn('[Clause44] Phase 2 failed entirely. All expenses will be classified as Non-GST.');
    gstVoucherResp = '<ENVELOPE><BODY><DATA><COLLECTION></COLLECTION></DATA></BODY></ENVELOPE>';
  } else {
    const allEntries: string[] = [];
    for (const resp of quarterlyResponses) {
      const entryMatches = resp.match(/<LEDGERENTRY>[\s\S]*?<\/LEDGERENTRY>/gi);
      if (entryMatches) allEntries.push(...entryMatches);
    }
    gstVoucherResp = `<ENVELOPE><BODY><DATA><COLLECTION>${allEntries.join('\n')}</COLLECTION></DATA></BODY></ENVELOPE>`;
    console.log(`[Clause44] Phase 2: Quarterly fetch complete. Merged ${allEntries.length} LEDGERENTRY nodes.`);
  }

  console.log('[Clause44] Phase 2 response (first 1000 chars):', gstVoucherResp.substring(0, 1000));

  // ── Step G: Parse GST voucher LEDGERENTRY nodes ─────────────────────────────
  type VchEntry = { ledgerName: string; amount: number; isDebit: boolean };
  type VchRecord = {
    key: string;
    date: string;
    voucherNumber: string;
    voucherType: string;
    entries: VchEntry[];
  };

  const gstVoucherMap = new Map<string, VchRecord>();

  const vchDoc = parseXml(gstVoucherResp);
  const entryNodes = getAllElements(vchDoc, 'LEDGERENTRY');

  console.log('[Clause44] GST LEDGERENTRY nodes found:', entryNodes.length);

  for (const node of entryNodes) {
    const vchGuid    = getTextContent(node, 'VCHGUID').trim();
    const vchNumber  = getTextContent(node, 'VCHNUMBER').trim();
    const vchDate    = tallyDateToISO(getTextContent(node, 'VCHDATE'));
    const vchType    = getTextContent(node, 'VCHTYPE').trim();
    const ledgerName = unescapeXml(getTextContent(node, 'LEDGERNAME')).replace(/\s+/g, ' ').trim().toUpperCase();
    const amtStr     = getTextContent(node, 'AMOUNT').replace(/[₹,\s]/g, '').trim();
    const amount     = Math.abs(parseFloat(amtStr) || 0);
    const isDebit    = getTextContent(node, 'ISDEEMEDPOSITIVE').toUpperCase() === 'YES' || parseFloat(amtStr) < 0;

    if (!ledgerName || amount === 0) continue;

    const key = vchGuid || `${vchNumber}||${vchDate}`;
    if (!gstVoucherMap.has(key)) {
      gstVoucherMap.set(key, { key, date: vchDate, voucherNumber: vchNumber, voucherType: vchType, entries: [] });
    }
    gstVoucherMap.get(key)!.entries.push({ ledgerName, amount, isDebit });
  }

  console.log('[Clause44] GST vouchers assembled:', gstVoucherMap.size);

  // ── Step H: Bifurcate into Table A (GST), Table B (Non-GST), Table C (Review) ──
  const gstMap    = new Map<string, number>();
  const nonGstMap = new Map<string, number>();
  const manualReview: Clause44ManualReview[] = [];
  const gstVoucherDetailMap    = new Map<string, { voucherNumber: string; date: string; voucherType: string; amount: number; taxLedgersFound: string[] }[]>();
  const nonGstVoucherDetailMap = new Map<string, { voucherNumber: string; date: string; voucherType: string; amount: number; taxLedgersFound: string[] }[]>();

  // Step H1: Process GST vouchers — extract expense amounts in GST-containing vouchers
  for (const [, vch] of gstVoucherMap.entries()) {
    const expenseEntries = vch.entries.filter(e =>
      expenseLedgerSet.has(e.ledgerName) &&
      e.amount > 0 &&
      !e.ledgerName.includes('ROUND OFF') &&
      !e.ledgerName.includes('ROUNDING')
    );
    if (expenseEntries.length === 0) continue;

    const foundTaxLedgers = vch.entries
      .filter(e => userTaxLedgers.has(e.ledgerName))
      .map(e => e.ledgerName);

    const uniqueLedgers = Array.from(new Set(expenseEntries.map(e => e.ledgerName)));

    for (const entry of expenseEntries) {
      const netAmt = entry.isDebit ? entry.amount : -entry.amount;
      gstMap.set(entry.ledgerName, (gstMap.get(entry.ledgerName) || 0) + netAmt);
      if (!gstVoucherDetailMap.has(entry.ledgerName)) gstVoucherDetailMap.set(entry.ledgerName, []);
      gstVoucherDetailMap.get(entry.ledgerName)!.push({
        voucherNumber: vch.voucherNumber,
        date: vch.date,
        voucherType: vch.voucherType,
        amount: netAmt,
        taxLedgersFound: foundTaxLedgers,
      });
    }

    if (uniqueLedgers.length > 1) {
      manualReview.push({
        voucherNumber: vch.voucherNumber,
        date: vch.date,
        voucherType: vch.voucherType,
        expenseLedgers: expenseEntries.map(e => ({ name: e.ledgerName, amount: e.isDebit ? e.amount : -e.amount })),
        taxLedgersFound: foundTaxLedgers,
        reason: `Composite voucher: ${uniqueLedgers.length} unique expense ledgers. All expense lines have been automatically aggregated into Table A, but are listed here for audit reference.`,
      });
    }
  }

  // Step H2: Cap GST amounts to Phase 1 ledger total and derive Non-GST amounts
  for (const [ledgerName, totalAmount] of expenseLedgerTotals.entries()) {
    const rawGstAmount = gstMap.get(ledgerName) || 0;
    // Cap GST amount to not exceed actual Tally Net Closing Balance
    const gstAmount = Math.min(rawGstAmount, totalAmount);
    if (gstAmount > 0) {
      gstMap.set(ledgerName, gstAmount);
    } else {
      gstMap.delete(ledgerName);
    }

    const nonGstAmount = totalAmount - gstAmount;
    if (Math.abs(nonGstAmount) > 0.50) {
      nonGstMap.set(ledgerName, nonGstAmount);
      nonGstVoucherDetailMap.set(ledgerName, [{
        voucherNumber: '(Balance-derived)',
        date: fromDate,
        voucherType: 'Aggregate',
        amount: nonGstAmount,
        taxLedgersFound: [],
      }]);
    }
  }

  console.log('[Clause44] GST ledgers:', gstMap.size, '| Non-GST ledgers:', nonGstMap.size, '| Manual review:', manualReview.length);

  const getGroupLevels = (groupName: string): { primary: string; sub1: string; sub2: string } => {
    let current = cleanName(groupName);
    const path: string[] = [];
    const visited = new Set<string>();
    while (current && !visited.has(current)) {
      if (current && current !== 'PRIMARY') {
        path.unshift(current);
      }
      visited.add(current);
      current = groupParentMap.get(current) || '';
    }
    return {
      primary: path[0] || '',
      sub1: path.length > 1 ? path[1] : '',
      sub2: path.length > 2 ? path[path.length - 1] : ''
    };
  };

  const toRows = (m: Map<string, number>, vMap: Map<string, { voucherNumber: string; date: string; voucherType: string; amount: number; taxLedgersFound: string[] }[]>): Clause44Row[] =>
    Array.from(m.entries())
      .filter(([ledgerName]) => expenseLedgerSet.has(ledgerName))
      .map(([ledgerName, amount]) => {
        const parent = ledgerParentMap.get(ledgerName) || '';
        const lvls = parent ? getGroupLevels(parent) : { primary: '', sub1: '', sub2: '' };
        return {
          ledgerName,
          amount,
          primaryGroup: lvls.primary,
          subGroup1: lvls.sub1,
          subGroup2: lvls.sub2,
          voucherBreakdown: (vMap.get(ledgerName) || []).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
        };
      })
      .filter(row => ALLOWED_PNL_EXPENSE_ROOTS.has(row.primaryGroup) || ALLOWED_FIXED_ASSET_ROOTS.has(row.primaryGroup))
      .sort((a, b) => b.amount - a.amount);

  return {
    gstApplicable: toRows(gstMap, gstVoucherDetailMap),
    nonGst: toRows(nonGstMap, nonGstVoucherDetailMap),
    manualReview: manualReview.sort((a, b) => b.expenseLedgers.reduce((s, e) => s + e.amount, 0) - a.expenseLedgers.reduce((s, e) => s + e.amount, 0)),
    companyName: companyInfo.name,
  };
}

// ─── MODULE 3.3: Ledger Voucher Import ────────────────────────

export interface TallyLedgerListItem {
  name: string;
  parent: string;
  closingBalance: number;
  /** Signed opening balance from Tally memory: positive = Debit (Dr), negative = Credit (Cr) */
  signedOpeningBalance?: number;
  /** Signed closing balance from Tally memory: positive = Debit (Dr), negative = Credit (Cr) */
  signedClosingBalance?: number;
}

/**
 * Parse a Tally balance string into a signed number using standard accounting sign:
 *   positive (+) = Debit (Dr)
 *   negative (-) = Credit (Cr)
 *   0            = Nil
 *
 * Handles both explicit Dr/Cr suffixes (e.g. "50,000.00 Dr", "50,000.00 Cr")
 * and raw Tally XML numbers (negative = Debit, positive = Credit).
 */
export function parseTallySignedBalance(raw: string | undefined | null): number {
  if (!raw) return 0;
  const trimmed = unescapeXml(raw).trim();
  if (!trimmed) return 0;
  const upper = trimmed.toUpperCase();
  const hasDr = /\bDR\b/.test(upper) || upper.endsWith('DR');
  const hasCr = /\bCR\b/.test(upper) || upper.endsWith('CR');
  const numericStr = trimmed.replace(/[₹,\s]/g, '').replace(/Dr|Cr/gi, '').trim();
  const num = parseFloat(numericStr);
  if (isNaN(num) || num === 0) return 0;
  if (hasDr) return Math.abs(num);
  if (hasCr) return -Math.abs(num);
  // Raw Tally XML numeric convention: negative = Debit (+), positive = Credit (-)
  return -num;
}

/** Fetch every Tally group with its parent group (used to roll custom groups up to primary groups) */
export async function fetchAllGroupNames(
  config: TallyConnectionConfig = DEFAULT_CONFIG
): Promise<{ name: string; parent: string }[]> {
  const xml = `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>AllGroupList</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="AllGroupList">
            <TYPE>Group</TYPE>
            <FETCH>Name, Parent</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;

  const resp = await sendTallyRequest(xml, config, 20000);
  const results: { name: string; parent: string }[] = [];
  const blockRegex = /<GROUP([^>]*)>([\s\S]*?)<\/GROUP>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRegex.exec(resp)) !== null) {
    const nameAttr = m[1].match(/NAME="([^"]+)"/i);
    const name = nameAttr ? unescapeXml(nameAttr[1]).trim() : '';
    if (!name) continue;
    const parentMatch = m[2].match(/<PARENT[^>]*>([^<]*)<\/PARENT>/i);
    const parent = parentMatch ? unescapeXml(parentMatch[1]).trim() : '';
    results.push({ name, parent });
  }
  return results;
}

/** Fetch all ledger names from Tally for the user to search/select */
export async function fetchAllLedgerNames(
  config: TallyConnectionConfig = DEFAULT_CONFIG
): Promise<TallyLedgerListItem[]> {
  const xml = `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>AllLedgerList</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="AllLedgerList">
            <TYPE>Ledger</TYPE>
            <FETCH>Name, Parent, OpeningBalance, ClosingBalance</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;

  const resp = await sendTallyRequest(xml, config, 20000);
  const results: TallyLedgerListItem[] = [];

  const blockRegex = /<LEDGER([^>]*)>([\s\S]*?)<\/LEDGER>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRegex.exec(resp)) !== null) {
    const name = extractLedgerNameFromBlock(m[1], m[2]);
    if (!name) continue;

    const parentMatch = m[2].match(/<PARENT[^>]*>([^<]+)<\/PARENT>/i);
    const parent = parentMatch ? unescapeXml(parentMatch[1]).trim() : '';

    const obMatch = m[2].match(/<OPENINGBALANCE[^>]*>([^<]+)<\/OPENINGBALANCE>/i);
    const signedOpeningBalance = obMatch ? parseTallySignedBalance(obMatch[1]) : 0;

    const cbMatch = m[2].match(/<CLOSINGBALANCE[^>]*>([^<]+)<\/CLOSINGBALANCE>/i);
    const closingBalance = cbMatch ? safeNum(cbMatch[1]) : 0;
    const signedClosingBalance = cbMatch ? parseTallySignedBalance(cbMatch[1]) : 0;

    results.push({ name, parent, closingBalance, signedOpeningBalance, signedClosingBalance });
  }

  return results.sort((a, b) => a.name.localeCompare(b.name));
}

export interface LedgerBalanceSummary {
  ledgerName: string;
  parent: string;
  /** Signed opening balance as of fromDate: positive = Debit (Dr), negative = Credit (Cr) */
  openingBalance: number;
  /** Signed closing balance as of toDate: positive = Debit (Dr), negative = Credit (Cr) */
  closingBalance: number;
  /** Period Debit total */
  tallyDebitTotal: number;
  /** Period Credit total */
  tallyCreditTotal: number;
}

interface RawLedgerBalanceRecord {
  name: string;
  parent: string;
  openingBalance: number;
  closingBalance: number;
}

function parseLedgerBalanceResponse(resp: string): Map<string, RawLedgerBalanceRecord> {
  const map = new Map<string, RawLedgerBalanceRecord>();
  const blockRegex = /<LEDGER([^>]*)>([\s\S]*?)<\/LEDGER>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRegex.exec(resp)) !== null) {
    const name = extractLedgerNameFromBlock(m[1], m[2]);
    if (!name) continue;
    const body = m[2];
    const parentMatch = body.match(/<PARENT[^>]*>([^<]+)<\/PARENT>/i);
    const parent = parentMatch ? unescapeXml(parentMatch[1]).trim() : '';

    const obMatch = body.match(/<OPENINGBALANCE[^>]*>([^<]+)<\/OPENINGBALANCE>/i);
    const cbMatch = body.match(/<CLOSINGBALANCE[^>]*>([^<]+)<\/CLOSINGBALANCE>/i);

    const rec: RawLedgerBalanceRecord = {
      name,
      parent,
      openingBalance: obMatch ? parseTallySignedBalance(obMatch[1]) : 0,
      closingBalance: cbMatch ? parseTallySignedBalance(cbMatch[1]) : 0,
    };

    const upperKey = name.replace(/\s+/g, ' ').trim().toUpperCase();
    map.set(upperKey, rec);
  }
  return map;
}

/**
 * Fetch exact period Closing Balance (as of toDate) and derive exact period Opening Balance
 * (as of fromDate) for the requested ledgers using ONE sequential, crash-safe Tally query.
 *
 * Why a single sequential query without SVFROMDATE / DebitTotals / FILTER:
 *  - Firing concurrent XML requests (Promise.all) or evaluating DebitTotals/CreditTotals +
 *    pre-BooksFrom dates inside a Ledger collection can crash TallyPrime's XML server.
 *  - Querying Ledger ClosingBalance as of SVTODATE (same safe pattern as AuditModule) returns
 *    Tally's exact Closing Balance as of toDate.
 *  - Subtracting net period vouchers (periodDebit - periodCredit) yields the exact Opening Balance
 *    as of fromDate for full-year, multi-year, and mid-year periods alike.
 */
export async function fetchLedgerBalances(
  ledgerNames: string[],
  _fromDate: string,
  toDate: string,
  config: TallyConnectionConfig = DEFAULT_CONFIG,
  periodEntries?: LedgerVoucherEntry[]
): Promise<Map<string, LedgerBalanceSummary>> {
  const result = new Map<string, LedgerBalanceSummary>();
  if (!ledgerNames || ledgerNames.length === 0) return result;

  const to = formatToTallyDate(toDate);

  const xml = `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>LedgerBalancesAsOfDate</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        ${to ? `<SVTODATE>${to}</SVTODATE>` : ''}
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="LedgerBalancesAsOfDate">
            <TYPE>Ledger</TYPE>
            <FETCH>Name, Parent, OpeningBalance, ClosingBalance</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;

  const resp = await sendTallyRequest(xml, config, 30000);
  const balMap = parseLedgerBalanceResponse(resp);

  // Aggregate period Debit & Credit from fetched vouchers per ledger
  const voucherTotals = new Map<string, { debit: number; credit: number }>();
  if (periodEntries && periodEntries.length > 0) {
    for (const e of periodEntries) {
      const k = e.ledgerName.replace(/\s+/g, ' ').trim().toUpperCase();
      const curr = voucherTotals.get(k) || { debit: 0, credit: 0 };
      curr.debit += e.debit || 0;
      curr.credit += e.credit || 0;
      voucherTotals.set(k, curr);
    }
  }

  for (const requestedName of ledgerNames) {
    const normKey = requestedName.replace(/\s+/g, ' ').trim().toUpperCase();
    const rec = balMap.get(normKey);
    const vTot = voucherTotals.get(normKey) || { debit: 0, credit: 0 };

    if (!rec) {
      result.set(requestedName, {
        ledgerName: requestedName,
        parent: '',
        openingBalance: 0,
        closingBalance: vTot.debit - vTot.credit,
        tallyDebitTotal: vTot.debit,
        tallyCreditTotal: vTot.credit,
      });
      continue;
    }

    const closingBalance = rec.closingBalance;
    const netChange = vTot.debit - vTot.credit;
    const openingBalance = periodEntries
      ? Math.round((closingBalance - netChange) * 100) / 100
      : rec.openingBalance;

    result.set(requestedName, {
      ledgerName: requestedName,
      parent: rec.parent,
      openingBalance,
      closingBalance,
      tallyDebitTotal: vTot.debit,
      tallyCreditTotal: vTot.credit,
    });
  }

  return result;
}

export interface LedgerVoucherEntry {
  date: string;
  voucherNumber: string;
  voucherType: string;
  partyName: string;
  debit: number;
  credit: number;
  narration: string;
  ledgerName: string;
  /** Every ledger line of the voucher (not just the selected ones). Dr positive, Cr negative. Used by the columnar export. */
  voucherLedgers?: { ledgerName: string; signedAmount: number }[];
}

/** Fetch all vouchers/transactions for specified ledger names */
/** Fetch all vouchers/transactions for specified ledger names */
export async function fetchLedgerVouchers(
  ledgerNames: string[],
  fromDate: string,
  toDate: string,
  config: TallyConnectionConfig = DEFAULT_CONFIG
): Promise<LedgerVoucherEntry[]> {
  if (!ledgerNames || ledgerNames.length === 0) return [];

  const from = formatToTallyDate(fromDate);
  const to = formatToTallyDate(toDate);
  const allEntries: LedgerVoucherEntry[] = [];
  const targetSet = new Set(ledgerNames.map(l => l.trim().toUpperCase()));

  // Process selected ledgers in chunks of 15 to keep query XML clean & fast
  const CHUNK_SIZE = 15;
  for (let i = 0; i < ledgerNames.length; i += CHUNK_SIZE) {
    const chunk = ledgerNames.slice(i, i + CHUNK_SIZE);
    const safeConditions = chunk.map(l => `$LedgerName = "${escapeXml(l)}"`).join(' OR ');

    const collName = `LedgerVchChunk_${i}`;

    const xml = `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>${collName}</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        ${from ? `<SVFROMDATE>${from}</SVFROMDATE>` : ''}
        ${to ? `<SVTODATE>${to}</SVTODATE>` : ''}
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="${collName}">
            <TYPE>Voucher</TYPE>
            <FILTER>HasTargetLedger</FILTER>
            <FETCH>Date, VoucherNumber, VoucherTypeName, PartyLedgerName, Narration, ALLLEDGERENTRIES.LIST.*, LEDGERENTRIES.LIST.*</FETCH>
          </COLLECTION>
          <SYSTEM TYPE="FORMULAS" NAME="HasTargetLedger">
            ($$FilterCount:AllLedgerEntries:IsTargetLedger > 0 OR $$FilterCount:LedgerEntries:IsTargetLedger > 0) AND NOT $IsCancelled AND NOT $IsOptional
          </SYSTEM>
          <SYSTEM TYPE="FORMULAS" NAME="IsTargetLedger">
            ${safeConditions}
          </SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;

    try {
      const resp = await sendTallyRequest(xml, config, 45000);
      
      // Parse voucher blocks
      const voucherRegex = /<VOUCHER([^>]*)>([\s\S]*?)<\/VOUCHER>/gi;
      let vm: RegExpExecArray | null;
      while ((vm = voucherRegex.exec(resp)) !== null) {
        const block = vm[2];

        const dateMatch = block.match(/<DATE[^>]*>([^<]+)<\/DATE>/i);
        const rawDate = dateMatch ? dateMatch[1].trim() : '';
        const date = rawDate ? tallyDateToISO(rawDate) : '';

        const vnMatch = block.match(/<VOUCHERNUMBER[^>]*>([^<]+)<\/VOUCHERNUMBER>/i);
        const voucherNumber = vnMatch ? unescapeXml(vnMatch[1]).trim() : '';

        const vtMatch = block.match(/<VOUCHERTYPENAME[^>]*>([^<]+)<\/VOUCHERTYPENAME>/i);
        const voucherType = vtMatch ? unescapeXml(vtMatch[1]).trim() : '';

        const partyMatch = block.match(/<PARTYLEDGERNAME[^>]*>([^<]+)<\/PARTYLEDGERNAME>/i);
        const partyName = partyMatch ? unescapeXml(partyMatch[1]).trim() : '';

        const narrationMatch = block.match(/<NARRATION[^>]*>([^<]+)<\/NARRATION>/i);
        const narration = narrationMatch ? unescapeXml(narrationMatch[1]).trim() : '';

        // Extract all ledger entries (both ALLLEDGERENTRIES and LEDGERENTRIES)
        const entryRegex = /<(ALLLEDGERENTRIES|LEDGERENTRIES)\.LIST>([\s\S]*?)<\/\1\.LIST>/gi;
        let em: RegExpExecArray | null;
        const voucherEntries: { ledgerName: string; rawAmt: number; isDebit: boolean }[] = [];

        while ((em = entryRegex.exec(block)) !== null) {
          const eBlock = em[2];
          const lnMatch = eBlock.match(/<LEDGERNAME[^>]*>([^<]+)<\/LEDGERNAME>/i);
          const lName = lnMatch ? unescapeXml(lnMatch[1]).trim() : '';
          if (!lName) continue;

          const amtMatch = eBlock.match(/<AMOUNT[^>]*>([^<]+)<\/AMOUNT>/i);
          const rawAmt = amtMatch ? parseFloat(amtMatch[1].replace(/[₹,\s]/g, '').replace(/Dr|Cr/gi, '').trim()) : 0;

          const isDeemedPosMatch = eBlock.match(/<ISDEEMEDPOSITIVE[^>]*>([^<]+)<\/ISDEEMEDPOSITIVE>/i);
          const isDeemedPos = isDeemedPosMatch ? isDeemedPosMatch[1].trim().toLowerCase() : '';

          let isDebit = false;
          if (isDeemedPos === 'yes') isDebit = true;
          else if (isDeemedPos === 'no') isDebit = false;
          else isDebit = rawAmt < 0;

          voucherEntries.push({ ledgerName: lName, rawAmt, isDebit });
        }

        // Push entry for any ledger in this voucher that matches our target list
        for (const ve of voucherEntries) {
          if (targetSet.has(ve.ledgerName.toUpperCase())) {
            // Find counter party (if partyName is missing or same as ledger)
            let counterParty = partyName;
            if (!counterParty || counterParty.toUpperCase() === ve.ledgerName.toUpperCase()) {
              const counter = voucherEntries.find(x => x.ledgerName.toUpperCase() !== ve.ledgerName.toUpperCase());
              if (counter) counterParty = counter.ledgerName;
            }

            allEntries.push({
              date,
              voucherNumber,
              voucherType,
              partyName: counterParty,
              debit: ve.isDebit ? Math.abs(ve.rawAmt) : 0,
              credit: !ve.isDebit ? Math.abs(ve.rawAmt) : 0,
              narration,
              ledgerName: ve.ledgerName,
              voucherLedgers: voucherEntries.map(x => ({
                ledgerName: x.ledgerName,
                signedAmount: x.isDebit ? Math.abs(x.rawAmt) : -Math.abs(x.rawAmt),
              })),
            });
          }
        }
      }
    } catch (err) {
      console.error(`[TallyAPI] Error fetching vouchers for chunk [${chunk.join(', ')}]:`, err);
    }
  }

  // Sort by date ascending
  allEntries.sort((a, b) => a.date.localeCompare(b.date));
  return allEntries;
}
