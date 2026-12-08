'use client';

import { FormEvent, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Megaphone,
  PhoneCall,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import type { AiTaskRecord, CountryProgram, Lead, StudentFile } from '@/lib/types';
import { sanitizeExternalUrl } from '@/lib/security';

export interface MetaIntegrationStatusInfo {
  facebookConfigured: boolean;
  instagramConfigured: boolean;
  webhookConfigured: boolean;
}

export interface MetaPublishResultItem {
  platform: 'Facebook' | 'Instagram';
  ok: boolean;
  externalPostId?: string;
  publishedLink?: string;
  message: string;
}

export interface SocialMetaBundleShape {
  pipeline?: string;
  source?: 'manual' | 'daily_auto' | 'weekly_batch';
  content_category?: string;
  suggested_schedule_at?: string;
  batch_day?: number;
  batch_id?: string;
  topic?: string;
  country?: string;
  visaType?: string;
  facebook_caption?: string;
  instagram_caption?: string;
  visual_design_brief?: string;
  video_reels_brief?: string;
  meta_publish_log?: Array<{
    publishedAt: string;
    mode: 'publish_now' | 'schedule';
    platforms: ('Facebook' | 'Instagram')[];
    results: MetaPublishResultItem[];
  }>;
}

const SOCIAL_PUBLISHABLE_AGENTS = new Set([
  'social_media_manager',
  'writer',
  'content_planner',
  'researcher',
  'designer',
  'video_editor_main',
]);

export function isSocialPublishableTask(task: AiTaskRecord): boolean {
  if (SOCIAL_PUBLISHABLE_AGENTS.has(task.assigned_agent)) return true;
  if (
    task.department === 'sales_marketing' &&
    (task.input_summary.includes('Social Factory') ||
      task.input_summary.includes('Daily Auto Social') ||
      task.input_summary.includes('Weekly Batch'))
  ) {
    return true;
  }
  return task.output_json.includes('"social_content_factory"');
}

export function extractSocialCaptionAndLog(task: AiTaskRecord): {
  caption: string;
  publishLogs: NonNullable<SocialMetaBundleShape['meta_publish_log']>;
  suggestedScheduleAt: string;
  contentCategory: string;
  source: SocialMetaBundleShape['source'];
  batchDay?: number;
  visualDesignBrief: string;
  videoReelsBrief: string;
} {
  try {
    const obj = JSON.parse(task.output_json || '{}') as {
      deliverable_text?: string;
      executive_summary?: string;
      meta_bundle?: SocialMetaBundleShape;
    };
    const bundle = obj.meta_bundle;
    const caption =
      bundle?.facebook_caption || obj.deliverable_text || obj.executive_summary || '';
    const publishLogs = Array.isArray(bundle?.meta_publish_log)
      ? bundle!.meta_publish_log!
      : [];
    return {
      caption,
      publishLogs,
      suggestedScheduleAt: String(bundle?.suggested_schedule_at || '').slice(0, 16),
      contentCategory: String(bundle?.content_category || ''),
      source: bundle?.source,
      batchDay: bundle?.batch_day,
      visualDesignBrief: String(bundle?.visual_design_brief || ''),
      videoReelsBrief: String(bundle?.video_reels_brief || ''),
    };
  } catch {
    return {
      caption: '',
      publishLogs: [],
      suggestedScheduleAt: '',
      contentCategory: '',
      source: undefined,
      batchDay: undefined,
      visualDesignBrief: '',
      videoReelsBrief: '',
    };
  }
}

interface MetaSocialPublishBoxProps {
  task: AiTaskRecord;
  metaStatus: MetaIntegrationStatusInfo;
  onPostAction: <T>(
    action: string,
    payload: Record<string, unknown>
  ) => Promise<{ ok: boolean; error?: string } & T>;
  onPublished: (updatedTask?: AiTaskRecord) => Promise<void>;
  onToast: (type: 'ok' | 'err', text: string) => void;
  defaultOpen?: boolean;
  initialMode?: 'publish_now' | 'schedule';
}

export function MetaSocialPublishBox({
  task,
  metaStatus,
  onPostAction,
  onPublished,
  onToast,
  defaultOpen = false,
  initialMode,
}: MetaSocialPublishBoxProps) {
  const { caption: initialCaption, publishLogs, suggestedScheduleAt } =
    extractSocialCaptionAndLog(task);
  const [open, setOpen] = useState(defaultOpen);
  const [fbChecked, setFbChecked] = useState(true);
  const [igChecked, setIgChecked] = useState(false);
  const [mode, setMode] = useState<'publish_now' | 'schedule'>(
    initialMode || (suggestedScheduleAt ? 'schedule' : 'publish_now')
  );
  const [scheduledAt, setScheduledAt] = useState(suggestedScheduleAt);
  const [imageUrl, setImageUrl] = useState('');
  const [caption, setCaption] = useState(initialCaption);
  const [submitting, setSubmitting] = useState(false);
  const [lastResults, setLastResults] = useState<MetaPublishResultItem[] | null>(null);

  const latestLog = publishLogs[0];
  const latestSucceeded = Boolean(latestLog?.results?.some((r) => r.ok));

  const openInMode = (nextMode: 'publish_now' | 'schedule') => {
    setMode(nextMode);
    if (nextMode === 'schedule' && !scheduledAt && suggestedScheduleAt) {
      setScheduledAt(suggestedScheduleAt);
    }
    setOpen(true);
  };

  const handlePublish = async (e: FormEvent) => {
    e.preventDefault();
    const platforms: ('Facebook' | 'Instagram')[] = [];
    if (fbChecked) platforms.push('Facebook');
    if (igChecked) platforms.push('Instagram');
    if (platforms.length === 0) {
      onToast('err', 'অন্তত একটি প্ল্যাটফর্ম (Facebook বা Instagram) নির্বাচন করুন।');
      return;
    }
    if (mode === 'schedule' && !scheduledAt) {
      onToast('err', 'শিডিউল পোস্টের জন্য তারিখ ও সময় দিন।');
      return;
    }
    if (igChecked && !imageUrl.trim()) {
      onToast('err', 'Instagram-এ প্রকাশ করতে একটি পাবলিক Image URL দিতে হবে।');
      return;
    }

    setSubmitting(true);
    try {
      const res = await onPostAction<{
        results?: MetaPublishResultItem[];
        task?: AiTaskRecord;
      }>('publish_social_to_meta', {
        taskId: task.id,
        id: task.id,
        platforms,
        mode,
        scheduledAt: mode === 'schedule' ? scheduledAt : undefined,
        imageUrl: imageUrl.trim() || undefined,
        customCaption: caption.trim() || undefined,
      });

      if (res.results) {
        setLastResults(res.results);
      }

      if (!res.ok) {
        onToast('err', res.error || 'Meta পাবলিশিং ব্যর্থ হয়েছে।');
      } else {
        onToast(
          'ok',
          mode === 'schedule'
            ? `Meta (${platforms.join(', ')})-এ পোস্ট শিডিউল সম্পন্ন ও Marketing শিটে লগ হয়েছে।`
            : `Meta (${platforms.join(', ')})-এ পোস্ট প্রকাশিত ও Marketing শিটে লগ হয়েছে।`
        );
      }
      await onPublished(res.task);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <Megaphone className="w-3.5 h-3.5 text-[#D49B2A]" />
          <span className="font-semibold text-[#0F1E36]">Meta সরাসরি প্রকাশ / শিডিউল</span>
          <span className="text-slate-400" aria-hidden="true">
            ·
          </span>
          <span className="text-[11px] text-slate-500">
            Facebook: {metaStatus.facebookConfigured ? 'কানেক্টেড' : 'টোকেন নেই'} · Instagram:{' '}
            {metaStatus.instagramConfigured ? 'কানেক্টেড' : 'টোকেন নেই'}
          </span>
          {latestLog ? (
            <>
              <span className="text-slate-400" aria-hidden="true">
                ·
              </span>
              <span
                className={`text-[11px] font-medium ${
                  latestSucceeded ? 'text-[#16A34A]' : 'text-red-700'
                }`}
              >
                {latestSucceeded
                  ? latestLog.mode === 'schedule'
                    ? 'Meta-তে Scheduled'
                    : 'Meta-তে Published'
                  : 'সর্বশেষ চেষ্টা ব্যর্থ'}
              </span>
            </>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => openInMode('publish_now')}
            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              open && mode === 'publish_now'
                ? 'bg-[#D49B2A] text-[#091324]'
                : 'bg-[#0F1E36] hover:bg-[#193052] text-[#F3E5C2]'
            }`}
          >
            <Send className="w-3 h-3" />
            <span>Publish Now to Meta</span>
          </button>
          <button
            type="button"
            onClick={() => openInMode('schedule')}
            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              open && mode === 'schedule'
                ? 'border-[#0F1E36] bg-[#F8FAFC] text-[#0F1E36]'
                : 'border-slate-300 bg-white hover:border-[#0F1E36] text-[#0F1E36]'
            }`}
          >
            <CalendarClock className="w-3 h-3" />
            <span>Schedule Date &amp; Time</span>
          </button>
          {open ? (
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-2 py-1.5 text-[11px] text-slate-500 hover:text-[#0F1E36] cursor-pointer"
            >
              বন্ধ
            </button>
          ) : null}
        </div>
      </div>

      {open ? (
        <form onSubmit={handlePublish} className="space-y-3 pt-3 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5 font-medium text-[#0F1E36] cursor-pointer">
              <input
                type="checkbox"
                checked={fbChecked}
                onChange={(e) => setFbChecked(e.target.checked)}
                className="h-4 w-4 accent-[#D49B2A]"
              />
              <span>Facebook Page</span>
            </label>
            <label className="inline-flex items-center gap-1.5 font-medium text-[#0F1E36] cursor-pointer">
              <input
                type="checkbox"
                checked={igChecked}
                onChange={(e) => setIgChecked(e.target.checked)}
                className="h-4 w-4 accent-[#D49B2A]"
              />
              <span>Instagram Business</span>
            </label>

            <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-[#F8FAFC] p-0.5 ml-auto">
              <button
                type="button"
                onClick={() => setMode('publish_now')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                  mode === 'publish_now' ? 'bg-[#0F1E36] text-[#F3E5C2]' : 'text-slate-600'
                }`}
              >
                Publish Now
              </button>
              <button
                type="button"
                onClick={() => setMode('schedule')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                  mode === 'schedule' ? 'bg-[#0F1E36] text-[#F3E5C2]' : 'text-slate-600'
                }`}
              >
                Schedule Date &amp; Time
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#0F1E36]">
                পোস্টার / ছবি URL {igChecked ? '(Instagram-এ আবশ্যক)' : '(ঐচ্ছিক)'}
              </label>
              <input
                type="url"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://..."
                className="min-h-[36px] w-full rounded-md border border-slate-300 bg-[#F8FAFC] px-2.5 text-xs text-[#0F1E36] focus:border-[#D49B2A] focus:bg-white focus:outline-none"
              />
            </div>

            {mode === 'schedule' ? (
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#0F1E36]">
                  শিডিউল তারিখ ও সময় *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="min-h-[36px] w-full rounded-md border border-slate-300 bg-[#F8FAFC] px-2.5 font-mono text-xs text-[#0F1E36] focus:border-[#D49B2A] focus:bg-white focus:outline-none"
                />
              </div>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[#0F1E36]">
              চূড়ান্ত ক্যাপশন (প্রয়োজনে সম্পাদনা করুন)
            </label>
            <textarea
              rows={4}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-[#F8FAFC] p-2.5 text-xs text-[#0F1E36] focus:border-[#D49B2A] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">
              পোস্ট করার সাথে সাথে Marketing শিটেও স্বয়ংক্রিয়ভাবে রেকর্ড সংরক্ষিত হবে।
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[#D49B2A] hover:bg-[#BC8720] disabled:opacity-60 px-4 py-1.5 text-xs font-semibold text-[#091324] cursor-pointer"
            >
              {submitting ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : mode === 'schedule' ? (
                <CalendarClock className="w-3.5 h-3.5" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>
                {submitting
                  ? 'Meta-তে পাঠানো হচ্ছে...'
                  : mode === 'schedule'
                  ? 'Meta-তে শিডিউল করুন'
                  : 'এখনই Meta-তে প্রকাশ করুন'}
              </span>
            </button>
          </div>
        </form>
      ) : null}

      {lastResults && lastResults.length > 0 ? (
        <div className="pt-2 border-t border-slate-100 space-y-1 text-xs">
          {lastResults.map((r, i) => {
            const safeLink = sanitizeExternalUrl(r.publishedLink || '');
            return (
              <div key={i} className="flex items-center justify-between gap-2">
                <span className={r.ok ? 'text-[#16A34A] font-medium' : 'text-red-700 font-medium'}>
                  {r.platform}: {r.message}
                </span>
                {safeLink ? (
                  <a
                    href={safeLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#0F1E36] underline"
                  >
                    <span>পোস্ট দেখুন</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {publishLogs.length > 0 && !lastResults ? (
        <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 space-y-1">
          <p className="font-semibold text-[#0F1E36]">সাম্প্রতিক Meta পাবলিশ লগ:</p>
          {publishLogs.slice(0, 2).map((log, i) => (
            <p key={i} className="font-mono">
              {log.publishedAt.replace('T', ' ').slice(0, 16)} · {log.platforms.join(', ')} (
              {log.mode}) — {log.results.map((r) => `${r.platform}:${r.ok ? 'OK' : 'ERR'}`).join(', ')}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

interface AiTeamPipelinesPanelProps {
  countries: CountryProgram[];
  leads: Lead[];
  students: StudentFile[];
  metaStatus: MetaIntegrationStatusInfo;
  autoTriageEnabled: boolean;
  autoTriageEnvForced: boolean;
  unsyncedCallingLeadsCount: number;
  canRun: boolean;
  canCalling: boolean;
  canToggleTriage: boolean;
  onPostAction: <T>(
    action: string,
    payload: Record<string, unknown>
  ) => Promise<{ ok: boolean; error?: string } & T>;
  onRefreshWorkspace: () => Promise<void>;
  onOpenTaskResult: (task: AiTaskRecord) => void;
  onNavigateSubView: (view: 'tasks' | 'calling' | 'runner') => void;
  onToast: (type: 'ok' | 'err', text: string) => void;
}

export function AiTeamPipelinesPanel({
  countries,
  leads,
  students,
  metaStatus,
  autoTriageEnabled,
  autoTriageEnvForced,
  unsyncedCallingLeadsCount,
  canRun,
  canCalling,
  canToggleTriage,
  onPostAction,
  onRefreshWorkspace,
  onOpenTaskResult,
  onNavigateSubView,
  onToast,
}: AiTeamPipelinesPanelProps) {
  // Pipeline A state
  const [socialTopic, setSocialTopic] = useState('');
  const [socialCountry, setSocialCountry] = useState('');
  const [socialVisaType, setSocialVisaType] = useState('Work Visa');
  const [runningSocial, setRunningSocial] = useState(false);

  // Pipeline B state
  const [callingBatchLimit, setCallingBatchLimit] = useState(5);
  const [runningCallingSync, setRunningCallingSync] = useState(false);
  const [lastSyncedSummary, setLastSyncedSummary] = useState<string>('');

  // Pipeline C state
  const [auditTarget, setAuditTarget] = useState('');
  const [auditPassportExpiry, setAuditPassportExpiry] = useState('');
  const [auditNotes, setAuditNotes] = useState('');
  const [runningAudit, setRunningAudit] = useState(false);
  const [lastPassportAlert, setLastPassportAlert] = useState<string>('');

  // Pipeline D state
  const [togglingTriage, setTogglingTriage] = useState(false);
  const [triageLeadId, setTriageLeadId] = useState('');
  const [runningManualTriage, setRunningManualTriage] = useState(false);

  const handleRunSocialFactory = async (e: FormEvent) => {
    e.preventDefault();
    if (!canRun || !socialTopic.trim()) return;
    setRunningSocial(true);
    try {
      const res = await onPostAction<{ task?: AiTaskRecord }>('pipeline_social_factory', {
        topic: socialTopic.trim(),
        country: socialCountry.trim(),
        visaType: socialVisaType,
      });
      if (!res.ok) {
        onToast('err', res.error || 'সোশ্যাল কনটেন্ট ফ্যাক্টরি রান ব্যর্থ হয়েছে।');
        return;
      }
      setSocialTopic('');
      onToast(
        'ok',
        '৫-এজেন্ট সোশ্যাল কনটেন্ট প্যাকেজ তৈরি হয়েছে। অনুমোদনের পর সরাসরি Meta-তে পোস্ট করা যাবে।'
      );
      await onRefreshWorkspace();
      if (res.task) onOpenTaskResult(res.task);
    } finally {
      setRunningSocial(false);
    }
  };

  const handleRunCallingSync = async () => {
    if (!canRun || !canCalling) return;
    setRunningCallingSync(true);
    setLastSyncedSummary('');
    try {
      const res = await onPostAction<{
        syncedItems?: Array<{ client_name: string; assigned_human_agent: string }>;
        skippedReason?: string;
      }>('pipeline_crm_calling_sync', { maxLeads: callingBatchLimit });
      if (!res.ok) {
        onToast('err', res.error || 'CRM লিড কলিং কিউ সিঙ্ক ব্যর্থ হয়েছে।');
        return;
      }
      const count = res.syncedItems?.length || 0;
      if (count === 0) {
        setLastSyncedSummary(res.skippedReason || 'নতুন কোনো আন-অ্যাসাইনড লিড পাওয়া যায়নি।');
        onToast('ok', res.skippedReason || 'সব সক্রিয় লিড ইতিমধ্যে কলিং কিউ-তে রয়েছে।');
      } else {
        setLastSyncedSummary(
          `${count}টি লিড সফলভাবে Human Calling Agent 1-3 এর মধ্যে বণ্টন ও স্ক্রিপ্ট তৈরি হয়েছে।`
        );
        onToast('ok', `${count}টি নতুন CRM লিড কলিং কিউ-তে সিঙ্ক ও স্ক্রিপ্ট তৈরি হয়েছে।`);
      }
      await onRefreshWorkspace();
    } finally {
      setRunningCallingSync(false);
    }
  };

  const handleRunVisaAudit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canRun || !auditTarget) {
      onToast('err', 'অডিট চালানোর জন্য একটি ভিসা ফাইল অথবা CRM লিড নির্বাচন করুন।');
      return;
    }
    const [kind, id] = auditTarget.split(':');
    setRunningAudit(true);
    setLastPassportAlert('');
    try {
      const res = await onPostAction<{
        task?: AiTaskRecord;
        passportAudit?: { status: string; summaryBn: string };
        regionSubRole?: string;
      }>('pipeline_visa_audit', {
        studentId: kind === 'student' ? id : undefined,
        leadId: kind === 'lead' ? id : undefined,
        passportExpiryOverride: auditPassportExpiry || undefined,
        extraAuditNotes: auditNotes.trim() || undefined,
      });
      if (!res.ok) {
        onToast('err', res.error || 'ভিসা ফাইল অডিট ব্যর্থ হয়েছে।');
        return;
      }
      if (res.passportAudit?.summaryBn) {
        setLastPassportAlert(res.passportAudit.summaryBn);
      }
      onToast(
        'ok',
        '৩-এজেন্ট ভিসা ও ফ্রড/কমপ্লায়েন্স অডিট সম্পন্ন হয়েছে (অ্যাডমিন অ্যাপ্রুভালের জন্য পেন্ডিং)।'
      );
      await onRefreshWorkspace();
      if (res.task) onOpenTaskResult(res.task);
    } finally {
      setRunningAudit(false);
    }
  };

  const handleToggleAutoTriage = async () => {
    if (!canToggleTriage) return;
    setTogglingTriage(true);
    try {
      const nextValue = !autoTriageEnabled;
      const res = await onPostAction<{ autoTriageEnabled?: boolean }>('toggle_auto_triage', {
        enabled: nextValue,
      });
      if (!res.ok) {
        onToast('err', res.error || 'অটো-ট্রায়াজ টগল আপডেট ব্যর্থ হয়েছে।');
        return;
      }
      onToast(
        'ok',
        nextValue
          ? 'নতুন লিড অটো-ট্রায়াজ (Main Receptionist AI) চালু করা হয়েছে।'
          : 'নতুন লিড অটো-ট্রায়াজ বন্ধ করা হয়েছে।'
      );
      await onRefreshWorkspace();
    } finally {
      setTogglingTriage(false);
    }
  };

  const handleRunManualTriage = async () => {
    if (!canRun || !triageLeadId) {
      onToast('err', 'ট্রায়াজ চালানোর জন্য একটি CRM লিড নির্বাচন করুন।');
      return;
    }
    setRunningManualTriage(true);
    try {
      const res = await onPostAction<{ task?: AiTaskRecord }>('pipeline_lead_triage', {
        leadId: triageLeadId,
      });
      if (!res.ok) {
        onToast('err', res.error || 'লিড ট্রায়াজ রান ব্যর্থ হয়েছে।');
        return;
      }
      onToast('ok', 'Main Receptionist AI লিড ট্রায়াজ সম্পন্ন হয়েছে এবং CRM নোটে যুক্ত হয়েছে।');
      await onRefreshWorkspace();
      if (res.task) onOpenTaskResult(res.task);
    } finally {
      setRunningManualTriage(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Summary Header */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="font-serif text-lg font-semibold text-[#0F1E36]">
            লাইভ মাল্টি-এজেন্ট অটোমেশন পাইপলাইন (৪টি এন্ড-টু-এন্ড ওয়ার্কফ্লো)
          </h3>
          <p className="mt-1 text-xs text-slate-600">
            প্রতিটি পাইপলাইন Wasia World-এর আসল Google Sheets CRM, Visa Files, Payments ও Meta Hub ডেটার সাথে সরাসরি যুক্ত।
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-600 shrink-0">
          <span className="font-mono tabular-nums">
            অ্যাক্টিভ ফাইল: <strong className="text-[#0F1E36]">{students.length}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            CRM লিড: <strong className="text-[#0F1E36]">{leads.length}</strong>
          </span>
        </div>
      </section>

      {/* 2x2 Grid of the 4 Operational Pipelines */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* PIPELINE A: Social Media Content Factory */}
        <form
          onSubmit={handleRunSocialFactory}
          className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-col justify-between space-y-4"
        >
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200">
              <div>
                <p className="font-mono text-[11px] font-semibold text-[#9A6D14]">
                  PIPELINE A · SALES & MARKETING
                </p>
                <h4 className="mt-0.5 font-serif text-base font-semibold text-[#0F1E36]">
                  সোশ্যাল কনটেন্ট ফ্যাক্টরি → Meta অটো-পাবলিশ
                </h4>
              </div>
              <Megaphone className="w-5 h-5 text-[#D49B2A] shrink-0" />
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Researcher → Content Planner → Writer → Designer & Video Editor (Reels/Long/Subtitle) চেইন চালিয়ে Facebook ও Instagram ক্যাপশন তৈরি করে। অ্যাপ্রুভ হলেই এক ক্লিকে Meta-তে পোস্ট বা শিডিউল করা যায়।
            </p>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#0F1E36]">
                  পোস্ট / ক্যাম্পেইন বিষয় (Topic) *
                </label>
                <input
                  required
                  value={socialTopic}
                  onChange={(e) => setSocialTopic(e.target.value)}
                  placeholder="যেমন: ২০২৬ ইউরোপ ওয়ার্ক পারমিট ভিসার সঠিক ধাপ ও প্রতারণা থেকে সাবধানতা"
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-[#F8FAFC] px-3 text-xs text-[#0F1E36] focus:border-[#D49B2A] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0F1E36]">
                    লক্ষ্য দেশ / অঞ্চল
                  </label>
                  <input
                    list="pipeline-social-countries"
                    value={socialCountry}
                    onChange={(e) => setSocialCountry(e.target.value)}
                    placeholder="যেমন: Germany, Europe, UAE"
                    className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-[#F8FAFC] px-3 text-xs text-[#0F1E36]"
                  />
                  <datalist id="pipeline-social-countries">
                    {countries.map((c) => (
                      <option key={c.slug} value={c.name_en} />
                    ))}
                    <option value="Europe" />
                    <option value="Gulf" />
                    <option value="Canada" />
                    <option value="UK" />
                  </datalist>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0F1E36]">
                    ভিসার ধরন
                  </label>
                  <select
                    value={socialVisaType}
                    onChange={(e) => setSocialVisaType(e.target.value)}
                    className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-[#F8FAFC] px-3 text-xs text-[#0F1E36]"
                  >
                    <option value="Work Visa">Work Visa</option>
                    <option value="Student Visa">Student Visa</option>
                    <option value="Tourist Visa">Tourist Visa</option>
                    <option value="Business Visa">Business Visa</option>
                    <option value="All Visas">All Visas</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              Meta: FB {metaStatus.facebookConfigured ? '✓' : '—'} · IG{' '}
              {metaStatus.instagramConfigured ? '✓' : '—'}
            </span>
            <button
              type="submit"
              disabled={!canRun || runningSocial}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#D49B2A] hover:bg-[#BC8720] disabled:opacity-60 px-4 py-2 text-xs font-semibold text-[#091324] cursor-pointer"
            >
              {runningSocial ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>
                {runningSocial ? '৫টি এজেন্ট কনটেন্ট তৈরি করছে...' : 'কনটেন্ট ফ্যাক্টরি চালান'}
              </span>
            </button>
          </div>
        </form>

        {/* PIPELINE B: CRM Lead -> Calling Queue Auto-Sync */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200">
              <div>
                <p className="font-mono text-[11px] font-semibold text-[#9A6D14]">
                  PIPELINE B · CALLING TEAM & SALES CLOSER
                </p>
                <h4 className="mt-0.5 font-serif text-base font-semibold text-[#0F1E36]">
                  CRM লিড → কলিং কিউ অটো-সিঙ্ক ও ক্লোজার হ্যান্ডওভার
                </h4>
              </div>
              <PhoneCall className="w-5 h-5 text-[#D49B2A] shrink-0" />
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              CRM Leads শিটের নতুন/আন-অ্যাসাইনড লিডগুলোকে লোড-ব্যালেন্স করে Human Calling Agent 1, 2 ও 3-এর মধ্যে বণ্টন করে এবং প্রতিটি লিডের জন্য কাস্টম বাংলা কলিং স্ক্রিপ্ট জেনারেট করে। কলিং কিউ-তে &ldquo;আগ্রহী&rdquo; মার্ক করা লিডগুলোকে এক ক্লিকে Sales Closer AI-তে হ্যান্ডওভার করা যাবে।
            </p>

            <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5">
              <div>
                <p className="text-[11px] text-slate-500">সিঙ্কযোগ্য নতুন CRM লিড</p>
                <p className="mt-1 font-mono text-xl font-semibold text-[#0F1E36] tabular-nums">
                  {unsyncedCallingLeadsCount}
                </p>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  এক ক্লিকে ব্যাচ লিমিট (সর্বোচ্চ ৫)
                </label>
                <select
                  value={callingBatchLimit}
                  onChange={(e) => setCallingBatchLimit(Number(e.target.value))}
                  className="min-h-[34px] w-full rounded-md border border-slate-300 bg-white px-2.5 font-mono text-xs text-[#0F1E36]"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      সর্বোচ্চ {n}টি লিড
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {lastSyncedSummary ? (
              <p className="text-xs text-[#16A34A] font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{lastSyncedSummary}</span>
              </p>
            ) : null}
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onNavigateSubView('calling')}
              className="inline-flex min-h-[38px] items-center gap-1 text-xs font-semibold text-[#0F1E36] hover:text-[#9A6D14] cursor-pointer"
            >
              <span>কলিং কিউ দেখুন</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRun || !canCalling || runningCallingSync}
              onClick={() => void handleRunCallingSync()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F1E36] hover:bg-[#193052] disabled:opacity-60 px-4 py-2 text-xs font-semibold text-[#F3E5C2] cursor-pointer"
            >
              {runningCallingSync ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserCheck className="w-3.5 h-3.5" />
              )}
              <span>
                {runningCallingSync
                  ? 'লিড সিঙ্ক ও স্ক্রিপ্ট তৈরি হচ্ছে...'
                  : `নতুন ${callingBatchLimit}টি লিড সিঙ্ক করুন`}
              </span>
            </button>
          </div>
        </section>

        {/* PIPELINE C: Visa File Audit & Fraud/Compliance Screening */}
        <form
          onSubmit={handleRunVisaAudit}
          className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-col justify-between space-y-4"
        >
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200">
              <div>
                <p className="font-mono text-[11px] font-semibold text-[#9A6D14]">
                  PIPELINE C · DOCUMENTATION & COMPLIANCE
                </p>
                <h4 className="mt-0.5 font-serif text-base font-semibold text-[#0F1E36]">
                  ভিসা ফাইল অডিট ও ফ্রড/কমপ্লায়েন্স স্ক্রিনিং
                </h4>
              </div>
              <ShieldCheck className="w-5 h-5 text-[#D49B2A] shrink-0" />
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              নির্বাচিত ক্লায়েন্টের আসল ফাইল/ডকুমেন্ট ডেটা নিয়ে Visa Counselor → আঞ্চলিক Country Expert → Legal & Compliance Agent (Pro) একসাথে অডিট চালায়। পাসপোর্ট মেয়াদ ৬ মাসের কম কি না এবং নকল কাগজ/রিজেকশন ঝুঁকি যাচাই করে অ্যাপ্রুভালের জন্য জমা দেয়।
            </p>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#0F1E36]">
                  ক্লায়েন্ট ভিসা ফাইল অথবা CRM লিড নির্বাচন করুন *
                </label>
                <select
                  required
                  value={auditTarget}
                  onChange={(e) => setAuditTarget(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-[#F8FAFC] px-3 text-xs text-[#0F1E36] focus:border-[#D49B2A] focus:bg-white focus:outline-none"
                >
                  <option value="">— ফাইল বা লিড বাছুন —</option>
                  {students.length > 0 ? (
                    <optgroup label={`অ্যাক্টিভ ভিসা ফাইল (${students.length})`}>
                      {students.slice(0, 60).map((s) => (
                        <option key={s.student_id} value={`student:${s.student_id}`}>
                          {s.student_id} · {s.full_name} ({s.target_country} · {s.visa_type})
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {leads.length > 0 ? (
                    <optgroup label={`CRM লিডসমূহ (${leads.length})`}>
                      {leads.slice(0, 60).map((l) => (
                        <option key={l.lead_id} value={`lead:${l.lead_id}`}>
                          {l.lead_id} · {l.full_name} ({l.target_country} · {l.visa_category})
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0F1E36]">
                    পাসপোর্ট মেয়াদ উত্তীর্ণের তারিখ (ঐচ্ছিক)
                  </label>
                  <input
                    type="date"
                    value={auditPassportExpiry}
                    onChange={(e) => setAuditPassportExpiry(e.target.value)}
                    className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-[#F8FAFC] px-3 font-mono text-xs text-[#0F1E36]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0F1E36]">
                    অতিরিক্ত পর্যবেক্ষণ / নোট
                  </label>
                  <input
                    value={auditNotes}
                    onChange={(e) => setAuditNotes(e.target.value)}
                    placeholder="যেমন: ব্যাংক স্টেটমেন্ট ৩ মাসের..."
                    className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-[#F8FAFC] px-3 text-xs text-[#0F1E36]"
                  />
                </div>
              </div>

              {lastPassportAlert ? (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  {lastPassportAlert}
                </p>
              ) : null}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#9A6D14] font-medium">
              আউটপুট অ্যাডমিন অ্যাপ্রুভাল সাপেক্ষ
            </span>
            <button
              type="submit"
              disabled={!canRun || runningAudit}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#D49B2A] hover:bg-[#BC8720] disabled:opacity-60 px-4 py-2 text-xs font-semibold text-[#091324] cursor-pointer"
            >
              {runningAudit ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              <span>{runningAudit ? '৩-এজেন্ট অডিট চলছে...' : 'ভিসা ও ফ্রড অডিট চালান'}</span>
            </button>
          </div>
        </form>

        {/* PIPELINE D: Front Desk & Auto-Triage */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200">
              <div>
                <p className="font-mono text-[11px] font-semibold text-[#9A6D14]">
                  PIPELINE D · FRONT DESK AUTO-TRIAGE
                </p>
                <h4 className="mt-0.5 font-serif text-base font-semibold text-[#0F1E36]">
                  নতুন লিড অটো-ট্রায়াজ (Main Receptionist AI)
                </h4>
              </div>
              <Sparkles className="w-5 h-5 text-[#D49B2A] shrink-0" />
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              ওয়েবসাইট অ্যাসেসমেন্ট ফর্ম বা Meta Lead Ads ওয়েবহুক থেকে নতুন লিড এলেই ব্যাকগ্রাউন্ডে Main Receptionist AI লিডের প্রায়োরিটি (Hot / Warm / Normal), সঠিক ডিপার্টমেন্ট রাউটিং এবং প্রথম ওয়েলকাম মেসেজ তৈরি করে CRM নোটে যুক্ত করে।
            </p>

            {/* Persistent Toggle Row */}
            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#0F1E36]">
                  স্বয়ংক্রিয় লিড ট্রায়াজ স্ট্যাটাস:{' '}
                  <span className={autoTriageEnabled ? 'text-[#16A34A]' : 'text-slate-500'}>
                    {autoTriageEnabled ? 'চালু (ON)' : 'বন্ধ (OFF)'}
                  </span>
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {autoTriageEnvForced
                    ? 'সার্ভার এনভায়রনমেন্ট ভেরিয়েবল AI_AUTO_TRIAGE_LEADS=true দ্বারা সক্রিয় রয়েছে।'
                    : 'অপ্রত্যাশিত Gemini খরচ এড়াতে ডিফল্টভাবে বন্ধ থাকে — প্রয়োজন অনুযায়ী চালু/বন্ধ করুন।'}
                </p>
              </div>
              <button
                type="button"
                disabled={!canToggleTriage || togglingTriage || autoTriageEnvForced}
                onClick={() => void handleToggleAutoTriage()}
                className={`inline-flex min-h-[36px] shrink-0 items-center rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  autoTriageEnabled
                    ? 'bg-[#16A34A] text-white hover:bg-[#15803D]'
                    : 'border border-slate-300 bg-white text-[#0F1E36] hover:border-[#0F1E36]'
                }`}
              >
                {togglingTriage
                  ? 'আপডেট হচ্ছে...'
                  : autoTriageEnabled
                  ? 'বন্ধ করুন (Turn OFF)'
                  : 'চালু করুন (Turn ON)'}
              </button>
            </div>

            {/* Manual Triage Runner for Existing Lead */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#0F1E36]">
                বিদ্যমান কোনো লিডে তাৎক্ষণিক ট্রায়াজ চালান
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={triageLeadId}
                  onChange={(e) => setTriageLeadId(e.target.value)}
                  className="min-h-[38px] flex-1 rounded-lg border border-slate-300 bg-[#F8FAFC] px-3 text-xs text-[#0F1E36]"
                >
                  <option value="">— একটি CRM লিড নির্বাচন করুন —</option>
                  {leads.slice(0, 50).map((l) => (
                    <option key={l.lead_id} value={l.lead_id}>
                      {l.lead_id} · {l.full_name} ({l.target_country} · {l.stage})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!canRun || !triageLeadId || runningManualTriage}
                  onClick={() => void handleRunManualTriage()}
                  className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#0F1E36] hover:bg-[#193052] disabled:opacity-50 px-3.5 py-1.5 text-xs font-semibold text-[#F3E5C2] cursor-pointer"
                >
                  {runningManualTriage ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>ট্রায়াজ রান</span>
                </button>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>Webhook Hooks: /api/leads · /api/webhooks/meta</span>
            <button
              type="button"
              onClick={() => onNavigateSubView('tasks')}
              className="font-semibold text-[#0F1E36] hover:text-[#9A6D14] cursor-pointer"
            >
              টাস্ক লগ দেখুন →
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
