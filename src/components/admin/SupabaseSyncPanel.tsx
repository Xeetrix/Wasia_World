'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  CloudUpload,
  Database,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type { ConfirmDialogOptions } from '../ConfirmDialog';
import type { HybridBackendStatus } from '@/lib/dataStore';

interface SupabaseSyncPanelProps {
  token: string;
  lang?: 'en' | 'bn';
  onRequestConfirm: (opts: ConfirmDialogOptions) => Promise<boolean>;
}

export default function SupabaseSyncPanel({
  token,
  lang = 'en',
  onRequestConfirm,
}: SupabaseSyncPanelProps) {
  const bn = lang === 'bn';
  const [status, setStatus] = useState<HybridBackendStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/supabase-sync', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: HybridBackendStatus;
        error?: string;
      };
      if (json.ok && json.data) {
        setStatus(json.data);
      }
    } catch {
      // Silent refresh error; user can click Refresh
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleMigrateFromSheets = async () => {
    const confirmed = await onRequestConfirm({
      variant: 'confirm',
      title: bn
        ? 'Google Sheet থেকে সব ১৮টি ট্যাব Supabase-এ মাইগ্রেট করবেন?'
        : 'Migrate All 18 Tabs from Google Sheets to Supabase?',
      description: bn
        ? 'বর্তমান Google Sheet-এর সব ডাটা (Settings, Countries, Leads, Students, Partners, Payments, CMS, Staff, AI HQ ইত্যাদি) নিরাপদে Supabase PostgreSQL-এ কপি/আপডেট হবে। কোনো পুরনো শিট ডাটা মুছবে না।'
        : 'All 18 tabs from Google Sheets will be safely upserted into Supabase PostgreSQL. No Google Sheet records will be deleted.',
      confirmLabel: bn ? 'হ্যাঁ, মাইগ্রেশন শুরু করুন' : 'Start 1-Click Migration',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;

    setMigrating(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/supabase-sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'migrate_from_sheets' }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        data?: {
          result: { totalRows: number; perTable: Record<string, number> };
          status: HybridBackendStatus;
        };
      };
      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          type: 'err',
          text:
            json.error ||
            (bn
              ? 'Google Sheet থেকে Supabase মাইগ্রেশন ব্যর্থ হয়েছে।'
              : 'Migration from Google Sheets to Supabase failed.'),
        });
      } else {
        setStatus(json.data.status);
        setFeedback({
          type: 'ok',
          text: bn
            ? `মাইগ্রেশন সফল! মোট ${json.data.result.totalRows}টি রেকর্ড ১৮টি ট্যাব থেকে Supabase-এ সিঙ্ক হয়েছে।`
            : `Migration complete! Synced ${json.data.result.totalRows} records across all 18 tables into Supabase.`,
        });
      }
    } catch {
      setFeedback({
        type: 'err',
        text: bn
          ? 'মাইগ্রেশন রিকোয়েস্ট সম্পন্ন করা যায়নি।'
          : 'Could not complete migration request.',
      });
    } finally {
      setMigrating(false);
    }
  };

  const handleRetrySyncQueue = async () => {
    setRetrying(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/supabase-sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'retry_sync_queue' }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        data?: {
          result: { processed: number; synced: number; failed: number; remaining: number };
          status: HybridBackendStatus;
        };
      };
      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          type: 'err',
          text:
            json.error ||
            (bn ? 'ব্যাকআপ রিট্রাই সম্পন্ন হয়নি।' : 'Could not retry failed backup queue.'),
        });
      } else {
        setStatus(json.data.status);
        const r = json.data.result;
        setFeedback({
          type: r.failed > 0 ? 'err' : 'ok',
          text: bn
            ? `রিট্রাই সম্পন্ন: ${r.synced}টি সফল, ${r.failed}টি ব্যর্থ, বাকি ${r.remaining}টি।`
            : `Retry complete: ${r.synced} synced, ${r.failed} failed, ${r.remaining} remaining.`,
        });
      }
    } catch {
      setFeedback({
        type: 'err',
        text: bn
          ? 'সার্ভারের সাথে সংযোগ করা যায়নি।'
          : 'Could not reach server to retry sync queue.',
      });
    } finally {
      setRetrying(false);
    }
  };

  const totalSupabaseRows = Object.values(status?.tableCounts || {}).reduce(
    (sum, n) => sum + (Number(n) || 0),
    0
  );
  const queuePending =
    (status?.syncQueue.pendingCount || 0) + (status?.syncQueue.failedCount || 0);

  const modeLabel =
    status?.mode === 'supabase_hybrid'
      ? bn
        ? 'হাইব্রিড সক্রিয় (Supabase Primary + Sheet/Drive ব্যাকআপ)'
        : 'Hybrid Active (Supabase Primary + Sheet/Drive Backup)'
      : status?.mode === 'supabase_only'
      ? bn
        ? 'Supabase Primary সক্রিয় (Sheet ব্যাকআপ সংযুক্ত নয়)'
        : 'Supabase Primary Only (Sheet Backup Not Connected)'
      : status?.mode === 'apps_script'
      ? bn
        ? 'Google Apps Script মোড (Supabase Env যুক্ত করুন)'
        : 'Google Apps Script Mode (Add Supabase Env Vars)'
      : bn
      ? 'লোকাল স্টোর মোড'
      : 'Local Store Mode';

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-5 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4 text-[#D49B2A] shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#0F1E36]">
              {bn
                ? 'Supabase Primary ও Google Sheet/Drive অটো-ব্যাকআপ সিঙ্ক'
                : 'Supabase Primary & Google Sheet/Drive Auto-Backup Sync'}
            </h3>
          </div>
          <p className="text-[11px] text-slate-500">
            {bn
              ? 'সুপার ফাস্ট লোডিংয়ের জন্য Supabase PostgreSQL + CDN প্রাইমারি হিসেবে কাজ করবে এবং প্রতিটি আপডেট ব্যাকগ্রাউন্ডে Google Sheet ও Drive-এ অটো-ব্যাকআপ হবে।'
              : 'Supabase PostgreSQL & CDN serves ultra-fast reads/writes while every mutation mirrors automatically in the background to Google Sheets & Drive.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadStatus()}
            disabled={loading || migrating || retrying}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-slate-700 bg-[#F8FAFC] hover:bg-slate-100 border border-slate-300 rounded-md cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            {bn ? 'রিফ্রেশ' : 'Refresh'}
          </button>

          <button
            type="button"
            onClick={() => void handleMigrateFromSheets()}
            disabled={
              migrating ||
              retrying ||
              !status?.supabaseConfigured ||
              !status?.appsScriptConnected
            }
            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 font-semibold text-[#091324] bg-[#D49B2A] hover:bg-[#BC8720] rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
            {migrating
              ? bn
                ? 'মাইগ্রেট হচ্ছে...'
                : 'Migrating...'
              : bn
              ? 'Google Sheet → Supabase ১-ক্লিক মাইগ্রেশন'
              : '1-Click Migrate Sheets → Supabase'}
          </button>

          <button
            type="button"
            onClick={() => void handleRetrySyncQueue()}
            disabled={
              retrying ||
              migrating ||
              !status?.supabaseConfigured ||
              !status?.appsScriptConnected ||
              queuePending === 0
            }
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold text-[#0F1E36] bg-white hover:bg-[#F3E5C2]/35 border border-[#0F1E36]/25 rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
            {retrying
              ? bn
                ? 'রিট্রাই হচ্ছে...'
                : 'Retrying...'
              : bn
              ? `ব্যর্থ সিঙ্ক রিট্রাই (${queuePending})`
              : `Retry Failed Sync (${queuePending})`}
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

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-md">
          <p className="text-[11px] text-slate-500">
            {bn ? 'বর্তমান ডাটাবেজ আর্কিটেকচার' : 'Active Backend Mode'}
          </p>
          <p className="mt-1 font-semibold text-[#0F1E36] flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-[#D49B2A] shrink-0" aria-hidden="true" />
            <span>{modeLabel}</span>
          </p>
        </div>

        <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-md">
          <p className="text-[11px] text-slate-500">
            {bn ? 'Supabase মোট রেকর্ড (১৮ ট্যাব)' : 'Supabase Total Records (18 Tables)'}
          </p>
          <p className="mt-1 font-mono tabular-nums text-base font-semibold text-[#0F1E36]">
            {status?.supabaseConfigured ? totalSupabaseRows.toLocaleString() : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {status?.supabaseConfigured
              ? bn
                ? 'PostgreSQL + Public CDN সক্রিয়'
                : 'PostgreSQL + Public CDN Active'
              : bn
              ? 'Supabase Env ভ্যারিয়েবল যুক্ত করা হয়নি'
              : 'Supabase env vars not set yet'}
          </p>
        </div>

        <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-md">
          <p className="text-[11px] text-slate-500">
            {bn ? 'Google Sheet/Drive ব্যাকআপ কিউ' : 'Sheet/Drive Backup Queue'}
          </p>
          <p
            className={`mt-1 font-mono tabular-nums text-base font-semibold ${
              queuePending > 0 ? 'text-[#D97706]' : 'text-[#16A34A]'
            }`}
          >
            {status?.supabaseConfigured
              ? queuePending === 0
                ? bn
                  ? '০ পেন্ডিং (সব সিঙ্কড)'
                  : '0 Pending (All Synced)'
                : bn
                ? `${queuePending}টি রিট্রাই অপেক্ষমাণ`
                : `${queuePending} Pending Retry`
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {status?.supabaseConfigured
              ? bn
                ? `সফল রিট্রাই: ${status.syncQueue.syncedCount}`
                : `Completed retries: ${status.syncQueue.syncedCount}`
              : bn
              ? 'Supabase চালু হলে অটো-কিউ সক্রিয় হবে'
              : 'Auto-queue activates once Supabase is connected'}
          </p>
        </div>
      </div>

      {status?.supabaseConfigured && status.syncQueue.recentFailed.length > 0 && (
        <div className="border border-amber-200 bg-amber-50/40 rounded-md overflow-hidden">
          <div className="px-3.5 py-2 bg-amber-50 border-b border-amber-200 font-semibold text-amber-900">
            {bn
              ? 'অপেক্ষমাণ / ব্যর্থ ব্যাকআপ সিঙ্ক আইটেম'
              : 'Pending / Failed Backup Sync Items'}
          </div>
          <div className="divide-y divide-amber-100 max-h-44 overflow-y-auto">
            {status.syncQueue.recentFailed.map((item) => (
              <div
                key={item.id}
                className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
              >
                <div>
                  <span className="font-mono font-semibold text-[#0F1E36]">
                    [{item.target_type}] {item.action}
                  </span>{' '}
                  {item.tab_name && <span className="text-slate-600">({item.tab_name})</span>}
                  {item.last_error && (
                    <p className="text-red-700 mt-0.5 line-clamp-1">{item.last_error}</p>
                  )}
                </div>
                <span className="font-mono text-slate-500">
                  retries: {item.retry_count}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
