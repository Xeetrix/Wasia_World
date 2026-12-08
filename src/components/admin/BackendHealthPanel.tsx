'use client';

import { useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FolderCheck,
  FolderLock,
  HardDrive,
  RefreshCw,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { ConfirmDialogOptions } from '../ConfirmDialog';
import type { SyncDiagnostics } from '@/lib/dataStore';

interface BackendHealthPanelProps {
  token: string;
  lang?: 'en' | 'bn';
  onRequestConfirm: (opts: ConfirmDialogOptions) => Promise<boolean>;
}

export default function BackendHealthPanel({
  token,
  lang = 'en',
  onRequestConfirm,
}: BackendHealthPanelProps) {
  const bn = lang === 'bn';
  const [diag, setDiag] = useState<SyncDiagnostics | null>(null);
  const [checking, setChecking] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const runHealthCheck = async () => {
    setChecking(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'test_sheets_connection', payload: {} }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        data?: SyncDiagnostics;
      };
      if (json.data) {
        setDiag(json.data);
      }
      if (!res.ok || !json.ok) {
        setFeedback({
          type: 'err',
          text:
            json.error ||
            (bn
              ? 'ডাটাবেজ বা স্টোরেজ সংযোগে সমস্যা পাওয়া গেছে।'
              : 'Database or storage connection check reported an issue.'),
        });
      } else {
        setFeedback({
          type: 'ok',
          text: bn
            ? 'ডাটাবেজ, স্কিমা ও গুগল ড্রাইভ হেলথ চেক সম্পন্ন হয়েছে।'
            : 'Database, schema, and Google Drive health check completed.',
        });
      }
    } catch {
      setFeedback({
        type: 'err',
        text: bn
          ? 'সার্ভারের সাথে সংযোগ করা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।'
          : 'Could not reach the server to verify backend health.',
      });
    } finally {
      setChecking(false);
    }
  };

  const runAutoRepair = async () => {
    const confirmed = await onRequestConfirm({
      variant: 'confirm',
      title: bn
        ? 'স্কিমা ও গুগল ড্রাইভ ফোল্ডার মেরামত করবেন?'
        : 'Auto-Repair Sheet Schema & Drive Folders?',
      description: bn
        ? 'এটি কোনো পুরনো ডাটা মুছবে না। শুধু মিসিং শিট ট্যাব, মিসিং কলাম হেডার এবং পাবলিক ছবি ফোল্ডারের শেয়ারিং পারমিশন স্বয়ংক্রিয়ভাবে ঠিক করে দেবে।'
        : 'Existing records will not be deleted. Missing sheet tabs, missing header columns, and public media folder sharing permissions will be restored automatically.',
      confirmLabel: bn ? 'হ্যাঁ, মেরামত করুন' : 'Run Auto-Repair',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;

    setRepairing(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'repair_backend_schema', payload: {} }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        data?: SyncDiagnostics;
      };
      if (json.data) {
        setDiag(json.data);
      }
      if (!res.ok || !json.ok) {
        setFeedback({
          type: 'err',
          text:
            json.error ||
            (bn
              ? 'স্কিমা ও ফোল্ডার মেরামত সম্পন্ন করা যায়নি।'
              : 'Could not complete schema & folder auto-repair.'),
        });
      } else {
        setFeedback({
          type: 'ok',
          text: bn
            ? 'সকল গুগল শিট ট্যাব, কলাম এবং ড্রাইভ ফোল্ডার সফলভাবে ভেরিফাই ও মেরামত করা হয়েছে।'
            : 'All Google Sheet tabs, headers, and Drive folders verified and repaired.',
        });
      }
    } catch {
      setFeedback({
        type: 'err',
        text: bn
          ? 'মেরামত রিকোয়েস্ট ব্যর্থ হয়েছে। আবার চেষ্টা করুন।'
          : 'Auto-repair request failed. Please try again.',
      });
    } finally {
      setRepairing(false);
    }
  };

  const schemaAudit = diag?.details?.schemaAudit || [];
  const storageAudit = diag?.details?.storageAudit;
  const scriptVersion = diag?.details?.scriptVersion || '';
  const parsedScriptVersion = Number.parseFloat(scriptVersion);
  const isOutdatedScript = Boolean(
    diag?.status === 'connected' &&
      scriptVersion &&
      (!Number.isFinite(parsedScriptVersion) || parsedScriptVersion < 2.4)
  );

  const missingTabsCount = schemaAudit.filter((t) => !t.exists).length;
  const missingColsCount = schemaAudit.reduce((acc, t) => acc + t.missingColumns.length, 0);
  const brokenPublicBuckets =
    storageAudit?.buckets.filter((b) => b.isPublic && (!b.accessible || !b.publicAccessOk))
      .length || 0;

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-5 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[#D49B2A] shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#0F1E36]">
              {bn
                ? 'ডাটাবেজ, স্কিমা ও গুগল ড্রাইভ স্টোরেজ হেলথ চেক'
                : 'Database, Schema & Drive Storage Health'}
            </h3>
          </div>
          <p className="text-[11px] text-slate-500">
            {bn
              ? 'সব ১৫টি গুগল শিট ট্যাব, কলাম হেডার, কভার ফটো পাবলিক শেয়ারিং এবং রেসপন্স স্পিড লাইভ যাচাই ও ১-ক্লিক মেরামত করুন।'
              : 'Verify all 15 Google Sheet tabs, column headers, public image folder sharing, and backend latency with 1-click auto-repair.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void runHealthCheck()}
            disabled={checking || repairing}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-[#091324] bg-[#D49B2A] hover:bg-[#BC8720] rounded-md cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
            {checking
              ? bn
                ? 'যাচাই হচ্ছে...'
                : 'Checking...'
              : bn
              ? 'হেলথ চেক চালান'
              : 'Run Health Check'}
          </button>

          <button
            type="button"
            onClick={() => void runAutoRepair()}
            disabled={checking || repairing}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-[#0F1E36] bg-white hover:bg-[#F3E5C2]/35 border border-[#0F1E36]/25 rounded-md cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <Wrench className="w-3.5 h-3.5 text-[#9A6D14]" aria-hidden="true" />
            {repairing
              ? bn
                ? 'মেরামত হচ্ছে...'
                : 'Repairing...'
              : bn
              ? 'স্কিমা ও ড্রাইভ মেরামত করুন'
              : 'Auto-Repair Schema & Folders'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`px-3.5 py-2.5 rounded-md border flex items-center gap-2 font-medium ${
            feedback.type === 'ok'
              ? 'bg-[#F8FAFC] border-[#16A34A]/40 text-[#16A34A]'
              : 'bg-red-50/60 border-red-200 text-red-700'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {!diag ? (
        <div className="bg-[#F8FAFC] border border-slate-200 rounded-md p-5 text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="font-semibold text-[#0F1E36]">
              {bn
                ? 'লাইভ অডিট রিপোর্ট দেখতে "হেলথ চেক চালান" বাটনে ক্লিক করুন'
                : 'Click "Run Health Check" to audit Google Sheets & Drive Storage'}
            </p>
            <p className="text-[11px] text-slate-500">
              {bn
                ? 'নতুন গুগল একাউন্টে WasiaWorld_MasterDB সেটআপ করার পর এখান থেকে সব ট্যাব ও কভার ফটো ফোল্ডার ঠিক আছে কিনা নিশ্চিত করতে পারবেন।'
                : 'Use this after setting up WasiaWorld_MasterDB on a new Google account to confirm every tab and cover photo folder is ready.'}
            </p>
          </div>
        </div>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
          className="space-y-5"
        >
          {/* Connection & Speed Overview */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-md">
              <p className="text-[11px] text-slate-500">
                {bn ? 'সংযোগের অবস্থা' : 'Connection Status'}
              </p>
              <div className="mt-1 flex items-center gap-1.5 font-semibold">
                {diag.status === 'connected' ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" aria-hidden="true" />
                    <span className="text-[#16A34A]">{bn ? 'সংযুক্ত' : 'Connected'}</span>
                  </>
                ) : diag.status === 'local' ? (
                  <>
                    <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" aria-hidden="true" />
                    <span className="text-[#D97706]">{bn ? 'লোকাল মোড' : 'Local Only'}</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
                    <span className="text-red-700">{bn ? 'সংযোগ ব্যর্থ' : 'Connection Error'}</span>
                  </>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-1 truncate">
                {diag.details?.spreadsheetName || (bn ? 'শিট শনাক্ত হয়নি' : 'No sheet detected')}
              </p>
            </div>

            <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-md">
              <p className="text-[11px] text-slate-500">
                {bn ? 'রেসপন্স স্পিড' : 'Backend Latency'}
              </p>
              <p className="mt-1 font-mono tabular-nums text-base font-semibold text-[#0F1E36]">
                {typeof diag.latencyMs === 'number' ? `${diag.latencyMs} ms` : '—'}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                Script {scriptVersion ? `v${scriptVersion}` : '—'}
              </p>
            </div>

            <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-md">
              <p className="text-[11px] text-slate-500">
                {bn ? 'শিট স্কিমা অডিট' : 'Sheet Schema Audit'}
              </p>
              <p className="mt-1 font-mono tabular-nums text-base font-semibold text-[#0F1E36]">
                {schemaAudit.length > 0
                  ? `${schemaAudit.filter((t) => t.exists).length}/${schemaAudit.length} ${bn ? 'ট্যাব' : 'Tabs'}`
                  : '—'}
              </p>
              <p
                className={`text-[11px] mt-0.5 font-medium ${
                  missingTabsCount > 0 || missingColsCount > 0
                    ? 'text-[#D97706]'
                    : 'text-[#16A34A]'
                }`}
              >
                {schemaAudit.length === 0
                  ? bn
                    ? 'v2.4 স্ক্রিপ্ট প্রয়োজন'
                    : 'Requires Script v2.4'
                  : missingTabsCount > 0 || missingColsCount > 0
                  ? bn
                    ? `${missingTabsCount} ট্যাব / ${missingColsCount} কলাম মিসিং`
                    : `${missingTabsCount} missing tabs · ${missingColsCount} missing cols`
                  : bn
                  ? 'সব ট্যাব ও কলাম সিঙ্কড'
                  : 'All tabs & columns synced'}
              </p>
            </div>

            <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-md">
              <p className="text-[11px] text-slate-500">
                {bn ? 'ড্রাইভ ফটো স্টোরেজ' : 'Drive Media Storage'}
              </p>
              <p className="mt-1 font-mono tabular-nums text-base font-semibold text-[#0F1E36]">
                {storageAudit
                  ? `${storageAudit.buckets.filter((b) => b.accessible).length}/${storageAudit.buckets.length} ${bn ? 'ফোল্ডার' : 'Folders'}`
                  : '—'}
              </p>
              <p
                className={`text-[11px] mt-0.5 font-medium ${
                  brokenPublicBuckets > 0 ? 'text-red-700' : 'text-[#16A34A]'
                }`}
              >
                {!storageAudit
                  ? bn
                    ? 'v2.4 স্ক্রিপ্ট প্রয়োজন'
                    : 'Requires Script v2.4'
                  : brokenPublicBuckets > 0
                  ? bn
                    ? `${brokenPublicBuckets} পাবলিক ফোল্ডার মেরামত প্রয়োজন`
                    : `${brokenPublicBuckets} public folder(s) need repair`
                  : bn
                  ? 'পাবলিক কভার ফটো শেয়ারিং সচল'
                  : 'Public cover sharing verified'}
              </p>
            </div>
          </div>

          {isOutdatedScript && (
            <div className="p-3.5 rounded-md border border-[#D49B2A]/60 bg-[#F3E5C2]/30 text-[#0F1E36] flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#9A6D14] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">
                  {bn
                    ? `আপনার Apps Script ভার্সন v${scriptVersion} — আপডেটেড v2.4 ব্যবহার করুন`
                    : `Apps Script v${scriptVersion} detected — upgrade to v2.4 recommended`}
                </p>
                <p className="text-[11px] text-slate-700 leading-relaxed">
                  {bn
                    ? 'কভার ফটো প্রক্সি ফলব্যাক, ৬০-সেকেন্ড ফাস্ট ক্যাশ এবং সম্পূর্ণ স্কিমা/ড্রাইভ অডিটের জন্য আপনার নতুন গুগল শিটে Code.gs v2.4 পেস্ট করে Web App হিসেবে Deploy করুন।'
                    : 'Paste Code.gs v2.4 into your Google Sheet Apps Script and re-deploy as Web App to enable 60s caching, cover photo proxy fallback, and full schema/Drive auditing.'}
                </p>
              </div>
            </div>
          )}

          {/* 15-Tab Schema Audit Table */}
          {schemaAudit.length > 0 && (
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-slate-200 flex items-center justify-between gap-2">
                <span className="font-semibold text-[#0F1E36]">
                  {bn ? 'গুগল শিট স্কিমা স্ট্যাটাস (১৫টি ট্যাব)' : 'Google Sheets Schema Audit (15 Tabs)'}
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {diag.details?.metaConfigured
                    ? bn
                      ? 'Meta API: যুক্ত আছে'
                      : 'Meta API: Connected'
                    : bn
                    ? 'Meta API: কনফিগার করা হয়নি'
                    : 'Meta API: Not configured'}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-white text-[11px] text-slate-500">
                      <th className="py-2 px-4 font-semibold">{bn ? 'ট্যাবের নাম' : 'Sheet Tab'}</th>
                      <th className="py-2 px-3 font-semibold text-right">{bn ? 'ডাটা সারি' : 'Rows'}</th>
                      <th className="py-2 px-3 font-semibold text-right">{bn ? 'কলাম' : 'Columns'}</th>
                      <th className="py-2 px-4 font-semibold">{bn ? 'অবস্থা' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {schemaAudit.map((tab) => {
                      const ok = tab.exists && tab.missingColumns.length === 0;
                      return (
                        <tr key={tab.tab} className="hover:bg-[#F8FAFC]/70">
                          <td className="py-2 px-4 font-mono font-medium text-[#0F1E36]">
                            {tab.tab}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-700">
                            {tab.rowCount}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-500">
                            {tab.expectedCount}
                          </td>
                          <td className="py-2 px-4">
                            {ok ? (
                              <span className="inline-flex items-center gap-1 text-[#16A34A] font-medium">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                {bn ? 'সঠিক আছে' : 'Synced'}
                              </span>
                            ) : !tab.exists ? (
                              <span className="inline-flex items-center gap-1 text-red-700 font-medium">
                                <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                {bn ? 'ট্যাব অনুপস্থিত' : 'Missing Tab'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[#D97706] font-medium">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                {bn
                                  ? `মিসিং কলাম: ${tab.missingColumns.join(', ')}`
                                  : `Missing: ${tab.missingColumns.join(', ')}`}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 9-Folder Drive Storage Audit Grid */}
          {storageAudit && (
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-[#0F1E36]">
                  <HardDrive className="w-3.5 h-3.5 text-[#D49B2A]" aria-hidden="true" />
                  <span>
                    {bn ? 'গুগল ড্রাইভ স্টোরেজ ফোল্ডার অডিট' : 'Google Drive Storage Folder Audit'}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-500">
                  Root: {storageAudit.rootName || 'WasiaWorld_Drive'} ·{' '}
                  {storageAudit.rootAccessible
                    ? bn
                      ? 'সচল'
                      : 'Accessible'
                    : bn
                    ? 'সেটআপ প্রয়োজন'
                    : 'Needs Repair'}
                </span>
              </div>

              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {storageAudit.buckets.map((bucket) => {
                  const healthy = bucket.accessible && (!bucket.isPublic || bucket.publicAccessOk);
                  return (
                    <div
                      key={bucket.key}
                      className="p-3 rounded-md border border-slate-200 bg-[#F8FAFC] flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#0F1E36] truncate flex items-center gap-1.5">
                          {bucket.isPublic ? (
                            <FolderCheck
                              className="w-3.5 h-3.5 text-[#D49B2A] shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <FolderLock
                              className="w-3.5 h-3.5 text-slate-500 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate">{bucket.label}</span>
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {bucket.isPublic
                            ? bn
                              ? 'পাবলিক ওয়েবসাইট মিডিয়া'
                              : 'Public Website Media'
                            : bn
                            ? 'প্রাইভেট অফিস ডকুমেন্ট'
                            : 'Private Office Vault'}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 inline-flex items-center gap-1 font-medium text-[11px] ${
                          healthy ? 'text-[#16A34A]' : 'text-red-700'
                        }`}
                      >
                        {healthy ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            {bn ? 'সচল' : 'OK'}
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                            {!bucket.accessible
                              ? bn
                                ? 'অনুপস্থিত'
                                : 'Missing'
                              : bn
                              ? 'শেয়ারিং বন্ধ'
                              : 'Not Public'}
                          </>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </motion.div>
      )}
    </section>
  );
}
