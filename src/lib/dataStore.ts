import fs from 'fs';
import os from 'os';
import path from 'path';
import { cache } from 'react';
import { after } from 'next/server';
import { BRAND_SHEET_NAME } from './brand';
import { EMPTY_SETTINGS } from './seedData';
import { normalizeRole, resolvePermissionsForEmployee } from './permissions';
import { validatePartnerSettlementPayment } from './finance';
import { isVapidConfigured, sendPushBroadcast, type PushBroadcastResult } from './push';
import { isAllowedPaymentMethod, isSafeWebhookUrl, maskApplicantName, normalizeDigits } from './security';
import { isSupabaseConfigured, uploadPublicMediaToSupabase } from './supabaseServer';
import {
  sbBulkUpsertRows,
  sbClearDemoTables,
  sbDeleteRow,
  sbEnqueueSyncFailure,
  sbFetchAdminBundleRaw,
  sbFetchAiTeamWorkspaceRaw,
  sbFetchEmployeesRaw,
  sbFetchPublicBundleRaw,
  sbFetchPushSubscribersRaw,
  sbFetchSingleRow,
  sbFetchTrackingCandidate,
  sbGetCoreTableCounts,
  sbGetSyncQueueSummary,
  sbListRetryableSyncRows,
  sbUpdateSyncQueueRow,
  sbUpsertMediaAsset,
  sbUpsertRow,
  toSupabaseAiKnowledgeRow,
  toSupabaseAiTaskRow,
  toSupabaseAttendanceRow,
  toSupabaseAuditLogRow,
  toSupabaseBlogRow,
  toSupabaseCallingQueueRow,
  toSupabaseCountryRow,
  toSupabaseEmployeeRow,
  toSupabaseLeadRow,
  toSupabaseMarketingRow,
  toSupabaseNoticeRow,
  toSupabasePartnerLedgerRow,
  toSupabasePartnerRow,
  toSupabasePaymentRow,
  toSupabasePushSubscriberRow,
  toSupabaseStoryRow,
  toSupabaseStudentRow,
  type SupabaseCoreTable,
  type SyncQueueRow,
} from './supabaseStore';
import {
  extractDriveFileId,
  normalizeDriveImageUrl,
  normalizeVisaProgram,
  summarizeCountryVisaTypes,
} from './visaPrograms';
import type {
  AiApprovalStatus,
  AiKnowledgeCategory,
  AiKnowledgeEntry,
  AiTaskRecord,
  AiTaskStatus,
  AttendanceLog,
  AuditLogEntry,
  AutomationLog,
  BlogPost,
  CallingQueueItem,
  CallingQueueStatus,
  ChecklistItem,
  ClientNoteEntry,
  CountryProgram,
  CountryVisaProgram,
  CrmStage,
  Employee,
  Lead,
  MarketingPost,
  NoticeItem,
  Partner,
  PartnerLedgerEntry,
  PaymentRecord,
  PermissionKey,
  PublicTrackingResult,
  PushSubscriptionRecord,
  SiteSettings,
  StudentDocument,
  StudentFile,
  SuccessStory,
} from './types';

const LOCAL_STORE_VERSION = 2;

export interface LocalDatabase {
  storeVersion?: number;
  settings: SiteSettings;
  countries: CountryProgram[];
  leads: Lead[];
  students: StudentFile[];
  partners: Partner[];
  partnerLedger: PartnerLedgerEntry[];
  payments: PaymentRecord[];
  notices: NoticeItem[];
  blogs: BlogPost[];
  employees: Employee[];
  attendance: AttendanceLog[];
  marketing: MarketingPost[];
  successStories: SuccessStory[];
  pushSubscribers: PushSubscriptionRecord[];
  auditLogs: AuditLogEntry[];
  automationLogs: AutomationLog[];
  aiTasks: AiTaskRecord[];
  callingQueue: CallingQueueItem[];
  aiKnowledgeBase: AiKnowledgeEntry[];
}

const DATA_DIR = path.resolve(os.tmpdir(), 'visa-consultancy-store');
const LOCAL_DB_FILE = path.resolve(DATA_DIR, 'local-store.json');

function ensureConfinedPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Unsafe persistence path detected.');
  }
  return resolved;
}

export function buildEmptyDb(): LocalDatabase {
  return {
    storeVersion: LOCAL_STORE_VERSION,
    settings: structuredClone(EMPTY_SETTINGS),
    countries: [],
    leads: [],
    students: [],
    partners: [],
    partnerLedger: [],
    payments: [],
    notices: [],
    blogs: [],
    employees: [],
    attendance: [],
    marketing: [],
    successStories: [],
    pushSubscribers: [],
    auditLogs: [],
    automationLogs: [],
    aiTasks: [],
    callingQueue: [],
    aiKnowledgeBase: [],
  };
}

function loadLocalDb(): LocalDatabase {
  try {
    const safeFile = ensureConfinedPath(LOCAL_DB_FILE);
    if (fs.existsSync(safeFile)) {
      const raw = fs.readFileSync(safeFile, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LocalDatabase>;
      // Automatically discard legacy v1 dummy-seeded local-store.json files
      if (parsed.storeVersion === LOCAL_STORE_VERSION) {
        const empty = buildEmptyDb();
        return {
          storeVersion: LOCAL_STORE_VERSION,
          settings: { ...empty.settings, ...(parsed.settings || {}) },
          countries: Array.isArray(parsed.countries) ? parsed.countries : [],
          leads: Array.isArray(parsed.leads) ? parsed.leads : [],
          students: Array.isArray(parsed.students) ? parsed.students : [],
          partners: Array.isArray(parsed.partners) ? parsed.partners : [],
          partnerLedger: Array.isArray(parsed.partnerLedger) ? parsed.partnerLedger : [],
          payments: Array.isArray(parsed.payments) ? parsed.payments : [],
          notices: Array.isArray(parsed.notices) ? parsed.notices : [],
          blogs: Array.isArray(parsed.blogs) ? parsed.blogs : [],
          employees: Array.isArray(parsed.employees) ? parsed.employees : [],
          attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
          marketing: Array.isArray(parsed.marketing) ? parsed.marketing : [],
          successStories: Array.isArray(parsed.successStories) ? parsed.successStories : [],
          pushSubscribers: Array.isArray(parsed.pushSubscribers) ? parsed.pushSubscribers : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          automationLogs: Array.isArray(parsed.automationLogs) ? parsed.automationLogs : [],
          aiTasks: Array.isArray(parsed.aiTasks) ? parsed.aiTasks : [],
          callingQueue: Array.isArray(parsed.callingQueue) ? parsed.callingQueue : [],
          aiKnowledgeBase: Array.isArray(parsed.aiKnowledgeBase) ? parsed.aiKnowledgeBase : [],
        };
      }
    }
  } catch (err) {
    console.error('[LocalDB read fallback]', err);
  }
  const fresh = buildEmptyDb();
  persistLocalDb(fresh);
  return fresh;
}

function persistLocalDb(db: LocalDatabase): void {
  try {
    const safeFile = ensureConfinedPath(LOCAL_DB_FILE);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = ensureConfinedPath(path.join(DATA_DIR, `local-store.${process.pid}.${Date.now()}.tmp`));
    fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmpFile, safeFile);
  } catch (err) {
    // On read-only serverless filesystems (e.g. Vercel when Apps Script is active), fail silently
    console.warn('[LocalDB write skipped]', err instanceof Error ? err.message : err);
  }
}

export function getAppsScriptSecret(env: NodeJS.ProcessEnv = process.env): string {
  return (env.APPS_SCRIPT_SECRET || env.API_SECRET || '').trim();
}

export function isAppsScriptConnected(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.APPS_SCRIPT_URL?.trim() && getAppsScriptSecret(env));
}

export function isStrictPersistenceEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    env.VERCEL === '1' ||
    env.VERCEL_ENV === 'production' ||
    env.VERCEL_ENV === 'preview' ||
    env.REQUIRE_REMOTE_PERSISTENCE === 'true'
  );
}

export function isPersistentBackendConnected(env: NodeJS.ProcessEnv = process.env): boolean {
  return isSupabaseConfigured(env) || isAppsScriptConnected(env);
}

/**
 * Prevents serverless deployments (e.g. Vercel) from silently falling back to ephemeral /tmp storage
 * and returning a false "Saved successfully" toast when remote database env vars are missing.
 */
export function assertPersistentBackendForWrite(env: NodeJS.ProcessEnv = process.env): void {
  const connected = isPersistentBackendConnected(env);
  if (!connected && isStrictPersistenceEnvironment(env)) {
    console.error(
      '[DataStore] Write blocked on serverless deployment: Neither Supabase nor Google Apps Script is configured in environment variables.'
    );
    throw new Error(
      'Changes could not be saved because the live database connection is not active on this server.'
    );
  }
}

/**
 * Executes a non-blocking background task safely inside Next.js Request lifecycle (via `after()`)
 * with an automatic floating-promise fallback for scripts and unit tests.
 */
function runInBackground(task: () => Promise<void>): void {
  const safeRun = async () => {
    try {
      await task();
    } catch (err) {
      console.error('[HybridSync] Background task failed:', err);
    }
  };
  try {
    after(safeRun);
  } catch {
    void safeRun();
  }
}

/**
 * Dispatches a one-way background backup write to Google Sheets when Supabase is primary.
 * Never blocks the user response; any failure is queued into `sync_queue` for 1-click retry.
 */
function dispatchSheetBackupNonBlocking(opts: {
  action: string;
  tabName: string;
  recordId: string;
  payload: unknown;
}): void {
  if (!isAppsScriptConnected()) return;
  runInBackground(async () => {
    try {
      await callAppsScriptPost(opts.action, opts.payload);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      console.warn(`[HybridSync] Sheet backup queued for retry (${opts.action}):`, errorMessage);
      const safePayload: Record<string, unknown> =
        Array.isArray(opts.payload)
          ? { items: opts.payload }
          : opts.payload && typeof opts.payload === 'object'
          ? (opts.payload as Record<string, unknown>)
          : { value: opts.payload };
      await sbEnqueueSyncFailure({
        targetType: 'sheet',
        action: opts.action,
        tabName: opts.tabName,
        recordId: opts.recordId,
        payload: safePayload,
        errorMessage,
      });
    }
  });
}

/**
 * Writes an entity upsert to Supabase Primary (instant) + queues Google Sheet background backup.
 * Falls back transparently to synchronous Apps Script POST if Supabase is not configured yet.
 */
async function persistEntityUpsert(opts: {
  table: SupabaseCoreTable;
  supabaseRow: Record<string, unknown>;
  sheetAction: string;
  sheetTabName: string;
  recordId: string;
  sheetPayload: unknown;
}): Promise<void> {
  assertPersistentBackendForWrite();
  if (isSupabaseConfigured()) {
    await sbUpsertRow(opts.table, opts.supabaseRow);
    dispatchSheetBackupNonBlocking({
      action: opts.sheetAction,
      tabName: opts.sheetTabName,
      recordId: opts.recordId,
      payload: opts.sheetPayload,
    });
    return;
  }
  await callAppsScriptPost(opts.sheetAction, opts.sheetPayload);
}

/**
 * Deletes an entity from Supabase Primary (instant) + queues Google Sheet background delete.
 * Falls back transparently to synchronous Apps Script POST if Supabase is not configured yet.
 */
async function persistEntityDelete(opts: {
  table: SupabaseCoreTable;
  sheetTabName: string;
  idKey: string;
  idValue: string;
}): Promise<void> {
  assertPersistentBackendForWrite();
  const deletePayload = { tab: opts.sheetTabName, id_key: opts.idKey, id_value: opts.idValue };
  if (isSupabaseConfigured()) {
    await sbDeleteRow(opts.table, opts.idValue);
    dispatchSheetBackupNonBlocking({
      action: 'delete_row',
      tabName: opts.sheetTabName,
      recordId: opts.idValue,
      payload: deletePayload,
    });
    return;
  }
  await callAppsScriptPost('delete_row', deletePayload);
}

export interface SchemaTabAudit {
  tab: string;
  exists: boolean;
  rowCount: number;
  expectedCount: number;
  missingColumns: string[];
}

export interface DriveBucketAudit {
  key: string;
  label: string;
  isPublic: boolean;
  configured: boolean;
  accessible: boolean;
  publicAccessOk: boolean;
}

export interface StorageAuditReport {
  rootConfigured: boolean;
  rootAccessible: boolean;
  rootName: string;
  buckets: DriveBucketAudit[];
}

export interface SyncDiagnostics {
  status: 'connected' | 'unauthorized' | 'error' | 'local';
  message: string;
  checkedAt: string;
  latencyMs?: number;
  details?: {
    urlKind?: 'exec' | 'dev' | 'other';
    scriptVersion?: string;
    spreadsheetName?: string;
    secretConfiguredInScript?: boolean;
    secretPropertyName?: string | null;
    tabCounts?: Record<string, number>;
    schemaAudit?: SchemaTabAudit[];
    storageAudit?: StorageAuditReport;
    metaConfigured?: boolean;
  };
}

/**
 * Pure helper: trusts an explicit remote array (even if empty `[]` after Clear Demo Data)
 * so deleted Google Sheet rows NEVER resurrect local rows.
 */
export function mergeRemoteCollection<T>(
  remoteVal: unknown,
  fallback: T[],
  mapper?: (row: Record<string, unknown>) => T
): T[] {
  if (!Array.isArray(remoteVal)) return fallback;
  return mapper
    ? (remoteVal as Array<Record<string, unknown>>).map(mapper)
    : (remoteVal as T[]);
}

function classifyAppsScriptUrl(rawUrl: string): 'exec' | 'dev' | 'other' {
  if (rawUrl.includes('/exec')) return 'exec';
  if (rawUrl.includes('/dev')) return 'dev';
  return 'other';
}

async function callAppsScriptGetWithDiag<T>(
  resource: string,
  extraParams?: Record<string, string>,
  options?: { noStore?: boolean; skipSecret?: boolean }
): Promise<{ data: T | null; diagnostics: SyncDiagnostics }> {
  const checkedAt = new Date().toISOString();
  if (!isAppsScriptConnected()) {
    return {
      data: null,
      diagnostics: {
        status: 'local',
        message: 'APPS_SCRIPT_URL or APPS_SCRIPT_SECRET not configured — using clean local store.',
        checkedAt,
      },
    };
  }
  const baseUrl = process.env.APPS_SCRIPT_URL!.trim();
  const secret = getAppsScriptSecret();
  const urlKind = classifyAppsScriptUrl(baseUrl);

  if (urlKind === 'dev') {
    return {
      data: null,
      diagnostics: {
        status: 'error',
        message:
          'APPS_SCRIPT_URL ends with /dev (test deployment). Replace it with the /exec Web App URL from Deploy -> Manage deployments.',
        checkedAt,
        details: { urlKind },
      },
    };
  }

  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return {
      data: null,
      diagnostics: {
        status: 'error',
        message: 'APPS_SCRIPT_URL is not a valid URL. Paste the full https://script.google.com/macros/s/.../exec URL.',
        checkedAt,
        details: { urlKind },
      },
    };
  }

  url.searchParams.set('resource', resource);
  if (!options?.skipSecret) {
    url.searchParams.set('secret', secret);
  }
  if (extraParams) {
    Object.entries(extraParams).forEach(([k, v]) => url.searchParams.set(k, v));
  }

  try {
    const res = await fetch(
      url.toString(),
      options?.noStore !== false
        ? { method: 'GET', cache: 'no-store', redirect: 'follow' }
        : {
            method: 'GET',
            redirect: 'follow',
            next: { revalidate: 10, tags: ['cms-data', resource] },
          }
    );
    if (!res.ok) {
      const msg = `Google Apps Script returned HTTP ${res.status} on "${resource}".`;
      console.warn('[AppsScript GET HTTP fallback]', resource, res.status);
      return { data: null, diagnostics: { status: 'error', message: msg, checkedAt, details: { urlKind } } };
    }
    const text = await res.text();
    let json: { ok: boolean; data?: T; error?: string };
    try {
      json = JSON.parse(text) as { ok: boolean; data?: T; error?: string };
    } catch {
      const msg =
        'Apps Script returned HTML instead of JSON. Re-deploy Web App with Execute as: Me, Who has access: Anyone, and verify URL ends in /exec.';
      console.warn('[AppsScript GET parse fallback]', resource);
      return { data: null, diagnostics: { status: 'error', message: msg, checkedAt, details: { urlKind } } };
    }
    if (!json.ok) {
      const errText = String(json.error || 'Unknown Apps Script error');
      console.warn('[AppsScript GET fallback]', resource, errText);
      const isAuth = errText.toLowerCase().includes('unauthorized');
      return {
        data: null,
        diagnostics: {
          status: isAuth ? 'unauthorized' : 'error',
          message: isAuth
            ? `${errText} — Verify Apps Script -> Project Settings -> Script Properties has API_SECRET (or APPS_SCRIPT_SECRET) matching your Vercel APPS_SCRIPT_SECRET, paste Code.gs v2.2, and Deploy -> Manage deployments -> Edit -> New version.`
            : errText,
          checkedAt,
          details: { urlKind },
        },
      };
    }
      return {
        data: json.data ?? null,
        diagnostics: {
          status: 'connected',
          message: `Live Google Sheets (${BRAND_SHEET_NAME}) & Drive connected.`,
          checkedAt,
          details: { urlKind },
        },
      };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error connecting to Apps Script.';
    console.warn('[AppsScript GET fallback]', resource, msg);
    return { data: null, diagnostics: { status: 'error', message: msg, checkedAt, details: { urlKind } } };
  }
}

async function callAppsScriptGet<T>(
  resource: string,
  extraParams?: Record<string, string>,
  options?: { noStore?: boolean }
): Promise<T | null> {
  const { data } = await callAppsScriptGetWithDiag<T>(resource, extraParams, options);
  return data;
}

export async function testSheetsConnection(): Promise<SyncDiagnostics> {
  const startedAt = Date.now();
  const checkedAt = new Date().toISOString();
  const metaConfigured = Boolean(
    process.env.META_PAGE_ID?.trim() && process.env.META_PAGE_ACCESS_TOKEN?.trim()
  );

  if (!isAppsScriptConnected()) {
    return {
      status: 'local',
      message: 'APPS_SCRIPT_URL or APPS_SCRIPT_SECRET is not set in environment variables.',
      checkedAt,
      latencyMs: Date.now() - startedAt,
      details: { metaConfigured },
    };
  }

  // Run health + auth probe in parallel for minimal diagnostic latency
  const [healthProbe, authProbe] = await Promise.all([
    callAppsScriptGetWithDiag<{
      version?: string;
      spreadsheetName?: string;
      secretConfigured?: boolean;
      secretPropertyName?: string | null;
      secretAuthorized?: boolean;
      tabCounts?: Record<string, number>;
      schemaAudit?: SchemaTabAudit[];
      storageAudit?: StorageAuditReport;
    }>('health', undefined, { noStore: true }),
    callAppsScriptGetWithDiag<Record<string, unknown>>('public_bundle', undefined, { noStore: true }),
  ]);

  const latencyMs = Date.now() - startedAt;
  const healthData = healthProbe.data;
  const details: SyncDiagnostics['details'] = {
    urlKind: classifyAppsScriptUrl(process.env.APPS_SCRIPT_URL!.trim()),
    scriptVersion: healthData?.version || (authProbe.diagnostics.status === 'connected' ? '2.0' : 'old/unknown'),
    spreadsheetName: healthData?.spreadsheetName,
    secretConfiguredInScript: healthData?.secretConfigured,
    secretPropertyName: healthData?.secretPropertyName,
    tabCounts: healthData?.tabCounts,
    schemaAudit: healthData?.schemaAudit,
    storageAudit: healthData?.storageAudit,
    metaConfigured,
  };

  if (authProbe.diagnostics.status === 'connected') {
    const sheetLabel = details.spreadsheetName || BRAND_SHEET_NAME;
    return {
      status: 'connected',
      message: `Connected live to "${sheetLabel}" (Code.gs v${details.scriptVersion}).`,
      checkedAt,
      latencyMs,
      details,
    };
  }

  if (healthData && healthData.secretConfigured === false) {
    return {
      status: 'unauthorized',
      message:
        'Connected to Apps Script, but NO secret is saved in Apps Script -> Project Settings -> Script Properties! Add property "APPS_SCRIPT_SECRET" with the exact same value as Vercel.',
      checkedAt,
      latencyMs,
      details,
    };
  }

  if (healthData && healthData.secretConfigured === true && healthData.secretAuthorized === false) {
    return {
      status: 'unauthorized',
      message: `Secret mismatch: Apps Script has "${healthData.secretPropertyName}" configured, but it does not match this server's APPS_SCRIPT_SECRET. Make both identical (no extra spaces).`,
      checkedAt,
      latencyMs,
      details,
    };
  }

  return {
    ...authProbe.diagnostics,
    latencyMs,
    details,
  };
}

export async function repairBackendSchemaAndStorage(): Promise<SyncDiagnostics> {
  const startedAt = Date.now();
  assertPersistentBackendForWrite();
  if (!isAppsScriptConnected()) {
    throw new Error('Google Sheets backend is not connected on this server.');
  }
  await callAppsScriptPost<{
    version?: string;
    spreadsheetName?: string;
    schemaAudit?: SchemaTabAudit[];
    storageAudit?: StorageAuditReport;
  }>('repair_schema_and_storage', {});
  invalidatePublicBundleCache();
  const fresh = await testSheetsConnection();
  return {
    ...fresh,
    latencyMs: Date.now() - startedAt,
  };
}

/**
 * Sends a mutation to live Google Apps Script.
 * Uses text/plain;charset=utf-8 (Apps Script redirect-safe POST format) AND passes
 * secret in both query string and JSON body so 302 redirects never drop auth.
 * NEVER silently swallows errors when APPS_SCRIPT_URL is connected.
 */
async function callAppsScriptPost<T>(action: string, data: unknown): Promise<T | null> {
  assertPersistentBackendForWrite();
  if (!isAppsScriptConnected()) return null;
  const baseUrl = process.env.APPS_SCRIPT_URL!.trim();
  const secret = getAppsScriptSecret();
  if (classifyAppsScriptUrl(baseUrl) === 'dev') {
    throw new Error(
      'APPS_SCRIPT_URL uses /dev instead of /exec. Update APPS_SCRIPT_URL to your deployed /exec Web App URL.'
    );
  }

  const postUrl = new URL(baseUrl);
  postUrl.searchParams.set('secret', secret);

  const res = await fetch(postUrl.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      secret,
      action,
      data,
    }),
    redirect: 'follow',
    cache: 'no-store',
    signal: AbortSignal.timeout(25000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Google Apps Script returned HTTP ${res.status} for "${action}". Check deployment access & New Version.`);
  }
  let json: { ok: boolean; data?: T; error?: string };
  try {
    json = JSON.parse(text) as { ok: boolean; data?: T; error?: string };
  } catch {
    throw new Error(
      `Google Apps Script returned non-JSON output for "${action}". Verify Web App is deployed as Execute as: Me, Access: Anyone with latest Code.gs v2.2.`
    );
  }
  if (!json.ok) {
    if (String(json.error || '').toLowerCase().includes('unauthorized')) {
      throw new Error(
        `${json.error} — Ensure APPS_SCRIPT_SECRET matches Apps Script -> Project Settings -> Script Properties (API_SECRET or APPS_SCRIPT_SECRET), then Deploy -> Manage deployments -> Edit -> New version.`
      );
    }
    throw new Error(json.error || `Google Apps Script rejected action "${action}".`);
  }
  return json.data ?? null;
}

/**
 * Pure helper: parses Google Sheet `Settings` rows onto EMPTY_SETTINGS.
 * Respects explicit empty strings ('') and NEVER injects dummy fallback strings!
 */
export function parseSettingsRows(rows: Array<Record<string, unknown>>): SiteSettings {
  const merged: SiteSettings = { ...EMPTY_SETTINGS };
  const record = merged as unknown as Record<string, string>;
  for (const row of rows) {
    const key = String(row.key || '').trim();
    if (!key) continue;
    const rawVal = row.value !== undefined && row.value !== null ? String(row.value) : '';
    const hasBnCol = row.value_bn !== undefined && row.value_bn !== null;
    const rawValBn = hasBnCol ? String(row.value_bn) : '';

    if (key in record) {
      record[key] = rawVal;
    }

    const bnKey = `${key}_bn`;
    if (bnKey in record && hasBnCol) {
      record[bnKey] = rawValBn;
    }
  }
  merged.logo_url = normalizeDriveImageUrl(merged.logo_url, 'image');
  merged.hero_image_url = normalizeDriveImageUrl(merged.hero_image_url, 'image');
  return merged;
}

function parseJsonSafe<T>(val: unknown, fallback: T): T {
  if (Array.isArray(val) || (typeof val === 'object' && val !== null)) return val as T;
  if (typeof val !== 'string' || !val.trim()) return fallback;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

function normalizeCountry(c: Record<string, unknown>): CountryProgram {
  const rawVisaPrograms = parseJsonSafe<Array<Partial<CountryVisaProgram>>>(
    c.visa_programs_json ?? c.visa_programs,
    []
  );
  const visaPrograms = Array.isArray(rawVisaPrograms) && rawVisaPrograms.length > 0
    ? rawVisaPrograms.map((vp, idx) => normalizeVisaProgram(vp, idx))
    : undefined;
  const computedVisaTypes = visaPrograms
    ? summarizeCountryVisaTypes(visaPrograms)
    : String(c.visa_types || '');

  return {
    slug: String(c.slug || ''),
    name_en: String(c.name_en || ''),
    name_bn: String(c.name_bn || c.name_en || ''),
    region: String(c.region || ''),
    visa_types: computedVisaTypes,
    processing_time: String(c.processing_time || visaPrograms?.[0]?.processing_time || ''),
    tuition_or_fee_range: String(c.tuition_or_fee_range || visaPrograms?.[0]?.fee_or_tuition || ''),
    intake_months: String(c.intake_months || visaPrograms?.[0]?.intake_or_validity || ''),
    short_summary_en: String(c.short_summary_en || ''),
    short_summary_bn: String(c.short_summary_bn || c.short_summary_en || ''),
    requirements: parseJsonSafe<string[]>(c.requirements_json ?? c.requirements, []),
    faqs: parseJsonSafe(c.faqs_json ?? c.faqs, []),
    visa_programs: visaPrograms,
    cover_image_url: normalizeDriveImageUrl(String(c.cover_image_url || ''), 'image'),
    featured: String(c.featured).toLowerCase() === 'true',
    status: c.status === 'Draft' ? 'Draft' : 'Active',
    updated_at: String(c.updated_at || new Date().toISOString()),
  };
}

function normalizeBlog(raw: Record<string, unknown>): BlogPost {
  return {
    ...(raw as unknown as BlogPost),
    slug: String(raw.slug || ''),
    cover_image_url: normalizeDriveImageUrl(String(raw.cover_image_url || ''), 'image'),
    status: String(raw.status || '') === 'Draft' ? 'Draft' : 'Published',
  };
}

function normalizeSuccessStory(raw: Record<string, unknown>): SuccessStory {
  return {
    ...(raw as unknown as SuccessStory),
    id: String(raw.id || ''),
    photo_url: normalizeDriveImageUrl(String(raw.photo_url || ''), 'image'),
    status: String(raw.status || '') === 'Draft' ? 'Draft' : 'Published',
  };
}

export function normalizeNotice(raw: Record<string, unknown>): NoticeItem {
  const pinnedRaw = raw.is_pinned;
  const isPinned =
    typeof pinnedRaw === 'boolean'
      ? pinnedRaw
      : String(pinnedRaw || '').trim().toLowerCase() === 'true';
  return {
    notice_id: String(raw.notice_id || ''),
    title_en: String(raw.title_en || ''),
    title_bn: String(raw.title_bn || ''),
    summary_en: String(raw.summary_en || ''),
    summary_bn: String(raw.summary_bn || ''),
    category: (String(raw.category || 'Embassy Update') as NoticeItem['category']),
    attachment_drive_url: String(raw.attachment_drive_url || ''),
    is_pinned: isPinned,
    publish_date: String(raw.publish_date || ''),
    status: String(raw.status || '') === 'Archived' ? 'Archived' : 'Published',
  };
}

function normalizeLead(raw: Record<string, unknown>): Lead {
  return {
    ...(raw as unknown as Lead),
    lead_id: String(raw.lead_id || ''),
    phone: String(raw.phone || ''),
    passport_no: String(raw.passport_no || ''),
    notes: String(raw.notes || ''),
    notes_log: parseJsonSafe<ClientNoteEntry[]>(raw.notes_log_json ?? raw.notes_log, []),
    partner_id: raw.partner_id ? String(raw.partner_id) : '',
    partner_name: raw.partner_name ? String(raw.partner_name) : '',
    contract_fee_bdt: Number(raw.contract_fee_bdt || 0),
  };
}

function normalizeStudent(raw: Record<string, unknown>): StudentFile {
  return {
    ...(raw as unknown as StudentFile),
    student_id: String(raw.student_id || ''),
    phone: String(raw.phone || ''),
    passport_no: String(raw.passport_no || ''),
    documents: parseJsonSafe<StudentDocument[]>(raw.documents_json ?? raw.documents, []),
    checklist: parseJsonSafe<ChecklistItem[]>(raw.checklist_json ?? raw.checklist, []),
    notes_log: parseJsonSafe<ClientNoteEntry[]>(raw.notes_log_json ?? raw.notes_log, []),
    partner_id: raw.partner_id ? String(raw.partner_id) : '',
    partner_name: raw.partner_name ? String(raw.partner_name) : '',
    service_partner_id: raw.service_partner_id ? String(raw.service_partner_id) : '',
    university_partner_id: raw.university_partner_id ? String(raw.university_partner_id) : '',
    contract_fee_bdt: Number(raw.contract_fee_bdt || 0),
  };
}

function normalizeEmployee(raw: Record<string, unknown>): Employee {
  const role = normalizeRole(String(raw.role || ''));
  const parsedPerms = parseJsonSafe<PermissionKey[]>(raw.permissions_json ?? raw.permissions, []);
  return {
    ...(raw as unknown as Employee),
    employee_id: String(raw.employee_id || ''),
    email: String(raw.email || '').trim().toLowerCase(),
    phone: String(raw.phone || ''),
    role,
    permissions: resolvePermissionsForEmployee({ role, permissions: parsedPerms }),
    assigned_tasks: parseJsonSafe(raw.assigned_tasks_json ?? raw.assigned_tasks, []),
    status: raw.status === 'Inactive' ? 'Inactive' : 'Active',
  };
}

function normalizeAiTask(raw: Record<string, unknown>): AiTaskRecord {
  const validStatuses: AiTaskStatus[] = [
    'pending',
    'running',
    'completed',
    'needs_approval',
    'failed',
  ];
  const validApprovals: AiApprovalStatus[] = ['auto', 'pending', 'approved', 'rejected'];
  const statusRaw = String(raw.status || 'completed').trim().toLowerCase() as AiTaskStatus;
  const approvalRaw = String(raw.approval_status || 'auto').trim().toLowerCase() as AiApprovalStatus;
  const outputVal =
    typeof raw.output_json === 'string'
      ? raw.output_json
      : raw.output_json !== undefined && raw.output_json !== null
      ? JSON.stringify(raw.output_json)
      : '{}';
  return {
    id: String(raw.id || raw.taskId || raw.task_id || '').trim(),
    created_at: String(raw.created_at || new Date().toISOString()),
    assigned_agent: String(raw.assigned_agent || ''),
    department: String(raw.department || ''),
    triggered_by: String(raw.triggered_by || ''),
    input_summary: String(raw.input_summary || ''),
    output_json: outputVal,
    status: validStatuses.includes(statusRaw) ? statusRaw : 'completed',
    approval_status: validApprovals.includes(approvalRaw) ? approvalRaw : 'auto',
    tokens_or_cost_note: String(raw.tokens_or_cost_note || ''),
  };
}

function normalizeCallingQueueItem(raw: Record<string, unknown>): CallingQueueItem {
  const validStatuses: CallingQueueStatus[] = [
    'pending',
    'called',
    'interested',
    'not_interested',
    'follow_up',
    'handed_to_closer',
  ];
  const statusRaw = String(raw.call_status || 'pending').trim().toLowerCase() as CallingQueueStatus;
  return {
    id: String(raw.id || ''),
    date: String(raw.date || new Date().toISOString().slice(0, 10)),
    lead_id: String(raw.lead_id || ''),
    client_name: String(raw.client_name || ''),
    phone: String(raw.phone || ''),
    visa_type: String(raw.visa_type || ''),
    country: String(raw.country || ''),
    assigned_human_agent: String(raw.assigned_human_agent || 'Human Calling Agent 1'),
    ai_call_script: String(raw.ai_call_script || ''),
    call_status: validStatuses.includes(statusRaw) ? statusRaw : 'pending',
    call_notes: String(raw.call_notes || ''),
    updated_at: String(raw.updated_at || new Date().toISOString()),
  };
}

function normalizeAiKnowledgeEntry(raw: Record<string, unknown>): AiKnowledgeEntry {
  const validCategories: AiKnowledgeCategory[] = [
    'visa_rule',
    'country_expert',
    'compliance_policy',
    'brand_guideline',
  ];
  const catRaw = String(raw.category || 'visa_rule').trim().toLowerCase() as AiKnowledgeCategory;
  const activeRaw = raw.is_active;
  const isActive =
    typeof activeRaw === 'boolean'
      ? activeRaw
      : String(activeRaw ?? 'true').trim().toLowerCase() !== 'false';
  return {
    id: String(raw.id || ''),
    category: validCategories.includes(catRaw) ? catRaw : 'visa_rule',
    country_or_region: String(raw.country_or_region || 'Global'),
    visa_type: String(raw.visa_type || 'All'),
    title: String(raw.title || ''),
    content: String(raw.content || ''),
    last_verified_at: String(raw.last_verified_at || new Date().toISOString().slice(0, 10)),
    is_active: isActive,
  };
}

export async function recordAuditLog(entry: {
  actor_email: string;
  actor_name: string;
  action: string;
  target: string;
  summary: string;
}): Promise<AuditLogEntry> {
  const db = loadLocalDb();
  const audit: AuditLogEntry = {
    audit_id: `AUD-${Date.now().toString().slice(-6)}`,
    actor_email: entry.actor_email,
    actor_name: entry.actor_name,
    action: entry.action,
    target: entry.target,
    summary: entry.summary,
    created_at: new Date().toISOString(),
  };
  db.auditLogs = [audit, ...db.auditLogs].slice(0, 200);
  persistLocalDb(db);
  if (isSupabaseConfigured()) {
    try {
      await sbUpsertRow('audit_logs', toSupabaseAuditLogRow(audit));
    } catch {
      // Non-blocking audit write
    }
    dispatchSheetBackupNonBlocking({
      action: 'log_audit',
      tabName: 'AuditLogs',
      recordId: audit.audit_id,
      payload: audit,
    });
  } else if (isAppsScriptConnected()) {
    try {
      await callAppsScriptPost('log_audit', audit);
    } catch {
      // Non-blocking if user hasn't run upgradeDatabaseSchema yet
    }
  }
  return audit;
}

export async function dispatchAutomationEvent(
  event: AutomationLog['event'],
  recipient: string,
  summary: string,
  payload: Record<string, unknown>
): Promise<AutomationLog> {
  const db = loadLocalDb();
  const webhookUrl = process.env.AUTOMATION_WEBHOOK_URL?.trim();
  let channel = 'Internal Log + Apps Script Email';

  if (webhookUrl && isSafeWebhookUrl(webhookUrl)) {
    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(process.env.AUTOMATION_WEBHOOK_SECRET
            ? { 'x-webhook-secret': process.env.AUTOMATION_WEBHOOK_SECRET }
            : {}),
        },
        body: JSON.stringify({
          event,
          timestamp: new Date().toISOString(),
          recipient,
          summary,
          data: payload,
        }),
        cache: 'no-store',
      });
      channel = 'Webhook Dispatched + Email Ready';
    } catch {
      channel = 'Webhook Failed (Fallback Logged)';
    }
  }

  const log: AutomationLog = {
    id: `AUTO-${Date.now().toString().slice(-5)}`,
    event,
    channel,
    recipient,
    summary,
    created_at: new Date().toISOString(),
  };
  db.automationLogs = [log, ...db.automationLogs].slice(0, 100);
  persistLocalDb(db);
  return log;
}

export interface PublicBundleData {
  settings: SiteSettings;
  countries: CountryProgram[];
  notices: NoticeItem[];
  blogs: BlogPost[];
  successStories: SuccessStory[];
  connected: boolean;
}

const PUBLIC_CACHE_FRESH_MS = 60_000; // 60s fresh window
const PUBLIC_CACHE_STALE_MS = 300_000; // 5m SWR window

let publicBundleCache: {
  data: PublicBundleData;
  freshUntil: number;
  staleUntil: number;
} | null = null;
let publicBundleInFlight: Promise<PublicBundleData> | null = null;

/**
 * Immediately clears the server SWR public bundle cache so Admin edits
 * (Settings, Countries, Notices, Blogs, Success Stories) appear live right away.
 */
export function invalidatePublicBundleCache(): void {
  publicBundleCache = null;
  publicBundleInFlight = null;
}

async function fetchPublicBundleFresh(): Promise<PublicBundleData> {
  if (publicBundleInFlight) {
    return publicBundleInFlight;
  }

  publicBundleInFlight = (async () => {
    const db = loadLocalDb();

    // 1. Primary ultra-fast read: Supabase PostgreSQL
    if (isSupabaseConfigured()) {
      const sbRaw = await sbFetchPublicBundleRaw();
      if (sbRaw) {
        const settings = Array.isArray(sbRaw.settings)
          ? parseSettingsRows(sbRaw.settings)
          : db.settings;
        const countries = mergeRemoteCollection(sbRaw.countries, [], normalizeCountry);
        const notices = mergeRemoteCollection(sbRaw.notices, [], normalizeNotice);
        const blogs = mergeRemoteCollection(sbRaw.blogs, [], normalizeBlog);
        const successStories = mergeRemoteCollection(
          sbRaw.successStories,
          [],
          normalizeSuccessStory
        );

        const result: PublicBundleData = {
          settings,
          countries: countries.filter((c) => c.status === 'Active'),
          notices: notices.filter((n) => n.status === 'Published'),
          blogs: blogs.filter((b) => b.status === 'Published'),
          successStories: successStories.filter((s) => s.status !== 'Draft'),
          connected: true,
        };
        const now = Date.now();
        publicBundleCache = {
          data: result,
          freshUntil: now + PUBLIC_CACHE_FRESH_MS,
          staleUntil: now + PUBLIC_CACHE_STALE_MS,
        };
        return result;
      }
    }

    // 2. Fallback read: Google Apps Script (when Supabase is not yet configured)
    if (isAppsScriptConnected()) {
      const remote = await callAppsScriptGet<{
        settings?: Array<Record<string, unknown>>;
        countries?: Array<Record<string, unknown>>;
        notices?: Array<Record<string, unknown>>;
        blogs?: Array<Record<string, unknown>>;
        successStories?: Array<Record<string, unknown>>;
      }>('public_bundle', undefined, { noStore: true });

      if (remote) {
        const settings = Array.isArray(remote.settings)
          ? parseSettingsRows(remote.settings)
          : db.settings;

        const countries = mergeRemoteCollection(remote.countries, db.countries, normalizeCountry);
        const notices = mergeRemoteCollection(remote.notices, db.notices, normalizeNotice);
        const blogs = mergeRemoteCollection(remote.blogs, db.blogs, normalizeBlog);
        const successStories = mergeRemoteCollection(
          remote.successStories,
          db.successStories,
          normalizeSuccessStory
        );

        const result: PublicBundleData = {
          settings,
          countries: countries.filter((c) => c.status === 'Active'),
          notices: notices.filter((n) => n.status === 'Published'),
          blogs: blogs.filter((b) => b.status === 'Published'),
          successStories: successStories.filter((s) => s.status !== 'Draft'),
          connected: true,
        };
        const now = Date.now();
        publicBundleCache = {
          data: result,
          freshUntil: now + PUBLIC_CACHE_FRESH_MS,
          staleUntil: now + PUBLIC_CACHE_STALE_MS,
        };
        return result;
      }
    }

    return {
      settings: db.settings,
      countries: db.countries.filter((c) => c.status === 'Active'),
      notices: db.notices.filter((n) => n.status === 'Published'),
      blogs: db.blogs.filter((b) => b.status === 'Published'),
      successStories: db.successStories.filter((s) => s.status !== 'Draft'),
      connected: false,
    };
  })().finally(() => {
    publicBundleInFlight = null;
  });

  return publicBundleInFlight;
}

/**
 * Superfast public bundle loader:
 * - React.cache() deduplicates calls across root layout, public layout, generateMetadata, and page
 * - 60s fresh in-memory cache + 5m stale-while-revalidate background refresh
 * - Instantly invalidated on every Admin CMS/Settings write
 */
export const getPublicBundle = cache(async (): Promise<PublicBundleData> => {
  if (!isPersistentBackendConnected()) {
    return fetchPublicBundleFresh();
  }
  const now = Date.now();
  if (publicBundleCache && now < publicBundleCache.freshUntil) {
    return publicBundleCache.data;
  }
  if (publicBundleCache && now < publicBundleCache.staleUntil) {
    // Serve instant cached response while refreshing silently in background
    void fetchPublicBundleFresh().catch(() => {});
    return publicBundleCache.data;
  }
  return fetchPublicBundleFresh();
});

export async function getAdminBundle() {
  const db = loadLocalDb();
  let syncDiagnostics: SyncDiagnostics = {
    status: 'local',
    message: 'Clean local store active (connect Supabase or APPS_SCRIPT_URL for live persistence).',
    checkedAt: new Date().toISOString(),
  };

  // 1. Primary ultra-fast read: Supabase PostgreSQL
  if (isSupabaseConfigured()) {
    const startedAt = Date.now();
    const sbRaw = await sbFetchAdminBundleRaw();
    if (sbRaw) {
      const sheetBackupActive = isAppsScriptConnected();
      return {
        connected: true,
        syncDiagnostics: {
          status: 'connected' as const,
          message: sheetBackupActive
            ? 'Supabase PostgreSQL Primary active + Google Sheet & Drive automatic background backup connected.'
            : 'Supabase PostgreSQL Primary active (configure APPS_SCRIPT_URL + APPS_SCRIPT_SECRET for Google Sheet backup).',
          checkedAt: new Date().toISOString(),
          latencyMs: Date.now() - startedAt,
        },
        settings: Array.isArray(sbRaw.settings)
          ? parseSettingsRows(sbRaw.settings)
          : db.settings,
        countries: mergeRemoteCollection(sbRaw.countries, [], normalizeCountry),
        leads: mergeRemoteCollection(sbRaw.leads, [], normalizeLead),
        students: mergeRemoteCollection(sbRaw.students, [], normalizeStudent),
        partners: mergeRemoteCollection<Partner>(sbRaw.partners, []),
        partnerLedger: mergeRemoteCollection<PartnerLedgerEntry>(sbRaw.partnerLedger, []),
        payments: mergeRemoteCollection<PaymentRecord>(sbRaw.payments, []),
        notices: mergeRemoteCollection(sbRaw.notices, [], normalizeNotice),
        blogs: mergeRemoteCollection(sbRaw.blogs, [], normalizeBlog),
        successStories: mergeRemoteCollection(sbRaw.successStories, [], normalizeSuccessStory),
        employees: mergeRemoteCollection(sbRaw.employees, [], normalizeEmployee),
        attendance: mergeRemoteCollection<AttendanceLog>(sbRaw.attendance, []),
        marketing: mergeRemoteCollection<MarketingPost>(sbRaw.marketing, []),
        pushSubscribers: mergeRemoteCollection<PushSubscriptionRecord>(sbRaw.pushSubscribers, []),
        auditLogs: mergeRemoteCollection<AuditLogEntry>(sbRaw.auditLogs, []),
        automationLogs: db.automationLogs,
        aiTasks: mergeRemoteCollection(sbRaw.aiTasks, [], normalizeAiTask),
        callingQueue: mergeRemoteCollection(sbRaw.callingQueue, [], normalizeCallingQueueItem),
        aiKnowledgeBase: mergeRemoteCollection(
          sbRaw.aiKnowledgeBase,
          [],
          normalizeAiKnowledgeEntry
        ),
      };
    }
  }

  // 2. Fallback read: Google Apps Script
  if (isAppsScriptConnected()) {
    const { data: remote, diagnostics } = await callAppsScriptGetWithDiag<
      Record<string, unknown[]>
    >('admin_bundle', undefined, { noStore: true });
    syncDiagnostics = diagnostics;

    if (remote) {
      return {
        connected: true,
        syncDiagnostics,
        settings: Array.isArray(remote.settings)
          ? parseSettingsRows(remote.settings as Array<Record<string, unknown>>)
          : db.settings,
        countries: mergeRemoteCollection(remote.countries, db.countries, normalizeCountry),
        leads: mergeRemoteCollection(remote.leads, db.leads, normalizeLead),
        students: mergeRemoteCollection(remote.students, db.students, normalizeStudent),
        partners: mergeRemoteCollection<Partner>(remote.partners, db.partners),
        partnerLedger: mergeRemoteCollection<PartnerLedgerEntry>(
          remote.partnerLedger,
          db.partnerLedger
        ),
        payments: mergeRemoteCollection<PaymentRecord>(remote.payments, db.payments),
        notices: mergeRemoteCollection(remote.notices, db.notices, normalizeNotice),
        blogs: mergeRemoteCollection(remote.blogs, db.blogs, normalizeBlog),
        successStories: mergeRemoteCollection(
          remote.successStories,
          db.successStories,
          normalizeSuccessStory
        ),
        employees: mergeRemoteCollection(remote.employees, db.employees, normalizeEmployee),
        attendance: mergeRemoteCollection<AttendanceLog>(remote.attendance, db.attendance),
        marketing: mergeRemoteCollection<MarketingPost>(remote.marketing, db.marketing),
        pushSubscribers: mergeRemoteCollection<PushSubscriptionRecord>(
          remote.pushSubscribers,
          db.pushSubscribers
        ),
        auditLogs: mergeRemoteCollection<AuditLogEntry>(remote.auditLogs, db.auditLogs),
        automationLogs: db.automationLogs,
        aiTasks: mergeRemoteCollection(remote.aiTasks, db.aiTasks, normalizeAiTask),
        callingQueue: mergeRemoteCollection(
          remote.callingQueue,
          db.callingQueue,
          normalizeCallingQueueItem
        ),
        aiKnowledgeBase: mergeRemoteCollection(
          remote.aiKnowledgeBase,
          db.aiKnowledgeBase,
          normalizeAiKnowledgeEntry
        ),
      };
    }
  }

  return {
    connected: false,
    syncDiagnostics,
    ...db,
    employees: db.employees.map((e) => normalizeEmployee(e as unknown as Record<string, unknown>)),
  };
}

export async function trackApplicationByQuery(rawQuery: string): Promise<PublicTrackingResult | null> {
  const cleaned = rawQuery.trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();
  const digits = normalizeDigits(cleaned);

  const db = loadLocalDb();

  // 1. Primary ultra-fast tracking lookup: Supabase PostgreSQL
  if (isSupabaseConfigured()) {
    const candidate = await sbFetchTrackingCandidate(cleaned);
    if (!candidate) return null;
    if (candidate.source === 'student') {
      const s = normalizeStudent(candidate.row);
      return {
        reference_id: s.student_id,
        applicant_masked: maskApplicantName(s.full_name || 'Applicant'),
        target_country: s.target_country,
        visa_type: s.visa_type,
        institution_or_track: s.university_or_employer || s.visa_type || 'Counselling File',
        current_stage: s.current_stage,
        status_note_public:
          s.status_note_public ||
          'Your file is actively being processed by your assigned counsellor.',
        updated_at: s.updated_at || new Date().toISOString(),
      };
    }
    const l = normalizeLead(candidate.row);
    return {
      reference_id: l.lead_id,
      applicant_masked: maskApplicantName(l.full_name || 'Applicant'),
      target_country: l.target_country,
      visa_type: l.visa_category,
      institution_or_track: l.visa_category || 'Counselling File',
      current_stage: l.stage,
      status_note_public: `Your assessment dossier is currently in the "${l.stage}" stage with our ${l.target_country} desk.`,
      updated_at: l.updated_at || new Date().toISOString(),
    };
  }

  // 2. Fallback tracking lookup: Google Apps Script
  if (isAppsScriptConnected()) {
    const remote = await callAppsScriptGet<Record<string, string>>(
      'track',
      { query: cleaned },
      { noStore: true }
    );
    if (remote) {
      return {
        reference_id: remote.student_id || remote.lead_id || 'FILE',
        applicant_masked: maskApplicantName(remote.full_name || 'Applicant'),
        target_country: remote.target_country || '',
        visa_type: remote.visa_type || remote.visa_category || '',
        institution_or_track: remote.university_or_employer || remote.visa_category || 'Counselling File',
        current_stage: (remote.current_stage || remote.stage || 'New Lead') as CrmStage,
        status_note_public:
          remote.status_note_public || 'Your file is actively being processed by your assigned counsellor.',
        updated_at: remote.updated_at || new Date().toISOString(),
      };
    }
  }

  const matchedStudent = db.students.find((s) => {
    const passportMatch = s.passport_no && s.passport_no.trim().toLowerCase() === lower;
    const phoneMatch = digits.length >= 6 && normalizeDigits(s.phone).endsWith(digits);
    const idMatch = s.student_id.toLowerCase() === lower;
    return passportMatch || phoneMatch || idMatch;
  });

  if (matchedStudent) {
    return {
      reference_id: matchedStudent.student_id,
      applicant_masked: maskApplicantName(matchedStudent.full_name),
      target_country: matchedStudent.target_country,
      visa_type: matchedStudent.visa_type,
      institution_or_track: matchedStudent.university_or_employer,
      current_stage: matchedStudent.current_stage,
      status_note_public: matchedStudent.status_note_public,
      updated_at: matchedStudent.updated_at,
    };
  }

  const matchedLead = db.leads.find((l) => {
    const passportMatch = l.passport_no && l.passport_no.trim().toLowerCase() === lower;
    const phoneMatch = digits.length >= 6 && normalizeDigits(l.phone).endsWith(digits);
    const idMatch = l.lead_id.toLowerCase() === lower;
    return passportMatch || phoneMatch || idMatch;
  });

  if (matchedLead) {
    return {
      reference_id: matchedLead.lead_id,
      applicant_masked: maskApplicantName(matchedLead.full_name),
      target_country: matchedLead.target_country,
      visa_type: matchedLead.visa_category,
      institution_or_track: matchedLead.visa_category,
      current_stage: matchedLead.stage,
      status_note_public: `Your assessment dossier is currently in the "${matchedLead.stage}" stage with our ${matchedLead.target_country} desk.`,
      updated_at: matchedLead.updated_at,
    };
  }

  return null;
}

export async function createLeadRecord(input: {
  full_name: string;
  phone: string;
  email: string;
  passport_no?: string;
  target_country: string;
  visa_category: string;
  education_or_profile: string;
  source?: string;
  partner_id?: string;
  partner_name?: string;
  assigned_to?: string;
  notes?: string;
}): Promise<Lead> {
  const db = loadLocalDb();
  const now = new Date().toISOString();
  const newLead: Lead = {
    lead_id: `LD-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
    created_at: now,
    full_name: input.full_name.trim(),
    phone: input.phone.trim(),
    email: input.email.trim(),
    passport_no: (input.passport_no || '').trim().toUpperCase(),
    target_country: input.target_country.trim(),
    visa_category: input.visa_category.trim(),
    education_or_profile: input.education_or_profile.trim(),
    source: input.source || 'Website Assessment',
    stage: 'New Lead',
    assigned_to: input.assigned_to || db.employees[0]?.email || 'Unassigned',
    next_followup_date: now.slice(0, 10),
    notes: (input.notes || '').trim(),
    notes_log: input.notes
      ? [
          {
            note_id: `NOTE-${Date.now().toString().slice(-4)}`,
            author: 'System / Intake',
            text: input.notes.trim(),
            created_at: now,
          },
        ]
      : [],
    partner_id: input.partner_id || '',
    partner_name: input.partner_name || '',
    contract_fee_bdt: 0,
    updated_at: now,
  };

  await persistEntityUpsert({
    table: 'leads',
    supabaseRow: toSupabaseLeadRow(newLead),
    sheetAction: 'create_lead',
    sheetTabName: 'Leads',
    recordId: newLead.lead_id,
    sheetPayload: {
      ...newLead,
      notes_log_json: JSON.stringify(newLead.notes_log || []),
    },
  });

  db.leads.unshift(newLead);
  persistLocalDb(db);
  await dispatchAutomationEvent(
    'lead.created',
    db.settings.email,
    `New lead ${newLead.lead_id} (${newLead.full_name}) for ${newLead.target_country} — ${newLead.visa_category}.`,
    newLead as unknown as Record<string, unknown>
  );
  return newLead;
}

export async function updateLeadRecord(updated: Partial<Lead> & { lead_id: string }): Promise<Lead | null> {
  const db = loadLocalDb();
  let existing = db.leads.find((l) => l.lead_id === updated.lead_id);
  if (!existing && isSupabaseConfigured()) {
    const sbRow = await sbFetchSingleRow('leads', updated.lead_id);
    if (sbRow) existing = normalizeLead(sbRow);
  } else if (!existing && isAppsScriptConnected()) {
    const remoteLeads = await callAppsScriptGet<Array<Record<string, unknown>>>('Leads', undefined, {
      noStore: true,
    });
    if (Array.isArray(remoteLeads)) {
      existing = remoteLeads.map(normalizeLead).find((l) => l.lead_id === updated.lead_id);
    }
  }
  if (!existing) return null;

  const prevStage = existing.stage;
  const nextLead: Lead = {
    ...existing,
    ...updated,
    updated_at: new Date().toISOString(),
  };

  await persistEntityUpsert({
    table: 'leads',
    supabaseRow: toSupabaseLeadRow(nextLead),
    sheetAction: 'upsert_lead',
    sheetTabName: 'Leads',
    recordId: nextLead.lead_id,
    sheetPayload: {
      ...nextLead,
      notes_log_json: JSON.stringify(nextLead.notes_log || []),
    },
  });

  const idx = db.leads.findIndex((l) => l.lead_id === nextLead.lead_id);
  if (idx >= 0) db.leads[idx] = nextLead;
  else db.leads.unshift(nextLead);

  const linkedStudent = db.students.find((s) => s.lead_id === nextLead.lead_id);
  if (linkedStudent && updated.stage) {
    linkedStudent.current_stage = updated.stage;
    linkedStudent.updated_at = nextLead.updated_at;
  }
  persistLocalDb(db);

  if (nextLead.stage === 'Visa Approved' && prevStage !== 'Visa Approved') {
    await dispatchAutomationEvent(
      'visa.approved',
      nextLead.email || nextLead.phone,
      `Congratulations notification triggered for ${nextLead.full_name} (${nextLead.target_country}) — Visa Approved.`,
      nextLead as unknown as Record<string, unknown>
    );
  }
  return nextLead;
}

export async function deleteLeadRecord(leadId: string): Promise<boolean> {
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'leads',
    sheetTabName: 'Leads',
    idKey: 'lead_id',
    idValue: leadId,
  });
  db.leads = db.leads.filter((l) => l.lead_id !== leadId);
  persistLocalDb(db);
  return true;
}

export async function upsertStudentRecord(
  input: Partial<StudentFile> & { full_name: string; phone: string; target_country: string }
): Promise<StudentFile> {
  const db = loadLocalDb();
  const now = new Date().toISOString();
  let existing = input.student_id ? db.students.find((s) => s.student_id === input.student_id) : undefined;
  if (!existing && input.student_id && isSupabaseConfigured()) {
    const sbRow = await sbFetchSingleRow('students', input.student_id);
    if (sbRow) existing = normalizeStudent(sbRow);
  } else if (!existing && input.student_id && isAppsScriptConnected()) {
    const remoteStudents = await callAppsScriptGet<Array<Record<string, unknown>>>(
      'Students',
      undefined,
      { noStore: true }
    );
    if (Array.isArray(remoteStudents)) {
      existing = remoteStudents.map(normalizeStudent).find((s) => s.student_id === input.student_id);
    }
  }
  const prevStage = existing ? existing.current_stage : null;

  const defaultChecklist: ChecklistItem[] = [
    { item_id: 'chk-1', label: 'Passport Copy (12+ Months Validity)', status: 'Pending' },
    { item_id: 'chk-2', label: 'Academic Transcripts & Certificates', status: 'Pending' },
    { item_id: 'chk-3', label: 'IELTS / TOPIK / Language Score', status: 'Pending' },
    { item_id: 'chk-4', label: 'Financial Solvency / Blocked Account', status: 'Pending' },
    { item_id: 'chk-5', label: 'Offer Letter / CoA / CAS', status: 'Pending' },
    { item_id: 'chk-6', label: 'Embassy Filing & Biometrics', status: 'Pending' },
  ];

  const record: StudentFile = existing
    ? {
        ...existing,
        ...input,
        updated_at: now,
      }
    : {
        student_id: `STD-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
        lead_id: input.lead_id || '',
        full_name: input.full_name.trim(),
        phone: input.phone.trim(),
        email: (input.email || '').trim(),
        passport_no: (input.passport_no || '').trim().toUpperCase(),
        target_country: input.target_country.trim(),
        university_or_employer: input.university_or_employer || 'Pending Allocation',
        visa_type: input.visa_type || 'Student / Work Visa',
        current_stage: input.current_stage || 'Documents Collected',
        status_note_public:
          input.status_note_public ||
          'Your student dossier has been registered and is undergoing document audit.',
        drive_folder_id: input.drive_folder_id || `folder-${Date.now()}`,
        drive_folder_url: input.drive_folder_url || 'https://drive.google.com',
        documents: input.documents || [],
        checklist: input.checklist || defaultChecklist,
        notes_log: input.notes_log || [],
        partner_id: input.partner_id || '',
        partner_name: input.partner_name || '',
        service_partner_id: input.service_partner_id || '',
        university_partner_id: input.university_partner_id || '',
        contract_fee_bdt: Number(input.contract_fee_bdt || 0),
        counselor_email: input.counselor_email || db.employees[0]?.email || '',
        created_at: now,
        updated_at: now,
      };

  await persistEntityUpsert({
    table: 'students',
    supabaseRow: toSupabaseStudentRow(record),
    sheetAction: 'upsert_student',
    sheetTabName: 'Students',
    recordId: record.student_id,
    sheetPayload: {
      ...record,
      documents_json: JSON.stringify(record.documents),
      checklist_json: JSON.stringify(record.checklist || []),
      notes_log_json: JSON.stringify(record.notes_log || []),
    },
  });

  const idx = db.students.findIndex((s) => s.student_id === record.student_id);
  if (idx >= 0) db.students[idx] = record;
  else db.students.unshift(record);
  persistLocalDb(db);

  if (record.current_stage === 'Visa Approved' && prevStage !== 'Visa Approved') {
    await dispatchAutomationEvent(
      'visa.approved',
      record.email || record.phone,
      `Congratulations message triggered for ${record.full_name} (${record.student_id}) — Visa Approved.`,
      record as unknown as Record<string, unknown>
    );
  }

  return record;
}

export async function deleteStudentRecord(studentId: string): Promise<boolean> {
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'students',
    sheetTabName: 'Students',
    idKey: 'student_id',
    idValue: studentId,
  });
  db.students = db.students.filter((s) => s.student_id !== studentId);
  persistLocalDb(db);
  return true;
}

export async function attachStudentDocument(
  studentId: string,
  doc: Omit<StudentDocument, 'doc_id' | 'uploaded_at'>,
  base64Content?: string,
  mimeType?: string
): Promise<StudentFile | null> {
  const bundle = await getAdminBundle();
  const student = bundle.students.find((s) => s.student_id === studentId);
  if (!student) return null;

  let finalUrl = doc.url || 'https://drive.google.com';
  if (base64Content && isAppsScriptConnected()) {
    const uploaded = await callAppsScriptPost<{ url: string }>('upload_file', {
      bucket: 'students',
      subfolder: studentId,
      fileName: doc.file_name,
      mimeType: mimeType || 'application/pdf',
      base64Content,
    });
    if (uploaded?.url) finalUrl = uploaded.url;
  }

  const entry: StudentDocument = {
    doc_id: `DOC-${Date.now().toString().slice(-5)}`,
    title: doc.title,
    file_name: doc.file_name,
    url: finalUrl,
    uploaded_at: new Date().toISOString().slice(0, 10),
    uploaded_by: doc.uploaded_by,
  };

  return upsertStudentRecord({
    ...student,
    documents: [entry, ...student.documents],
  });
}

export async function updateOrDeleteStudentDocument(
  studentId: string,
  docId: string,
  mode: 'update' | 'delete',
  updates?: { title?: string; url?: string }
): Promise<StudentFile | null> {
  const bundle = await getAdminBundle();
  const student = bundle.students.find((s) => s.student_id === studentId);
  if (!student) return null;

  const nextDocs =
    mode === 'delete'
      ? student.documents.filter((d) => d.doc_id !== docId)
      : student.documents.map((d) =>
          d.doc_id === docId
            ? {
                ...d,
                title: updates?.title?.trim() || d.title,
                url: updates?.url?.trim() || d.url,
              }
            : d
        );

  return upsertStudentRecord({
    ...student,
    documents: nextDocs,
  });
}

export async function upsertPartnerRecord(
  input: Partial<Partner> & { organization_name: string; partner_type: Partner['partner_type'] }
): Promise<Partner> {
  const db = loadLocalDb();
  const now = new Date().toISOString();
  const existing = input.partner_id
    ? db.partners.find((p) => p.partner_id === input.partner_id)
    : undefined;

  const prefix =
    input.partner_type === 'B2B Agent'
      ? 'PRT-B2B'
      : input.partner_type === 'Service Partner'
      ? 'PRT-SVC'
      : 'PRT-UNI';

  const record: Partner = {
    partner_id:
      input.partner_id?.trim() ||
      existing?.partner_id ||
      `${prefix}-${Math.floor(100 + Math.random() * 900)}`,
    partner_type: input.partner_type,
    organization_name: input.organization_name.trim(),
    contact_person: (input.contact_person ?? existing?.contact_person ?? '').trim(),
    phone: (input.phone ?? existing?.phone ?? '').trim(),
    email: (input.email ?? existing?.email ?? '').trim(),
    country_focus: (input.country_focus ?? existing?.country_focus ?? 'All Destinations').trim(),
    service_scope: (input.service_scope ?? existing?.service_scope ?? '').trim(),
    business_model:
      input.business_model ??
      existing?.business_model ??
      (input.partner_type === 'B2B Agent'
        ? 'Commission Payable'
        : input.partner_type === 'Service Partner'
        ? 'Service Fee'
        : 'University Commission'),
    rate_or_commission: (input.rate_or_commission ?? existing?.rate_or_commission ?? '').trim(),
    payout_account: (input.payout_account ?? existing?.payout_account ?? '').trim(),
    portal_or_doc_url: (input.portal_or_doc_url ?? existing?.portal_or_doc_url ?? '').trim(),
    status: input.status ?? existing?.status ?? 'Active',
    notes: (input.notes ?? existing?.notes ?? '').trim(),
    created_at: existing?.created_at || now,
    updated_at: now,
  };

  await persistEntityUpsert({
    table: 'partners',
    supabaseRow: toSupabasePartnerRow(record),
    sheetAction: 'upsert_partner',
    sheetTabName: 'Partners',
    recordId: record.partner_id,
    sheetPayload: record,
  });

  const idx = db.partners.findIndex((p) => p.partner_id === record.partner_id);
  if (idx >= 0) db.partners[idx] = record;
  else db.partners.unshift(record);
  persistLocalDb(db);
  return record;
}

export async function deletePartnerRecord(partnerId: string): Promise<boolean> {
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'partners',
    sheetTabName: 'Partners',
    idKey: 'partner_id',
    idValue: partnerId,
  });
  db.partners = db.partners.filter((p) => p.partner_id !== partnerId);
  persistLocalDb(db);
  return true;
}

export async function upsertPartnerLedgerRecord(input: {
  entry_id?: string;
  entry_date?: string;
  partner_id: string;
  partner_name: string;
  partner_type: Partner['partner_type'];
  linked_client_id?: string;
  linked_client_name?: string;
  direction: PartnerLedgerEntry['direction'];
  amount_bdt: number;
  payment_method: unknown;
  transaction_id?: string;
  status: 'Settled' | 'Pending';
  verified_by: string;
  notes?: string;
}): Promise<PartnerLedgerEntry> {
  if (!Number.isFinite(input.amount_bdt) || input.amount_bdt <= 0) {
    throw new Error('Ledger amount must be greater than zero.');
  }
  const check = validatePartnerSettlementPayment(
    input.status,
    input.payment_method,
    input.transaction_id || ''
  );
  if (!check.valid) {
    throw new Error(check.error || 'Invalid settlement method.');
  }

  const db = loadLocalDb();
  const now = new Date().toISOString();
  const record: PartnerLedgerEntry = {
    entry_id: input.entry_id || `PLG-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
    entry_date: input.entry_date || now.slice(0, 10),
    partner_id: input.partner_id,
    partner_name: input.partner_name.trim(),
    partner_type: input.partner_type,
    linked_client_id: (input.linked_client_id || '').trim(),
    linked_client_name: (input.linked_client_name || '').trim(),
    direction: input.direction,
    amount_bdt: Math.round(input.amount_bdt),
    payment_method: (input.status === 'Pending' && !isAllowedPaymentMethod(input.payment_method)
      ? 'Pending'
      : input.payment_method) as PartnerLedgerEntry['payment_method'],
    transaction_id: (input.transaction_id || '').trim().toUpperCase(),
    status: input.status,
    verified_by: input.verified_by,
    notes: (input.notes || '').trim(),
    created_at: now,
  };

  await persistEntityUpsert({
    table: 'partner_ledger',
    supabaseRow: toSupabasePartnerLedgerRow(record),
    sheetAction: 'upsert_partner_ledger',
    sheetTabName: 'PartnerLedger',
    recordId: record.entry_id,
    sheetPayload: record,
  });

  const idx = db.partnerLedger.findIndex((e) => e.entry_id === record.entry_id);
  if (idx >= 0) db.partnerLedger[idx] = record;
  else db.partnerLedger.unshift(record);
  persistLocalDb(db);
  return record;
}

export async function deletePartnerLedgerRecord(entryId: string): Promise<boolean> {
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'partner_ledger',
    sheetTabName: 'PartnerLedger',
    idKey: 'entry_id',
    idValue: entryId,
  });
  db.partnerLedger = db.partnerLedger.filter((e) => e.entry_id !== entryId);
  persistLocalDb(db);
  return true;
}

export async function createPaymentRecord(input: {
  student_id: string;
  student_name: string;
  phone: string;
  purpose: string;
  amount_bdt: number;
  payment_method: unknown;
  transaction_id: string;
  sender_account_or_bank: string;
  slip_drive_url?: string;
  verified_by: string;
  notes?: string;
}): Promise<PaymentRecord> {
  if (!isAllowedPaymentMethod(input.payment_method)) {
    throw new Error('Cash payments are strictly disabled. Only bKash or Bank Transfer is allowed.');
  }
  if (!input.transaction_id || input.transaction_id.trim().length < 4) {
    throw new Error('A verified bKash TrxID or Bank Reference Number is required.');
  }
  if (!Number.isFinite(input.amount_bdt) || input.amount_bdt <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  const db = loadLocalDb();
  const now = new Date().toISOString();
  const record: PaymentRecord = {
    receipt_no: `REC-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
    payment_date: now.slice(0, 10),
    student_id: input.student_id.trim(),
    student_name: input.student_name.trim(),
    phone: input.phone.trim(),
    purpose: input.purpose.trim(),
    amount_bdt: Math.round(input.amount_bdt),
    payment_method: input.payment_method,
    transaction_id: input.transaction_id.trim().toUpperCase(),
    sender_account_or_bank: input.sender_account_or_bank.trim(),
    slip_drive_url: (input.slip_drive_url || '').trim(),
    verified_by: input.verified_by,
    status: 'Verified',
    notes: (input.notes || '').trim(),
    created_at: now,
  };

  await persistEntityUpsert({
    table: 'payments',
    supabaseRow: toSupabasePaymentRow(record),
    sheetAction: 'create_payment',
    sheetTabName: 'Payments',
    recordId: record.receipt_no,
    sheetPayload: record,
  });
  db.payments.unshift(record);
  persistLocalDb(db);
  return record;
}

export async function deletePaymentRecord(receiptNo: string): Promise<boolean> {
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'payments',
    sheetTabName: 'Payments',
    idKey: 'receipt_no',
    idValue: receiptNo,
  });
  db.payments = db.payments.filter((p) => p.receipt_no !== receiptNo);
  persistLocalDb(db);
  return true;
}

export async function saveSiteSettings(partial: Partial<SiteSettings>): Promise<SiteSettings> {
  const db = loadLocalDb();
  const nextSettings: SiteSettings = { ...db.settings, ...partial };
  if (partial.phone !== undefined && partial.phone_bn === undefined) {
    nextSettings.phone_bn = partial.phone;
  }

  const baseKeys = [
    'company_name',
    'tagline',
    'logo_url',
    'hero_image_url',
    'phone',
    'whatsapp_number',
    'email',
    'address',
    'office_hours',
    'facebook_url',
    'instagram_url',
    'youtube_url',
    'linkedin_url',
    'hero_title',
    'hero_subtitle',
    'stat_1_value',
    'stat_1_label_en',
    'stat_1_label_bn',
    'stat_2_value',
    'stat_2_label_en',
    'stat_2_label_bn',
    'stat_3_value',
    'stat_3_label_en',
    'stat_3_label_bn',
    'stat_4_value',
    'stat_4_label_en',
    'stat_4_label_bn',
    'whatsapp_menu_intro',
    'footer_disclaimer',
  ];

  const partialRecord = partial as Record<string, unknown>;
  const record = nextSettings as unknown as Record<string, string>;
  const rows = baseKeys
    .filter((key) => {
      const bnField = `${key}_bn`;
      return partialRecord[key] !== undefined || partialRecord[bnField] !== undefined;
    })
    .map((key) => {
      const bnField = `${key}_bn`;
      const hasBnField = bnField in record;
      return {
        key,
        value: record[key] ?? '',
        value_bn: hasBnField ? record[bnField] ?? '' : record[key] ?? '',
        category: key.startsWith('stat_') ? 'metrics' : key.includes('url') ? 'social' : 'general',
      };
    });

  assertPersistentBackendForWrite();
  if (rows.length > 0) {
    if (isSupabaseConfigured()) {
      const nowIso = new Date().toISOString();
      await sbBulkUpsertRows(
        'settings',
        rows.map((r) => ({ ...r, updated_at: nowIso }))
      );
      dispatchSheetBackupNonBlocking({
        action: 'save_settings',
        tabName: 'Settings',
        recordId: 'site_settings',
        payload: rows,
      });
    } else {
      await callAppsScriptPost('save_settings', rows);
    }
  }
  db.settings = nextSettings;
  persistLocalDb(db);
  invalidatePublicBundleCache();
  return nextSettings;
}

export async function upsertCountryProgram(country: CountryProgram): Promise<CountryProgram> {
  const db = loadLocalDb();
  const normalizedPrograms =
    Array.isArray(country.visa_programs) && country.visa_programs.length > 0
      ? country.visa_programs.map((vp, idx) => normalizeVisaProgram(vp, idx))
      : undefined;

  const normalized: CountryProgram = {
    ...country,
    slug: country.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
    cover_image_url: normalizeDriveImageUrl(country.cover_image_url, 'image'),
    visa_programs: normalizedPrograms,
    visa_types: normalizedPrograms
      ? summarizeCountryVisaTypes(normalizedPrograms)
      : country.visa_types,
    processing_time:
      country.processing_time || normalizedPrograms?.[0]?.processing_time || '',
    tuition_or_fee_range:
      country.tuition_or_fee_range || normalizedPrograms?.[0]?.fee_or_tuition || '',
    intake_months:
      country.intake_months || normalizedPrograms?.[0]?.intake_or_validity || '',
    requirements:
      Array.isArray(country.requirements) && country.requirements.length > 0
        ? country.requirements
        : normalizedPrograms?.[0]?.requirements || [],
    updated_at: new Date().toISOString(),
  };

  await persistEntityUpsert({
    table: 'countries',
    supabaseRow: toSupabaseCountryRow(normalized),
    sheetAction: 'upsert_country',
    sheetTabName: 'Countries',
    recordId: normalized.slug,
    sheetPayload: {
      ...normalized,
      requirements_json: JSON.stringify(normalized.requirements),
      faqs_json: JSON.stringify(normalized.faqs),
      visa_programs_json: JSON.stringify(normalized.visa_programs || []),
    },
  });
  const idx = db.countries.findIndex((c) => c.slug === normalized.slug);
  if (idx >= 0) db.countries[idx] = normalized;
  else db.countries.push(normalized);
  persistLocalDb(db);
  invalidatePublicBundleCache();
  return normalized;
}

export async function uploadMediaAsset(input: {
  bucket: 'logos' | 'countries' | 'blogs' | 'stories' | 'notices' | 'marketing';
  subfolder?: string;
  fileName: string;
  mimeType: string;
  base64Content: string;
}): Promise<{ fileId: string; fileName: string; url: string; directImageUrl?: string }> {
  assertPersistentBackendForWrite();

  // Dual Media Storage: Public website images upload to Supabase CDN immediately,
  // and mirror in the background to the matching Google Drive folder (with retry queue on failure).
  if (isSupabaseConfigured()) {
    const uploaded = await uploadPublicMediaToSupabase({
      bucket: input.bucket,
      subfolder: input.subfolder,
      fileName: input.fileName,
      mimeType: input.mimeType,
      base64Content: input.base64Content,
    });

    const assetId = uploaded.path;
    const willMirrorToDrive = isAppsScriptConnected();

    await sbUpsertMediaAsset({
      id: assetId,
      bucket: input.bucket,
      subfolder: input.subfolder || '',
      file_name: input.fileName,
      mime_type: input.mimeType,
      supabase_path: uploaded.path,
      supabase_public_url: uploaded.publicUrl,
      drive_file_id: '',
      drive_backup_url: '',
      sync_status: willMirrorToDrive ? 'pending' : 'synced',
    });

    if (willMirrorToDrive) {
      runInBackground(async () => {
        try {
          const driveRes = await callAppsScriptPost<{
            fileId?: string;
            url?: string;
            directImageUrl?: string;
          }>('backup_media_from_supabase', {
            bucket: input.bucket,
            subfolder: input.subfolder || '',
            fileName: input.fileName,
            mimeType: input.mimeType,
            base64Content: input.base64Content,
            sourceUrl: uploaded.publicUrl,
            publicAccess: true,
          });
          await sbUpsertMediaAsset({
            id: assetId,
            bucket: input.bucket,
            subfolder: input.subfolder || '',
            file_name: input.fileName,
            mime_type: input.mimeType,
            supabase_path: uploaded.path,
            supabase_public_url: uploaded.publicUrl,
            drive_file_id: driveRes?.fileId || '',
            drive_backup_url: driveRes?.url || driveRes?.directImageUrl || '',
            sync_status: 'synced',
          });
        } catch (err) {
          const errorMessage = err instanceof Error ? err.message : String(err);
          console.warn('[DualMedia] Google Drive mirror queued for retry:', errorMessage);
          await sbUpsertMediaAsset({
            id: assetId,
            bucket: input.bucket,
            subfolder: input.subfolder || '',
            file_name: input.fileName,
            mime_type: input.mimeType,
            supabase_path: uploaded.path,
            supabase_public_url: uploaded.publicUrl,
            drive_file_id: '',
            drive_backup_url: '',
            sync_status: 'failed',
          });
          // Store lightweight public CDN sourceUrl in sync_queue (never raw base64)
          await sbEnqueueSyncFailure({
            targetType: 'drive_media',
            action: 'backup_media_from_supabase',
            tabName: `Drive:${input.bucket}`,
            recordId: assetId,
            payload: {
              bucket: input.bucket,
              subfolder: input.subfolder || '',
              fileName: input.fileName,
              mimeType: input.mimeType,
              sourceUrl: uploaded.publicUrl,
              publicAccess: true,
              mediaAssetId: assetId,
            },
            errorMessage,
          });
        }
      });
    }

    const isImg = input.mimeType.startsWith('image/');
    return {
      fileId: uploaded.path,
      fileName: input.fileName,
      url: uploaded.publicUrl,
      directImageUrl: isImg ? uploaded.publicUrl : undefined,
    };
  }

  if (isAppsScriptConnected()) {
    const uploaded = await callAppsScriptPost<{
      fileId: string;
      fileName: string;
      url: string;
      directImageUrl?: string;
      thumbnailUrl?: string;
    }>('upload_file', {
      bucket: input.bucket,
      subfolder: input.subfolder || '',
      fileName: input.fileName,
      mimeType: input.mimeType,
      base64Content: input.base64Content,
      publicAccess: true,
    });
    if (!uploaded?.url && !uploaded?.directImageUrl && !uploaded?.fileId) {
      throw new Error('Drive upload did not return a file link. Ensure Code.gs v3.0 is deployed.');
    }
    const isImg = input.mimeType.startsWith('image/');
    const fileId =
      uploaded.fileId ||
      extractDriveFileId(uploaded.directImageUrl || uploaded.thumbnailUrl || uploaded.url) ||
      '';
    const resolvedUrl = isImg
      ? fileId
        ? `/api/media/drive?id=${encodeURIComponent(fileId)}`
        : normalizeDriveImageUrl(uploaded.directImageUrl || uploaded.url, 'image')
      : uploaded.url;
    return {
      fileId,
      fileName: uploaded.fileName || input.fileName,
      url: resolvedUrl,
      directImageUrl: isImg && fileId ? `/api/media/drive?id=${encodeURIComponent(fileId)}` : uploaded.directImageUrl,
    };
  }

  // Local dev fallback when neither Supabase nor Google Sheets/Drive is connected
  const dataUrl = `data:${input.mimeType};base64,${input.base64Content}`;
  return {
    fileId: `local-${Date.now()}`,
    fileName: input.fileName,
    url: dataUrl,
    directImageUrl: input.mimeType.startsWith('image/') ? dataUrl : undefined,
  };
}

export async function deleteCountryProgram(slug: string): Promise<boolean> {
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'countries',
    sheetTabName: 'Countries',
    idKey: 'slug',
    idValue: slug,
  });
  db.countries = db.countries.filter((c) => c.slug !== slug);
  persistLocalDb(db);
  invalidatePublicBundleCache();
  return true;
}

export async function upsertNoticeItem(
  notice: NoticeItem,
  sendPush?: boolean
): Promise<{ notice: NoticeItem; pushResult: PushBroadcastResult | null }> {
  const db = loadLocalDb();
  const entry: NoticeItem = {
    ...notice,
    notice_id: notice.notice_id || `NTC-${new Date().getFullYear()}-${Math.floor(10 + Math.random() * 90)}`,
    publish_date: notice.publish_date || new Date().toISOString().slice(0, 10),
  };
  await persistEntityUpsert({
    table: 'notices',
    supabaseRow: toSupabaseNoticeRow(entry),
    sheetAction: 'upsert_notice',
    sheetTabName: 'Notices',
    recordId: entry.notice_id,
    sheetPayload: entry,
  });
  const idx = db.notices.findIndex((n) => n.notice_id === entry.notice_id);
  if (idx >= 0) db.notices[idx] = entry;
  else db.notices.unshift(entry);
  persistLocalDb(db);
  invalidatePublicBundleCache();

  let pushResult: PushBroadcastResult | null = null;
  if (sendPush && entry.status === 'Published') {
    pushResult = await triggerPushBroadcast({
      title: entry.title_bn || entry.title_en,
      body: entry.summary_bn || entry.summary_en,
      url: '/notices',
      tag: `notice-${entry.notice_id}`,
    });
  }
  return { notice: entry, pushResult };
}

export async function deleteNoticeItem(noticeId: string): Promise<boolean> {
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'notices',
    sheetTabName: 'Notices',
    idKey: 'notice_id',
    idValue: noticeId,
  });
  db.notices = db.notices.filter((n) => n.notice_id !== noticeId);
  persistLocalDb(db);
  invalidatePublicBundleCache();
  return true;
}

export async function upsertBlogPost(
  post: BlogPost,
  sendPush?: boolean
): Promise<{ blog: BlogPost; pushResult: PushBroadcastResult | null }> {
  const db = loadLocalDb();
  const entry: BlogPost = {
    ...post,
    slug: post.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
    published_at: post.published_at || new Date().toISOString().slice(0, 10),
  };
  await persistEntityUpsert({
    table: 'blogs',
    supabaseRow: toSupabaseBlogRow(entry),
    sheetAction: 'upsert_blog',
    sheetTabName: 'Blogs',
    recordId: entry.slug,
    sheetPayload: entry,
  });
  const idx = db.blogs.findIndex((b) => b.slug === entry.slug);
  if (idx >= 0) db.blogs[idx] = entry;
  else db.blogs.unshift(entry);
  persistLocalDb(db);
  invalidatePublicBundleCache();

  let pushResult: PushBroadcastResult | null = null;
  if (sendPush && entry.status === 'Published') {
    pushResult = await triggerPushBroadcast({
      title: entry.title_bn || entry.title_en,
      body: entry.excerpt_bn || entry.excerpt_en,
      url: `/blog/${entry.slug}`,
      tag: `blog-${entry.slug}`,
    });
  }
  return { blog: entry, pushResult };
}

export async function deleteBlogPost(slug: string): Promise<boolean> {
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'blogs',
    sheetTabName: 'Blogs',
    idKey: 'slug',
    idValue: slug,
  });
  db.blogs = db.blogs.filter((b) => b.slug !== slug);
  persistLocalDb(db);
  invalidatePublicBundleCache();
  return true;
}

export async function upsertSuccessStory(story: SuccessStory): Promise<SuccessStory> {
  const db = loadLocalDb();
  const entry: SuccessStory = {
    ...story,
    id: story.id || `SS-${Date.now().toString().slice(-5)}`,
    status: story.status || 'Published',
  };
  await persistEntityUpsert({
    table: 'success_stories',
    supabaseRow: toSupabaseStoryRow(entry),
    sheetAction: 'upsert_story',
    sheetTabName: 'SuccessStories',
    recordId: entry.id,
    sheetPayload: entry,
  });
  const idx = db.successStories.findIndex((s) => s.id === entry.id);
  if (idx >= 0) db.successStories[idx] = entry;
  else db.successStories.unshift(entry);
  persistLocalDb(db);
  invalidatePublicBundleCache();
  return entry;
}

export async function deleteSuccessStory(storyId: string): Promise<boolean> {
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'success_stories',
    sheetTabName: 'SuccessStories',
    idKey: 'id',
    idValue: storyId,
  });
  db.successStories = db.successStories.filter((s) => s.id !== storyId);
  persistLocalDb(db);
  invalidatePublicBundleCache();
  return true;
}

export async function upsertEmployeeRecord(emp: Employee): Promise<Employee> {
  const db = loadLocalDb();
  const normalizedRole = normalizeRole(emp.role);
  const entry: Employee = {
    ...emp,
    employee_id: emp.employee_id || `EMP-${Math.floor(100 + Math.random() * 900)}`,
    email: emp.email.trim().toLowerCase(),
    role: normalizedRole,
    permissions: resolvePermissionsForEmployee({ role: normalizedRole, permissions: emp.permissions }),
    joined_at: emp.joined_at || new Date().toISOString().slice(0, 10),
  };
  await persistEntityUpsert({
    table: 'employees',
    supabaseRow: toSupabaseEmployeeRow(entry),
    sheetAction: 'upsert_employee',
    sheetTabName: 'Employees',
    recordId: entry.employee_id,
    sheetPayload: {
      ...entry,
      assigned_tasks_json: JSON.stringify(entry.assigned_tasks),
      permissions_json: JSON.stringify(entry.permissions || []),
    },
  });
  const idx = db.employees.findIndex((e) => e.employee_id === entry.employee_id);
  if (idx >= 0) db.employees[idx] = entry;
  else db.employees.push(entry);
  persistLocalDb(db);
  employeesCache = null;
  return entry;
}

export async function deleteEmployeeRecord(employeeId: string): Promise<boolean> {
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'employees',
    sheetTabName: 'Employees',
    idKey: 'employee_id',
    idValue: employeeId,
  });
  db.employees = db.employees.filter((e) => e.employee_id !== employeeId);
  persistLocalDb(db);
  employeesCache = null;
  return true;
}

export async function recordAttendanceLog(input: {
  employee_id: string;
  employee_name: string;
  email: string;
  status: AttendanceLog['status'];
  note?: string;
}): Promise<AttendanceLog> {
  const db = loadLocalDb();
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 5);
  const logId = `ATT-${today.replace(/-/g, '')}-${input.employee_id}`;
  const existingIdx = db.attendance.findIndex((a) => a.log_id === logId);
  let existingAtt: AttendanceLog | undefined = existingIdx >= 0 ? db.attendance[existingIdx] : undefined;
  if (!existingAtt && isSupabaseConfigured()) {
    const sbRow = await sbFetchSingleRow('attendance', logId);
    if (sbRow) existingAtt = sbRow as unknown as AttendanceLog;
  }

  const entry: AttendanceLog = existingAtt
    ? {
        ...existingAtt,
        check_out_time: timeStr,
        status: input.status,
        note: input.note ?? existingAtt.note,
      }
    : {
        log_id: logId,
        date: today,
        employee_id: input.employee_id,
        employee_name: input.employee_name,
        email: input.email,
        check_in_time: timeStr,
        check_out_time: '',
        status: input.status,
        note: input.note || 'Logged via Admin Portal',
      };

  await persistEntityUpsert({
    table: 'attendance',
    supabaseRow: toSupabaseAttendanceRow(entry),
    sheetAction: 'log_attendance',
    sheetTabName: 'Attendance',
    recordId: entry.log_id,
    sheetPayload: entry,
  });
  if (existingIdx >= 0) db.attendance[existingIdx] = entry;
  else db.attendance.unshift(entry);
  persistLocalDb(db);
  return entry;
}

export async function runMorningAttendanceCheck(): Promise<{
  date: string;
  missingStaff: Array<{ employee_id: string; full_name: string; email: string; department: string }>;
  alertLog: AutomationLog | null;
}> {
  const bundle = await getAdminBundle();
  const today = new Date().toISOString().slice(0, 10);
  const presentEmails = new Set(
    bundle.attendance.filter((a) => a.date === today).map((a) => a.email.toLowerCase())
  );
  const missingStaff = bundle.employees
    .filter((e) => e.status === 'Active' && !presentEmails.has(e.email.toLowerCase()))
    .map((e) => ({
      employee_id: e.employee_id,
      full_name: e.full_name,
      email: e.email,
      department: e.department,
    }));

  let alertLog: AutomationLog | null = null;
  if (missingStaff.length > 0) {
    alertLog = await dispatchAutomationEvent(
      'attendance.missing',
      bundle.settings.email,
      `Morning Attendance Alert (${today}): ${missingStaff.map((m) => m.full_name).join(', ')} not checked in.`,
      { date: today, missingStaff }
    );
  }

  return { date: today, missingStaff, alertLog };
}

export async function upsertMarketingPost(post: MarketingPost): Promise<MarketingPost> {
  const db = loadLocalDb();
  const entry: MarketingPost = {
    ...post,
    post_id: post.post_id || `MKT-${new Date().getFullYear()}-${Math.floor(10 + Math.random() * 90)}`,
  };
  await persistEntityUpsert({
    table: 'marketing',
    supabaseRow: toSupabaseMarketingRow(entry),
    sheetAction: 'upsert_marketing',
    sheetTabName: 'Marketing',
    recordId: entry.post_id,
    sheetPayload: entry,
  });
  const idx = db.marketing.findIndex((m) => m.post_id === entry.post_id);
  if (idx >= 0) db.marketing[idx] = entry;
  else db.marketing.unshift(entry);
  persistLocalDb(db);
  return entry;
}

export async function deleteMarketingPost(postId: string): Promise<boolean> {
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'marketing',
    sheetTabName: 'Marketing',
    idKey: 'post_id',
    idValue: postId,
  });
  db.marketing = db.marketing.filter((m) => m.post_id !== postId);
  persistLocalDb(db);
  return true;
}

export async function savePushSubscriber(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
  lang?: 'en' | 'bn';
  device_type?: string;
}): Promise<PushSubscriptionRecord> {
  const db = loadLocalDb();
  const existing = db.pushSubscribers.find((s) => s.endpoint === input.endpoint);
  const record: PushSubscriptionRecord = {
    sub_id: existing?.sub_id || `SUB-${Date.now().toString().slice(-6)}`,
    endpoint: input.endpoint.trim(),
    p256dh: input.p256dh.trim(),
    auth: input.auth.trim(),
    lang: input.lang === 'bn' ? 'bn' : 'en',
    device_type: input.device_type || 'Web / PWA',
    status: 'Active',
    created_at: existing?.created_at || new Date().toISOString(),
  };

  if (isSupabaseConfigured()) {
    try {
      await sbUpsertRow('push_subscribers', toSupabasePushSubscriberRow(record));
    } catch {
      // Non-blocking push subscription write
    }
    dispatchSheetBackupNonBlocking({
      action: 'upsert_push_subscriber',
      tabName: 'PushSubscribers',
      recordId: record.endpoint,
      payload: record,
    });
  } else if (isAppsScriptConnected()) {
    try {
      await callAppsScriptPost('upsert_push_subscriber', record);
    } catch {
      // Non-blocking if PushSubscribers tab hasn't been created yet
    }
  }

  const idx = db.pushSubscribers.findIndex((s) => s.endpoint === record.endpoint);
  if (idx >= 0) db.pushSubscribers[idx] = record;
  else db.pushSubscribers.unshift(record);
  persistLocalDb(db);
  return record;
}

export async function triggerPushBroadcast(payload: {
  title: string;
  body: string;
  url: string;
  tag?: string;
}): Promise<PushBroadcastResult> {
  if (!isVapidConfigured()) {
    return sendPushBroadcast([], payload);
  }

  const db = loadLocalDb();
  let subscribers = db.pushSubscribers;
  if (isSupabaseConfigured()) {
    const sbSubs = await sbFetchPushSubscribersRaw();
    if (Array.isArray(sbSubs)) {
      subscribers = sbSubs as unknown as PushSubscriptionRecord[];
    }
  } else if (isAppsScriptConnected()) {
    const remoteSubs = await callAppsScriptGet<Array<Record<string, unknown>>>(
      'PushSubscribers',
      undefined,
      { noStore: true }
    );
    if (Array.isArray(remoteSubs)) {
      subscribers = remoteSubs as unknown as PushSubscriptionRecord[];
    }
  }

  const result = await sendPushBroadcast(subscribers, payload);

  // Mark expired endpoints cleanly
  if (result.expiredSubIds.length > 0) {
    db.pushSubscribers = db.pushSubscribers.map((s) =>
      result.expiredSubIds.includes(s.sub_id) ? { ...s, status: 'Expired' } : s
    );
    persistLocalDb(db);
  }

  await dispatchAutomationEvent(
    'push.broadcast',
    `${result.attempted} Subscribers`,
    `Push Notification "${payload.title}" — ${result.note}`,
    { ...payload, result }
  );

  return result;
}

export async function clearDemoData(options?: {
  includeCountries?: boolean;
}): Promise<{ cleared: string[] }> {
  const db = loadLocalDb();
  const includeCountries = Boolean(options?.includeCountries);
  if (isSupabaseConfigured()) {
    await sbClearDemoTables(includeCountries);
    dispatchSheetBackupNonBlocking({
      action: 'clear_demo_data',
      tabName: 'AllDemoTabs',
      recordId: 'clear_demo',
      payload: { includeCountries },
    });
  } else if (isAppsScriptConnected()) {
    await callAppsScriptPost('clear_demo_data', { includeCountries });
  }
  db.leads = [];
  db.students = [];
  db.partners = [];
  db.partnerLedger = [];
  db.payments = [];
  db.notices = [];
  db.blogs = [];
  db.successStories = [];
  db.marketing = [];
  db.attendance = [];
  db.auditLogs = [];
  db.automationLogs = [];
  if (includeCountries) {
    db.countries = [];
  }
  // Keep settings and configured admin/staff accounts safe!
  persistLocalDb(db);
  invalidatePublicBundleCache();
  const cleared = [
    'Leads',
    'Students',
    'Partners',
    'PartnerLedger',
    'Payments',
    'Notices',
    'Blogs',
    'SuccessStories',
    'Marketing',
    'Attendance',
    'AuditLogs',
  ];
  if (includeCountries) cleared.push('Countries');
  return { cleared };
}

let employeesCache: { rows: Employee[]; expiresAt: number } | null = null;
let employeesInFlight: Promise<Employee[]> | null = null;

export async function getAllEmployeesForAuth(): Promise<Employee[]> {
  if (employeesCache && Date.now() < employeesCache.expiresAt) {
    return employeesCache.rows;
  }
  if (employeesInFlight) {
    return employeesInFlight;
  }
  const db = loadLocalDb();
  if (isSupabaseConfigured()) {
    employeesInFlight = sbFetchEmployeesRaw()
      .then(async (sbEmps) => {
        if (Array.isArray(sbEmps) && sbEmps.length > 0) {
          const normalized = sbEmps.map(normalizeEmployee);
          employeesCache = { rows: normalized, expiresAt: Date.now() + 30_000 };
          return normalized;
        }
        // Before 1-click migration completes, Supabase employees table may be empty:
        // transparently fall back to Google Sheets Employees so staff login is never locked out.
        if (isAppsScriptConnected()) {
          const remoteEmps = await callAppsScriptGet<Array<Record<string, unknown>>>(
            'Employees',
            undefined,
            { noStore: true }
          );
          if (Array.isArray(remoteEmps) && remoteEmps.length > 0) {
            const normalized = remoteEmps.map(normalizeEmployee);
            employeesCache = { rows: normalized, expiresAt: Date.now() + 30_000 };
            return normalized;
          }
        }
        return db.employees;
      })
      .finally(() => {
        employeesInFlight = null;
      });
    return employeesInFlight;
  }
  if (isAppsScriptConnected()) {
    employeesInFlight = callAppsScriptGet<Array<Record<string, unknown>>>(
      'Employees',
      undefined,
      { noStore: true }
    )
      .then((remoteEmps) => {
        if (Array.isArray(remoteEmps)) {
          const normalized = remoteEmps.map(normalizeEmployee);
          employeesCache = { rows: normalized, expiresAt: Date.now() + 30_000 };
          return normalized;
        }
        return db.employees;
      })
      .finally(() => {
        employeesInFlight = null;
      });
    return employeesInFlight;
  }
  return db.employees;
}

// ============================================================================
// AI + HUMAN HYBRID TEAM PERSISTENCE (AiTasks, CallingQueue, AiKnowledgeBase)
// ============================================================================

export async function getAiTeamWorkspaceData(): Promise<{
  aiTasks: AiTaskRecord[];
  callingQueue: CallingQueueItem[];
  aiKnowledgeBase: AiKnowledgeEntry[];
  connected: boolean;
}> {
  const db = loadLocalDb();
  if (isSupabaseConfigured()) {
    const sbRaw = await sbFetchAiTeamWorkspaceRaw();
    if (sbRaw) {
      const aiTasks = mergeRemoteCollection(sbRaw.aiTasks, [], normalizeAiTask).sort((a, b) =>
        b.created_at.localeCompare(a.created_at)
      );
      const callingQueue = mergeRemoteCollection(
        sbRaw.callingQueue,
        [],
        normalizeCallingQueueItem
      ).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      const aiKnowledgeBase = mergeRemoteCollection(
        sbRaw.aiKnowledgeBase,
        [],
        normalizeAiKnowledgeEntry
      ).sort((a, b) => b.last_verified_at.localeCompare(a.last_verified_at));
      return { aiTasks, callingQueue, aiKnowledgeBase, connected: true };
    }
  }
  if (isAppsScriptConnected()) {
    const [remoteTasks, remoteQueue, remoteKb] = await Promise.all([
      callAppsScriptGet<Array<Record<string, unknown>>>('AiTasks', undefined, { noStore: true }),
      callAppsScriptGet<Array<Record<string, unknown>>>('CallingQueue', undefined, { noStore: true }),
      callAppsScriptGet<Array<Record<string, unknown>>>('AiKnowledgeBase', undefined, {
        noStore: true,
      }),
    ]);

    const aiTasks = mergeRemoteCollection(remoteTasks, db.aiTasks, normalizeAiTask).sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
    );
    const callingQueue = mergeRemoteCollection(
      remoteQueue,
      db.callingQueue,
      normalizeCallingQueueItem
    ).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    const aiKnowledgeBase = mergeRemoteCollection(
      remoteKb,
      db.aiKnowledgeBase,
      normalizeAiKnowledgeEntry
    ).sort((a, b) => b.last_verified_at.localeCompare(a.last_verified_at));

    return { aiTasks, callingQueue, aiKnowledgeBase, connected: true };
  }

  return {
    aiTasks: [...db.aiTasks].sort((a, b) => b.created_at.localeCompare(a.created_at)),
    callingQueue: [...db.callingQueue].sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    aiKnowledgeBase: [...db.aiKnowledgeBase].sort((a, b) =>
      b.last_verified_at.localeCompare(a.last_verified_at)
    ),
    connected: false,
  };
}

export async function upsertAiTaskRecord(
  input: Partial<AiTaskRecord> & {
    assigned_agent: string;
    department: string;
    triggered_by: string;
    input_summary: string;
  }
): Promise<AiTaskRecord> {
  const db = loadLocalDb();
  const now = new Date().toISOString();
  const existing = input.id ? db.aiTasks.find((t) => t.id === input.id) : undefined;

  const record: AiTaskRecord = {
    id: input.id?.trim() || existing?.id || `AIT-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    created_at: input.created_at || existing?.created_at || now,
    assigned_agent: input.assigned_agent,
    department: input.department,
    triggered_by: input.triggered_by,
    input_summary: input.input_summary,
    output_json: input.output_json ?? existing?.output_json ?? '{}',
    status: input.status ?? existing?.status ?? 'completed',
    approval_status: input.approval_status ?? existing?.approval_status ?? 'auto',
    tokens_or_cost_note: input.tokens_or_cost_note ?? existing?.tokens_or_cost_note ?? '',
  };

  await persistEntityUpsert({
    table: 'ai_tasks',
    supabaseRow: toSupabaseAiTaskRow(record),
    sheetAction: 'upsert_ai_task',
    sheetTabName: 'AiTasks',
    recordId: record.id,
    sheetPayload: record,
  });

  const idx = db.aiTasks.findIndex((t) => t.id === record.id);
  if (idx >= 0) db.aiTasks[idx] = record;
  else db.aiTasks.unshift(record);
  db.aiTasks = db.aiTasks.slice(0, 300);
  persistLocalDb(db);
  return record;
}

export async function updateAiTaskApproval(
  taskId: string,
  decision: 'approved' | 'rejected'
): Promise<AiTaskRecord | null> {
  const cleanTaskId = String(taskId || '').trim();
  if (!cleanTaskId) return null;
  const workspace = await getAiTeamWorkspaceData();
  const target = workspace.aiTasks.find((t) => t.id.trim() === cleanTaskId);
  if (!target) return null;

  const updated: AiTaskRecord = {
    ...target,
    approval_status: decision,
    status: decision === 'approved' ? 'completed' : 'failed',
  };

  return upsertAiTaskRecord(updated);
}

export async function deleteAiTaskRecord(taskId: string): Promise<boolean> {
  const cleanTaskId = String(taskId || '').trim();
  if (!cleanTaskId) return false;
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'ai_tasks',
    sheetTabName: 'AiTasks',
    idKey: 'id',
    idValue: cleanTaskId,
  });
  db.aiTasks = db.aiTasks.filter((t) => t.id.trim() !== cleanTaskId);
  persistLocalDb(db);
  return true;
}

export async function upsertCallingQueueRecord(
  input: Partial<CallingQueueItem> & {
    client_name: string;
    phone: string;
  }
): Promise<CallingQueueItem> {
  const db = loadLocalDb();
  const now = new Date().toISOString();
  const existing = input.id ? db.callingQueue.find((c) => c.id === input.id) : undefined;

  const record: CallingQueueItem = {
    id: input.id?.trim() || existing?.id || `CALL-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    date: input.date?.trim() || existing?.date || now.slice(0, 10),
    lead_id: (input.lead_id ?? existing?.lead_id ?? '').trim(),
    client_name: input.client_name.trim(),
    phone: input.phone.trim(),
    visa_type: (input.visa_type ?? existing?.visa_type ?? 'Work Visa').trim(),
    country: (input.country ?? existing?.country ?? '').trim(),
    assigned_human_agent:
      (input.assigned_human_agent ?? existing?.assigned_human_agent ?? 'Human Calling Agent 1').trim(),
    ai_call_script: input.ai_call_script ?? existing?.ai_call_script ?? '',
    call_status: input.call_status ?? existing?.call_status ?? 'pending',
    call_notes: input.call_notes ?? existing?.call_notes ?? '',
    updated_at: now,
  };

  await persistEntityUpsert({
    table: 'calling_queue',
    supabaseRow: toSupabaseCallingQueueRow(record),
    sheetAction: 'upsert_calling_queue',
    sheetTabName: 'CallingQueue',
    recordId: record.id,
    sheetPayload: record,
  });

  const idx = db.callingQueue.findIndex((c) => c.id === record.id);
  if (idx >= 0) db.callingQueue[idx] = record;
  else db.callingQueue.unshift(record);
  persistLocalDb(db);
  return record;
}

export async function deleteCallingQueueRecord(id: string): Promise<boolean> {
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'calling_queue',
    sheetTabName: 'CallingQueue',
    idKey: 'id',
    idValue: id,
  });
  db.callingQueue = db.callingQueue.filter((c) => c.id !== id);
  persistLocalDb(db);
  return true;
}

export async function upsertAiKnowledgeRecord(
  input: Partial<AiKnowledgeEntry> & {
    title: string;
    content: string;
  }
): Promise<AiKnowledgeEntry> {
  const db = loadLocalDb();
  const now = new Date().toISOString().slice(0, 10);
  const existing = input.id ? db.aiKnowledgeBase.find((k) => k.id === input.id) : undefined;

  const record: AiKnowledgeEntry = {
    id: input.id?.trim() || existing?.id || `KB-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    category: input.category ?? existing?.category ?? 'visa_rule',
    country_or_region: (input.country_or_region ?? existing?.country_or_region ?? 'Global').trim(),
    visa_type: (input.visa_type ?? existing?.visa_type ?? 'All').trim(),
    title: input.title.trim(),
    content: input.content.trim(),
    last_verified_at: input.last_verified_at?.trim() || now,
    is_active: input.is_active ?? existing?.is_active ?? true,
  };

  await persistEntityUpsert({
    table: 'ai_knowledge_base',
    supabaseRow: toSupabaseAiKnowledgeRow(record),
    sheetAction: 'upsert_ai_knowledge',
    sheetTabName: 'AiKnowledgeBase',
    recordId: record.id,
    sheetPayload: record,
  });

  const idx = db.aiKnowledgeBase.findIndex((k) => k.id === record.id);
  if (idx >= 0) db.aiKnowledgeBase[idx] = record;
  else db.aiKnowledgeBase.unshift(record);
  persistLocalDb(db);
  return record;
}

export async function deleteAiKnowledgeRecord(id: string): Promise<boolean> {
  const db = loadLocalDb();
  await persistEntityDelete({
    table: 'ai_knowledge_base',
    sheetTabName: 'AiKnowledgeBase',
    idKey: 'id',
    idValue: id,
  });
  db.aiKnowledgeBase = db.aiKnowledgeBase.filter((k) => k.id !== id);
  persistLocalDb(db);
  return true;
}

// ============================================================================
// HYBRID SUPABASE PRIMARY + GOOGLE SHEET/DRIVE MIGRATION & RETRY ORCHESTRATION
// ============================================================================

export interface HybridBackendStatus {
  mode: 'supabase_hybrid' | 'supabase_only' | 'apps_script' | 'local';
  supabaseConfigured: boolean;
  appsScriptConnected: boolean;
  tableCounts: Record<string, number>;
  syncQueue: {
    configured: boolean;
    pendingCount: number;
    failedCount: number;
    syncedCount: number;
    recentFailed: SyncQueueRow[];
  };
  checkedAt: string;
}

export async function getHybridBackendStatus(): Promise<HybridBackendStatus> {
  const supabaseConfigured = isSupabaseConfigured();
  const appsScriptConnected = isAppsScriptConnected();
  const mode: HybridBackendStatus['mode'] = supabaseConfigured
    ? appsScriptConnected
      ? 'supabase_hybrid'
      : 'supabase_only'
    : appsScriptConnected
    ? 'apps_script'
    : 'local';

  const [tableCounts, syncQueue] = supabaseConfigured
    ? await Promise.all([sbGetCoreTableCounts(), sbGetSyncQueueSummary()])
    : [
        {},
        {
          configured: false,
          pendingCount: 0,
          failedCount: 0,
          syncedCount: 0,
          recentFailed: [] as SyncQueueRow[],
        },
      ];

  return {
    mode,
    supabaseConfigured,
    appsScriptConnected,
    tableCounts,
    syncQueue,
    checkedAt: new Date().toISOString(),
  };
}

/**
 * 1-Click Migration: reads all 18 tabs from Google Sheets via Apps Script
 * (`export_all_tabs`, falling back to `admin_bundle` for older Code.gs)
 * and bulk upserts every normalized row into Supabase PostgreSQL safely.
 */
export async function migrateGoogleSheetsToSupabase(): Promise<{
  migratedAt: string;
  scriptVersion: string;
  totalRows: number;
  perTable: Record<string, number>;
}> {
  if (!isSupabaseConfigured()) {
    throw new Error(
      'Supabase environment variables (NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY) are not configured on this server.'
    );
  }
  if (!isAppsScriptConnected()) {
    throw new Error(
      'Google Apps Script connection (APPS_SCRIPT_URL and APPS_SCRIPT_SECRET) is required to import data from Google Sheets.'
    );
  }

  // Prefer v3.0 export_all_tabs, automatically falling back to admin_bundle for backward compatibility
  let remote = await callAppsScriptGet<Record<string, unknown>>('export_all_tabs', undefined, {
    noStore: true,
  });
  if (!remote || !Array.isArray(remote.settings)) {
    remote = await callAppsScriptGet<Record<string, unknown>>('admin_bundle', undefined, {
      noStore: true,
    });
  }
  if (!remote) {
    throw new Error('Could not read data from Google Sheets. Verify Apps Script deployment and secret.');
  }

  const nowIso = new Date().toISOString();
  const rawArr = (key: string): Array<Record<string, unknown>> =>
    Array.isArray(remote?.[key]) ? (remote[key] as Array<Record<string, unknown>>) : [];

  const settingsRows = rawArr('settings')
    .filter((r) => String(r.key || '').trim())
    .map((r) => ({
      key: String(r.key || '').trim(),
      value: r.value !== undefined && r.value !== null ? String(r.value) : '',
      value_bn:
        r.value_bn !== undefined && r.value_bn !== null
          ? String(r.value_bn)
          : r.value !== undefined && r.value !== null
          ? String(r.value)
          : '',
      category: String(r.category || 'general'),
      updated_at: nowIso,
    }));

  const countriesRows = rawArr('countries').map(normalizeCountry).map(toSupabaseCountryRow);
  const leadsRows = rawArr('leads').map(normalizeLead).map(toSupabaseLeadRow);
  const studentsRows = rawArr('students').map(normalizeStudent).map(toSupabaseStudentRow);
  const partnersRows = rawArr('partners').map((p) =>
    toSupabasePartnerRow(p as unknown as Partner)
  );
  const partnerLedgerRows = rawArr('partnerLedger').map((e) =>
    toSupabasePartnerLedgerRow(e as unknown as PartnerLedgerEntry)
  );
  const paymentsRows = rawArr('payments').map((p) =>
    toSupabasePaymentRow(p as unknown as PaymentRecord)
  );
  const noticesRows = rawArr('notices').map(normalizeNotice).map(toSupabaseNoticeRow);
  const blogsRows = rawArr('blogs').map(normalizeBlog).map(toSupabaseBlogRow);
  const storiesRows = rawArr('successStories')
    .map(normalizeSuccessStory)
    .map(toSupabaseStoryRow);
  const employeesRows = rawArr('employees').map(normalizeEmployee).map(toSupabaseEmployeeRow);
  const attendanceRows = rawArr('attendance').map((a) =>
    toSupabaseAttendanceRow(a as unknown as AttendanceLog)
  );
  const marketingRows = rawArr('marketing').map((m) =>
    toSupabaseMarketingRow(m as unknown as MarketingPost)
  );
  const pushRows = rawArr('pushSubscribers').map((p) =>
    toSupabasePushSubscriberRow(p as unknown as PushSubscriptionRecord)
  );
  const auditRows = rawArr('auditLogs').map((a) =>
    toSupabaseAuditLogRow(a as unknown as AuditLogEntry)
  );
  const aiTasksRows = rawArr('aiTasks').map(normalizeAiTask).map(toSupabaseAiTaskRow);
  const callingRows = rawArr('callingQueue')
    .map(normalizeCallingQueueItem)
    .map(toSupabaseCallingQueueRow);
  const kbRows = rawArr('aiKnowledgeBase')
    .map(normalizeAiKnowledgeEntry)
    .map(toSupabaseAiKnowledgeRow);

  const migrationPlan: Array<[SupabaseCoreTable, Array<Record<string, unknown>>]> = [
    ['settings', settingsRows],
    ['countries', countriesRows],
    ['leads', leadsRows],
    ['students', studentsRows],
    ['partners', partnersRows],
    ['partner_ledger', partnerLedgerRows],
    ['payments', paymentsRows],
    ['notices', noticesRows],
    ['blogs', blogsRows],
    ['success_stories', storiesRows],
    ['employees', employeesRows],
    ['attendance', attendanceRows],
    ['marketing', marketingRows],
    ['push_subscribers', pushRows],
    ['audit_logs', auditRows],
    ['ai_tasks', aiTasksRows],
    ['calling_queue', callingRows],
    ['ai_knowledge_base', kbRows],
  ];

  const perTable: Record<string, number> = {};
  let totalRows = 0;

  for (const [table, rows] of migrationPlan) {
    const count = await sbBulkUpsertRows(table, rows);
    perTable[table] = count;
    totalRows += count;
  }

  invalidatePublicBundleCache();
  employeesCache = null;

  return {
    migratedAt: nowIso,
    scriptVersion: String(remote.scriptVersion || '2.4+'),
    totalRows,
    perTable,
  };
}

/**
 * Replays pending/failed Google Sheet & Google Drive media backup jobs stored in `sync_queue`.
 */
export async function retryPendingBackupSyncQueue(): Promise<{
  processed: number;
  synced: number;
  failed: number;
  remaining: number;
}> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase is not configured on this server.');
  }
  if (!isAppsScriptConnected()) {
    throw new Error('Google Apps Script backup connection is not configured.');
  }

  const rows = await sbListRetryableSyncRows(40);
  let synced = 0;
  let failed = 0;

  for (const row of rows) {
    try {
      if (row.target_type === 'drive_media') {
        const driveRes = await callAppsScriptPost<{
          fileId?: string;
          url?: string;
          directImageUrl?: string;
        }>('backup_media_from_supabase', row.payload);
        const mediaAssetId = String(row.payload.mediaAssetId || row.record_id || '');
        if (mediaAssetId) {
          await sbUpsertMediaAsset({
            id: mediaAssetId,
            bucket: String(row.payload.bucket || 'marketing'),
            subfolder: String(row.payload.subfolder || ''),
            file_name: String(row.payload.fileName || 'asset'),
            mime_type: String(row.payload.mimeType || 'image/jpeg'),
            supabase_path: mediaAssetId,
            supabase_public_url: String(row.payload.sourceUrl || ''),
            drive_file_id: driveRes?.fileId || '',
            drive_backup_url: driveRes?.url || driveRes?.directImageUrl || '',
            sync_status: 'synced',
          });
        }
      } else {
        const replayPayload =
          row.action === 'save_settings' && Array.isArray(row.payload.items)
            ? row.payload.items
            : row.payload;
        await callAppsScriptPost(row.action, replayPayload);
      }

      await sbUpdateSyncQueueRow(row.id, 'synced', (row.retry_count || 0) + 1, '');
      synced += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await sbUpdateSyncQueueRow(row.id, 'failed', (row.retry_count || 0) + 1, msg);
      failed += 1;
    }
  }

  const summary = await sbGetSyncQueueSummary();
  return {
    processed: rows.length,
    synced,
    failed,
    remaining: summary.pendingCount + summary.failedCount,
  };
}
