'use client';

import { FormEvent, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Megaphone,
  Play,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { AiTaskRecord, CountryProgram, Lead, StudentFile } from '@/lib/types';
import type { AiStructuredAgentOutput } from '@/lib/ai-team/registry';
import type {
  DevQaAuditScopeId,
  DevQaChainedBundle,
  DevQaScopeDefinition,
  ExecutiveMetricsDigest,
} from '@/lib/ai-team/executiveOps';
import type { DrawerAgentInfo } from './AiAgentWorkspaceDrawer';
import {
  extractSocialCaptionAndLog,
  isSocialPublishableTask,
  MetaSocialPublishBox,
  type MetaIntegrationStatusInfo,
} from './AiTeamPipelinesPanel';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function parseJsonSafe<T = AiStructuredAgentOutput>(raw: string): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function formatBdt(amount: number): string {
  return `৳${Math.round(amount || 0).toLocaleString('en-US')}`;
}

function formatBriefAsPlainText(
  task: AiTaskRecord,
  output: AiStructuredAgentOutput,
  metrics?: ExecutiveMetricsDigest | null
): string {
  const lines: string[] = [
    '====================================================',
    'WASIA WORLD — GLOBAL VISA CONSULTANCY',
    output.title || 'CEO Daily Executive Brief',
    `তারিখ ও সময়: ${task.created_at.replace('T', ' ').slice(0, 16)} | টাস্ক আইডি: ${task.id}`,
    '====================================================',
    '',
  ];
  if (metrics) {
    lines.push('--- লাইভ অপারেশনাল সারসংক্ষেপ ---');
    lines.push(metrics.summaryTextBn);
    lines.push('');
  }
  lines.push('--- এক্সিকিউটিভ সারসংক্ষেপ ---');
  lines.push(output.executive_summary || '');
  lines.push('');
  if (output.deliverable_text) {
    lines.push('--- বিস্তারিত এক্সিকিউটিভ ব্রিফ ---');
    lines.push(output.deliverable_text);
    lines.push('');
  }
  if (output.action_items.length > 0) {
    lines.push('--- আজকের অগ্রাধিকার করণীয় ---');
    output.action_items.forEach((item, idx) => lines.push(`${idx + 1}. ${item}`));
    lines.push('');
  }
  if (output.risks_or_compliance_flags.length > 0) {
    lines.push('--- ঝুঁকি ও কমপ্লায়েন্স সতর্কতা ---');
    output.risks_or_compliance_flags.forEach((flag) => lines.push(`- ${flag}`));
    lines.push('');
  }
  if (output.confidence_note) {
    lines.push(`নোট: ${output.confidence_note}`);
  }
  return lines.join('\n');
}

function printExecutiveBriefViaIframe(
  task: AiTaskRecord,
  output: AiStructuredAgentOutput,
  metrics?: ExecutiveMetricsDigest | null
): void {
  if (typeof document === 'undefined') return;
  const dateLabel = task.created_at.replace('T', ' ').slice(0, 16);
  const actionsHtml = output.action_items.length
    ? `<h3>আজকের অগ্রাধিকার করণীয়</h3><ol>${output.action_items
        .map((i) => `<li>${escapeHtml(i)}</li>`)
        .join('')}</ol>`
    : '';
  const risksHtml = output.risks_or_compliance_flags.length
    ? `<h3>ঝুঁকি ও কমপ্লায়েন্স সতর্কতা</h3><ul>${output.risks_or_compliance_flags
        .map((r) => `<li>${escapeHtml(r)}</li>`)
        .join('')}</ul>`
    : '';
  const metricsHtml = metrics
    ? `<div class="metrics">
        <div><span>আজকের / মোট লিড</span><strong>${metrics.todayLeads} / ${metrics.totalLeads}</strong></div>
        <div><span>সক্রিয় ভিসা ফাইল</span><strong>${metrics.activeVisaFiles}</strong></div>
        <div><span>কলিং কিউ পেন্ডিং</span><strong>${metrics.callingPending}</strong></div>
        <div><span>মোট ভেরিফায়েড আয়</span><strong>${escapeHtml(formatBdt(metrics.verifiedRevenueBdt))}</strong></div>
        <div><span>ক্লায়েন্ট বকেয়া</span><strong>${escapeHtml(formatBdt(metrics.totalClientDueBdt))}</strong></div>
        <div><span>পেন্ডিং অ্যাপ্রুভাল</span><strong>${metrics.pendingApprovalsCount}</strong></div>
      </div>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(output.title || 'CEO Daily Executive Brief')}</title>
<style>
  @page { margin: 18mm; }
  body { font-family: 'Hind Siliguri', 'Segoe UI', Arial, sans-serif; color: #0F1E36; line-height: 1.6; font-size: 13px; margin: 0; }
  .header { border-bottom: 2px solid #0F1E36; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-end; }
  .brand { font-size: 18px; font-weight: 700; color: #0F1E36; }
  .sub { font-size: 11px; color: #64748B; }
  .meta { font-size: 11px; color: #475569; text-align: right; font-family: monospace; }
  h1 { font-size: 17px; margin: 0 0 8px 0; color: #0F1E36; }
  h3 { font-size: 13px; margin: 16px 0 6px 0; color: #0F1E36; border-bottom: 1px solid #E2E8F0; padding-bottom: 4px; }
  .summary { background: #F8FAFC; border: 1px solid #E2E8F0; padding: 10px 12px; margin: 12px 0; border-radius: 6px; }
  .metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 12px 0 16px 0; }
  .metrics div { border: 1px solid #E2E8F0; padding: 8px 10px; border-radius: 6px; }
  .metrics span { display: block; font-size: 10px; color: #64748B; }
  .metrics strong { font-size: 14px; color: #0F1E36; font-family: monospace; }
  .body-text { white-space: pre-wrap; margin: 10px 0; }
  ol, ul { margin: 6px 0 12px 18px; padding: 0; }
  li { margin-bottom: 4px; }
  .footer { margin-top: 24px; padding-top: 8px; border-top: 1px solid #E2E8F0; font-size: 10px; color: #64748B; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">Wasia World — Global Visa Consultancy</div>
      <div class="sub">CEO Daily Executive Brief &amp; Action Digest</div>
    </div>
    <div class="meta">Task: ${escapeHtml(task.id)}<br/>Generated: ${escapeHtml(dateLabel)}</div>
  </div>
  <h1>${escapeHtml(output.title || 'CEO ডেইলি এক্সিকিউটিভ ব্রিফ')}</h1>
  ${metricsHtml}
  <div class="summary">${escapeHtml(output.executive_summary || '')}</div>
  <div class="body-text">${escapeHtml(output.deliverable_text || '')}</div>
  ${actionsHtml}
  ${risksHtml}
  ${output.confidence_note ? `<div class="footer">${escapeHtml(output.confidence_note)}</div>` : ''}
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1000);
  };

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      cleanup();
    }
  };
  iframe.srcdoc = html;
}

/**
 * Compact, single-elevation Room Agent Roster Strip.
 * Lists only the specialists in the active office room — clicking any specialist opens the slide-over drawer.
 */
export function RoomAgentStrip({
  agents,
  onOpenAgent,
}: {
  agents: DrawerAgentInfo[];
  onOpenAgent: (agentId: string, subRoleId?: string) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-500">
          এই রুমের স্পেশালিস্ট ({agents.length} জন) — চ্যাট ওয়ার্কস্পেস খুলতে ক্লিক করুন
        </h3>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {agents.map((agent) => (
          <div
            key={agent.id}
            className="group bg-white border border-slate-200 hover:border-[#0F1E36] rounded-lg p-3.5 transition-colors flex flex-col justify-between gap-2.5"
          >
            <button
              type="button"
              onClick={() => onOpenAgent(agent.id)}
              className="text-left w-full cursor-pointer"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#0F1E36] truncate">{agent.nameBn}</p>
                  <p className="text-xs text-slate-500 truncate mt-0.5">{agent.titleBn}</p>
                </div>
                <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-[#D49B2A] shrink-0 mt-0.5 transition-colors" />
              </div>

              <p className="text-[11px] text-slate-400 mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="font-mono">{agent.defaultModel === 'pro' ? 'Pro' : 'Fast'}</span>
                {agent.requiresApproval ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#9A6D14]">অ্যাপ্রুভাল লাগবে</span>
                  </>
                ) : null}
                {agent.humanDirectReports.length > 0 ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{agent.humanDirectReports.length} হিউম্যান কলিং এজেন্ট</span>
                  </>
                ) : null}
              </p>
            </button>

            {agent.subRoles.length > 0 ? (
              <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
                {agent.subRoles.map((sr) => (
                  <button
                    key={sr.id}
                    type="button"
                    onClick={() => onOpenAgent(agent.id, sr.id)}
                    className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-[#0F1E36] bg-[#F8FAFC] hover:bg-[#F3E5C2]/40 rounded transition-colors cursor-pointer"
                  >
                    {sr.nameBn}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * ROOM 1: CEO & General Manager — Executive Pulse + 1-Click CEO Daily Brief with Copy / Print-PDF / Download .txt
 */
export function CeoOverviewRoomSection({
  executiveMetrics,
  aiTasks,
  canRun,
  runningBrief,
  onTriggerCeoBrief,
  onJumpToApprovals,
  onToast,
}: {
  executiveMetrics: ExecutiveMetricsDigest | null;
  aiTasks: AiTaskRecord[];
  canRun: boolean;
  runningBrief: boolean;
  onTriggerCeoBrief: (focusNote?: string) => Promise<AiTaskRecord | null>;
  onJumpToApprovals: () => void;
  onToast: (type: 'ok' | 'err', text: string) => void;
}) {
  const [focusNote, setFocusNote] = useState('');
  const [copied, setCopied] = useState(false);

  const latestCeoTask = useMemo(
    () =>
      aiTasks.find(
        (t) =>
          t.assigned_agent === 'general_manager' &&
          (t.input_summary.includes('CEO Daily Brief') || t.output_json.includes('ceo_daily_brief'))
      ) || null,
    [aiTasks]
  );

  const latestCeoOutput = useMemo(
    () => (latestCeoTask ? parseJsonSafe<AiStructuredAgentOutput>(latestCeoTask.output_json) : null),
    [latestCeoTask]
  );

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!canRun || runningBrief) return;
    await onTriggerCeoBrief(focusNote.trim() || undefined);
  };

  const handleCopy = async () => {
    if (!latestCeoTask || !latestCeoOutput) return;
    try {
      await navigator.clipboard.writeText(
        formatBriefAsPlainText(latestCeoTask, latestCeoOutput, executiveMetrics)
      );
      setCopied(true);
      onToast('ok', 'CEO Daily Brief ক্লিপবোর্ডে কপি হয়েছে।');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast('err', 'কপি করা যায়নি।');
    }
  };

  const handleDownloadTxt = () => {
    if (!latestCeoTask || !latestCeoOutput) return;
    const text = formatBriefAsPlainText(latestCeoTask, latestCeoOutput, executiveMetrics);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `WasiaWorld-CEO-Brief-${executiveMetrics?.dateIso || new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast('ok', 'CEO Brief (.txt) ডাউনলোড হয়েছে।');
  };

  return (
    <div className="space-y-8">
      {/* Live 6-Metric Executive Pulse Strip */}
      {executiveMetrics ? (
        <div className="bg-white border border-slate-200 rounded-lg grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-4">
            <p className="text-[11px] text-slate-500">আজ / মোট লিড</p>
            <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-[#0F1E36]">
              {executiveMetrics.todayLeads} / {executiveMetrics.totalLeads}
            </p>
          </div>
          <div className="p-4">
            <p className="text-[11px] text-slate-500">সক্রিয় ভিসা ফাইল</p>
            <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-[#0F1E36]">
              {executiveMetrics.activeVisaFiles}
            </p>
          </div>
          <div className="p-4">
            <p className="text-[11px] text-slate-500">কলিং কিউ পেন্ডিং</p>
            <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-[#0F1E36]">
              {executiveMetrics.callingPending}
            </p>
          </div>
          <div className="p-4">
            <p className="text-[11px] text-slate-500">মোট ভেরিফায়েড আয়</p>
            <p className="mt-1 text-base font-semibold font-mono tabular-nums text-[#16A34A]">
              {formatBdt(executiveMetrics.verifiedRevenueBdt)}
            </p>
          </div>
          <div className="p-4">
            <p className="text-[11px] text-slate-500">ক্লায়েন্ট বকেয়া</p>
            <p className="mt-1 text-base font-semibold font-mono tabular-nums text-[#9A6D14]">
              {formatBdt(executiveMetrics.totalClientDueBdt)}
            </p>
          </div>
          <button
            type="button"
            onClick={onJumpToApprovals}
            className="p-4 text-left hover:bg-[#F8FAFC] transition-colors cursor-pointer"
          >
            <p className="text-[11px] text-slate-500">পেন্ডিং অ্যাপ্রুভাল</p>
            <p
              className={`mt-1 text-lg font-semibold font-mono tabular-nums ${
                executiveMetrics.pendingApprovalsCount > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
              }`}
            >
              {executiveMetrics.pendingApprovalsCount}
            </p>
          </button>
        </div>
      ) : null}

      {/* CEO Daily Brief Generator & Reader */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#0F1E36]">
                CEO Daily Executive Brief
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                আজকের লিড, কলিং টিম, ভিসা ফাইল প্রোগ্রেস, পাসপোর্ট ঝুঁকি, আয়-বকেয়া এবং পেন্ডিং অ্যাপ্রুভালের সমন্বিত বাংলা রিপোর্ট।
              </p>
            </div>
            {latestCeoTask && latestCeoOutput ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F1E36] border border-slate-200 hover:border-[#0F1E36] rounded-md whitespace-nowrap cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'কপি হয়েছে' : 'কপি'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => printExecutiveBriefViaIframe(latestCeoTask, latestCeoOutput, executiveMetrics)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F1E36] border border-slate-200 hover:border-[#0F1E36] rounded-md whitespace-nowrap cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>প্রিন্ট / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadTxt}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F1E36] border border-slate-200 hover:border-[#0F1E36] rounded-md whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>.txt ডাউনলোড</span>
                </button>
              </div>
            ) : null}
          </div>

          <form onSubmit={handleGenerate} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={focusNote}
              onChange={(e) => setFocusNote(e.target.value)}
              placeholder="বিশেষ ফোকাস নোট (ঐচ্ছিক, যেমন: ইউরোপ ওয়ার্ক ভিসা ও বকেয়া সংগ্রহের ওপর জোর দাও)"
              className="flex-1 h-10 px-3.5 text-sm bg-[#F8FAFC] border border-slate-200 rounded-md focus:bg-white focus:border-[#D49B2A] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!canRun || runningBrief}
              className="h-10 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#192F52] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {runningBrief ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>{runningBrief ? 'তৈরি হচ্ছে...' : "Generate Today's CEO Brief"}</span>
            </button>
          </form>
        </div>

        {latestCeoTask && latestCeoOutput ? (
          <div className="p-6 space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="text-sm font-semibold text-[#0F1E36]">{latestCeoOutput.title}</h4>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {latestCeoTask.id} · {latestCeoTask.created_at.replace('T', ' ').slice(0, 16)}
              </span>
            </div>

            {latestCeoOutput.executive_summary ? (
              <p className="text-sm text-slate-600 leading-relaxed">
                {latestCeoOutput.executive_summary}
              </p>
            ) : null}

            <div className="bg-[#F8FAFC] border border-slate-200 rounded-md p-5 text-sm text-[#1E293B] whitespace-pre-wrap leading-relaxed">
              {latestCeoOutput.deliverable_text}
            </div>

            {latestCeoOutput.action_items.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-500">আজকের অগ্রাধিকার করণীয়</p>
                <ol className="list-decimal list-inside space-y-1 text-sm text-[#1E293B]">
                  {latestCeoOutput.action_items.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="p-8 text-center text-sm text-slate-500">
            আজকের CEO ডেইলি ব্রিফ এখনও তৈরি হয়নি। উপরের বাটনে ক্লিক করে ১ ক্লিকে লাইভ রিপোর্ট তৈরি করুন।
          </div>
        )}
      </section>
    </div>
  );
}

/**
 * ROOM 2: Social Media Studio — Daily Automation Toggle + 1-Click 7-Day Batch + Content Factory + Direct Meta Publish/Schedule
 */
export function SocialStudioRoomSection({
  countries,
  aiTasks,
  metaStatus,
  dailySocialAutoEnabled,
  dailyAutoGeneratedToday,
  dailyAutoLimit,
  canRun,
  canApprove,
  canPublishMeta,
  canToggleDailyAuto,
  onPostAction,
  onApproveTask,
  onRefreshWorkspace,
  onToast,
}: {
  countries: CountryProgram[];
  aiTasks: AiTaskRecord[];
  metaStatus: MetaIntegrationStatusInfo;
  dailySocialAutoEnabled: boolean;
  dailyAutoGeneratedToday: number;
  dailyAutoLimit: number;
  canRun: boolean;
  canApprove: boolean;
  canPublishMeta: boolean;
  canToggleDailyAuto: boolean;
  onPostAction: <T>(
    action: string,
    payload: Record<string, unknown>
  ) => Promise<{ ok: boolean; error?: string } & T>;
  onApproveTask: (taskId: string, decision: 'approve_task' | 'reject_task') => Promise<void>;
  onRefreshWorkspace: () => Promise<void>;
  onToast: (type: 'ok' | 'err', text: string) => void;
}) {
  const [topic, setTopic] = useState('');
  const [country, setCountry] = useState('');
  const [visaType, setVisaType] = useState('Work Visa');
  const [platformFocus, setPlatformFocus] = useState('Facebook & Instagram');
  const [running, setRunning] = useState(false);
  const [runningWeeklyBatch, setRunningWeeklyBatch] = useState(false);
  const [togglingDailyAuto, setTogglingDailyAuto] = useState(false);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [draftFilter, setDraftFilter] = useState<'all' | 'pending' | 'approved'>('all');

  const allSocialTasks = useMemo(
    () => aiTasks.filter((t) => isSocialPublishableTask(t)),
    [aiTasks]
  );

  const pendingSocialCount = useMemo(
    () =>
      allSocialTasks.filter(
        (t) => t.status === 'needs_approval' || t.approval_status === 'pending'
      ).length,
    [allSocialTasks]
  );

  const approvedSocialCount = useMemo(
    () => allSocialTasks.filter((t) => t.approval_status === 'approved').length,
    [allSocialTasks]
  );

  const socialTasks = useMemo(() => {
    const filtered = allSocialTasks.filter((t) => {
      if (draftFilter === 'pending') {
        return t.status === 'needs_approval' || t.approval_status === 'pending';
      }
      if (draftFilter === 'approved') {
        return t.approval_status === 'approved';
      }
      return true;
    });
    return filtered.slice(0, 20);
  }, [allSocialTasks, draftFilter]);

  const handleToggleDailyAuto = async () => {
    if (!canToggleDailyAuto || togglingDailyAuto) return;
    setTogglingDailyAuto(true);
    try {
      const nextValue = !dailySocialAutoEnabled;
      const res = await onPostAction<{ dailySocialAutoEnabled?: boolean }>(
        'toggle_daily_social_auto',
        { enabled: nextValue }
      );
      if (!res.ok) {
        onToast('err', res.error || 'অটো-জেনারেট সেটিংস আপডেট করা যায়নি।');
        return;
      }
      onToast(
        'ok',
        nextValue
          ? 'Auto-Generate Daily Post চালু করা হয়েছে (দৈনিক সর্বোচ্চ ২টি ভিন্ন পোস্ট)।'
          : 'Auto-Generate Daily Post বন্ধ করা হয়েছে।'
      );
      await onRefreshWorkspace();
    } finally {
      setTogglingDailyAuto(false);
    }
  };

  const handleGenerateWeeklyBatch = async () => {
    if (!canRun || runningWeeklyBatch || running) return;
    setRunningWeeklyBatch(true);
    try {
      const res = await onPostAction<{
        batchId?: string;
        count?: number;
        tasks?: AiTaskRecord[];
      }>('pipeline_weekly_social_batch', {
        country: country || undefined,
        visaType: country ? visaType : undefined,
        platformFocus,
      });
      if (!res.ok) {
        onToast('err', res.error || '৭ দিনের কনটেন্ট ব্যাচ তৈরি করতে সমস্যা হয়েছে।');
        return;
      }
      setDraftFilter('pending');
      if (res.tasks?.[0]?.id) {
        setExpandedTaskId(res.tasks[0].id);
      }
      onToast(
        'ok',
        `আগামী ৭ দিনের জন্য ${res.count || 7}টি বৈচিত্র্যময় কনটেন্ট ড্রাফট needs_approval ইনবক্সে সাজানো হয়েছে।`
      );
      await onRefreshWorkspace();
    } finally {
      setRunningWeeklyBatch(false);
    }
  };

  const handleRunFactory = async (e: FormEvent) => {
    e.preventDefault();
    if (!canRun || !topic.trim() || running || runningWeeklyBatch) return;
    setRunning(true);
    try {
      const res = await onPostAction<{ task?: AiTaskRecord }>('pipeline_social_factory', {
        topic: topic.trim(),
        country,
        visaType,
        platformFocus,
      });
      if (!res.ok) {
        onToast('err', res.error || 'সোশ্যাল কনটেন্ট তৈরি করতে সমস্যা হয়েছে।');
        return;
      }
      if (res.task?.id) setExpandedTaskId(res.task.id);
      setTopic('');
      onToast('ok', 'নতুন সোশ্যাল কনটেন্ট প্যাকেজ তৈরি হয়েছে — অ্যাপ্রুভ করে Meta-তে প্রকাশ করুন।');
      await onRefreshWorkspace();
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Daily Auto-Content Toggle + 1-Click 7-Day Batch Strip */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h3 className="text-sm font-semibold text-[#0F1E36]">
                Auto-Generate Daily Post (দৈনিক অটো-কনটেন্ট)
              </h3>
              <span
                className={`text-xs font-semibold ${
                  dailySocialAutoEnabled ? 'text-[#16A34A]' : 'text-slate-500'
                }`}
              >
                {dailySocialAutoEnabled ? 'চালু (ON)' : 'বন্ধ (OFF)'}
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-xs font-mono tabular-nums text-[#0F1E36]">
                আজ তৈরি: {dailyAutoGeneratedToday}/{dailyAutoLimit}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Google Apps Script-এর ফ্রি টাইম-ট্রিগার (<code className="font-mono text-[#0F1E36]">triggerDailySocialContent</code>) প্রতিদিন সক্রিয় ভিসা প্রোগ্রাম ও Knowledge Base পড়ে ২টি ভিন্ন টপিক ও ফরম্যাটের পোস্ট <code className="font-mono">needs_approval</code> ইনবক্সে জমা দেবে।
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={dailySocialAutoEnabled}
            disabled={!canToggleDailyAuto || togglingDailyAuto}
            onClick={() => void handleToggleDailyAuto()}
            className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-md border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
              dailySocialAutoEnabled
                ? 'border-[#16A34A] bg-[#16A34A]/10 text-[#15803D]'
                : 'border-slate-300 bg-[#F8FAFC] text-[#0F1E36] hover:border-[#0F1E36]'
            }`}
          >
            <span
              className={`inline-block w-8 h-4 rounded-full relative transition-colors ${
                dailySocialAutoEnabled ? 'bg-[#16A34A]' : 'bg-slate-300'
              }`}
            >
              <span
                className={`block w-3 h-3 rounded-full bg-white absolute top-0.5 transition-transform ${
                  dailySocialAutoEnabled ? 'translate-x-4' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span>
              {togglingDailyAuto
                ? 'আপডেট হচ্ছে...'
                : dailySocialAutoEnabled
                  ? 'ডেইলি অটো চালু'
                  : 'ডেইলি অটো চালু করুন'}
            </span>
          </button>
        </div>

        <div className="p-5 flex flex-wrap items-center justify-between gap-4 bg-[#F8FAFC]">
          <div className="space-y-0.5 min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[#D49B2A] shrink-0" />
              <h4 className="text-sm font-semibold text-[#0F1E36]">
                ১-ক্লিক Weekly 7-Day Content Batch জেনারেটর
              </h4>
            </div>
            <p className="text-xs text-slate-500">
              আগামী ৭ দিনের জন্য তথ্যমূলক, ডকুমেন্ট গাইড, FAQ, প্রোগ্রাম আপডেট, সতর্কতা, প্রসেস রোডম্যাপ ও সাপ্তাহিক CTA—মোট ৭টি বৈচিত্র্যময় পোস্ট প্রস্তাবিত তারিখসহ তৈরি করে অ্যাপ্রুভাল ইনবক্সে সাজিয়ে দেবে।
            </p>
          </div>

          <button
            type="button"
            disabled={!canRun || runningWeeklyBatch || running}
            onClick={() => void handleGenerateWeeklyBatch()}
            className="h-10 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold text-[#091324] bg-[#D49B2A] hover:bg-[#BC8720] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {runningWeeklyBatch ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {runningWeeklyBatch ? '৭ দিনের ব্যাচ তৈরি হচ্ছে...' : '৭ দিনের কনটেন্ট ব্যাচ তৈরি করুন'}
            </span>
          </button>
        </div>
      </section>

      {/* Social Content Factory Form */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#0F1E36]">
              Social Content Factory (৫-এজেন্ট পাইপলাইন)
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Researcher → Planner → Writer → Designer → Video Editor (Reels) এক ক্লিকে Facebook ও Instagram-এর পূর্ণাঙ্গ কনটেন্ট তৈরি করে।
            </p>
          </div>
          <span className="text-xs text-slate-500">
            Facebook: {metaStatus.facebookConfigured ? 'সংযুক্ত' : 'অসংযুক্ত'} · Instagram:{' '}
            {metaStatus.instagramConfigured ? 'সংযুক্ত' : 'অসংযুক্ত'}
          </span>
        </div>

        <form onSubmit={handleRunFactory} className="space-y-3">
          <input
            type="text"
            required
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="ক্যাম্পেইন বা পোস্টের বিষয় (যেমন: জার্মানি ও রোমানিয়া বৈধ ওয়ার্ক ভিসা প্রক্রিয়া ও সতর্কতা)"
            className="w-full h-10 px-3.5 text-sm bg-[#F8FAFC] border border-slate-200 rounded-md focus:bg-white focus:border-[#D49B2A] focus:outline-none"
          />

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="h-10 px-3 text-xs bg-[#F8FAFC] border border-slate-200 rounded-md text-[#0F1E36] focus:bg-white focus:border-[#D49B2A] focus:outline-none"
            >
              <option value="">যেকোনো দেশ (অটো-রোটেশন)</option>
              {countries.map((c) => (
                <option key={c.slug} value={c.name_en}>
                  {c.name_bn || c.name_en}
                </option>
              ))}
            </select>

            <select
              value={visaType}
              onChange={(e) => setVisaType(e.target.value)}
              className="h-10 px-3 text-xs bg-[#F8FAFC] border border-slate-200 rounded-md text-[#0F1E36] focus:bg-white focus:border-[#D49B2A] focus:outline-none"
            >
              <option value="Work Visa">Work Visa</option>
              <option value="Student Visa">Student Visa</option>
              <option value="Tourist Visa">Tourist Visa</option>
              <option value="Business Visa">Business Visa</option>
              <option value="Family Visa">Family Visa</option>
            </select>

            <select
              value={platformFocus}
              onChange={(e) => setPlatformFocus(e.target.value)}
              className="h-10 px-3 text-xs bg-[#F8FAFC] border border-slate-200 rounded-md text-[#0F1E36] focus:bg-white focus:border-[#D49B2A] focus:outline-none"
            >
              <option value="Facebook & Instagram">Facebook &amp; Instagram</option>
              <option value="Facebook Page">Facebook Page</option>
              <option value="Instagram Reels">Instagram Reels</option>
            </select>

            <button
              type="submit"
              disabled={!canRun || running || runningWeeklyBatch || topic.trim().length < 4}
              className="h-10 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#192F52] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {running ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Megaphone className="w-3.5 h-3.5" />
              )}
              <span>{running ? 'তৈরি হচ্ছে...' : 'একক কনটেন্ট তৈরি'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Social Drafts -> Preview -> Approve -> Direct Meta Publish / Schedule */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0F1E36]">
              সোশ্যাল কনটেন্ট ইনবক্স ও সরাসরি Meta পাবলিশ ডেস্ক
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              অ্যাপ্রুভাল ছাড়া কোনো পোস্ট প্রকাশ হয় না। অ্যাপ্রুভ হলেই সরাসরি Publish Now to Meta বা Schedule Date &amp; Time ব্যবহার করুন।
            </p>
          </div>

          <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-[#F8FAFC] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setDraftFilter('all')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                draftFilter === 'all' ? 'bg-[#0F1E36] text-white' : 'text-slate-600'
              }`}
            >
              সব ({allSocialTasks.length})
            </button>
            <button
              type="button"
              onClick={() => setDraftFilter('pending')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                draftFilter === 'pending' ? 'bg-[#0F1E36] text-white' : 'text-slate-600'
              }`}
            >
              পেন্ডিং ({pendingSocialCount})
            </button>
            <button
              type="button"
              onClick={() => setDraftFilter('approved')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                draftFilter === 'approved' ? 'bg-[#0F1E36] text-white' : 'text-slate-600'
              }`}
            >
              অনুমোদিত ({approvedSocialCount})
            </button>
          </div>
        </div>

        {socialTasks.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            এই ফিল্টারে কোনো সোশ্যাল কনটেন্ট ড্রাফট নেই। উপরে থেকে একক পোস্ট বা ৭ দিনের ব্যাচ তৈরি করুন।
          </div>
        ) : (
          socialTasks.map((task) => {
            const parsed = parseJsonSafe<AiStructuredAgentOutput>(task.output_json);
            const meta = extractSocialCaptionAndLog(task);
            const isPending = task.status === 'needs_approval' || task.approval_status === 'pending';
            const isApproved = task.approval_status === 'approved';
            const isOpen = expandedTaskId === task.id;
            const sourceLabel =
              meta.source === 'weekly_batch'
                ? `৭-দিন ব্যাচ · দিন ${meta.batchDay || 1}`
                : meta.source === 'daily_auto'
                  ? 'ডেইলি অটো'
                  : '';

            return (
              <div key={task.id} className="p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setExpandedTaskId(isOpen ? null : task.id)}
                    className="text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <p className="text-sm font-semibold text-[#0F1E36] truncate">
                      {parsed?.title || task.input_summary}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-mono tabular-nums">{task.id}</span>
                      {sourceLabel ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#0F1E36]">{sourceLabel}</span>
                        </>
                      ) : null}
                      {meta.contentCategory ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{meta.contentCategory}</span>
                        </>
                      ) : null}
                      {meta.suggestedScheduleAt ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-[#0F1E36]">
                            প্রস্তাবিত: {meta.suggestedScheduleAt.replace('T', ' ')}
                          </span>
                        </>
                      ) : null}
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          isApproved
                            ? 'text-[#16A34A] font-medium'
                            : isPending
                              ? 'text-[#9A6D14] font-medium'
                              : 'text-slate-500'
                        }
                      >
                        {isApproved
                          ? 'অনুমোদিত — Meta-তে প্রকাশ/শিডিউল প্রস্তুত'
                          : isPending
                            ? 'অ্যাপ্রুভাল পেন্ডিং'
                            : task.approval_status}
                      </span>
                    </p>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    {isPending && canApprove ? (
                      <button
                        type="button"
                        disabled={approvingId === task.id}
                        onClick={async () => {
                          setApprovingId(task.id);
                          try {
                            await onApproveTask(task.id, 'approve_task');
                            setExpandedTaskId(task.id);
                          } finally {
                            setApprovingId(null);
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-md whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        {approvingId === task.id ? 'অনুমোদন হচ্ছে...' : 'অ্যাপ্রুভ করুন'}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setExpandedTaskId(isOpen ? null : task.id)}
                      className="px-3 py-1.5 text-xs font-medium text-[#0F1E36] border border-slate-200 hover:border-[#0F1E36] rounded-md whitespace-nowrap cursor-pointer"
                    >
                      {isOpen ? 'সংকুচিত করুন' : 'প্রিভিউ ও ব্রিফ'}
                    </button>
                  </div>
                </div>

                {isOpen && parsed ? (
                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    <div className="bg-[#F8FAFC] border border-slate-200 rounded-md p-4 text-sm text-[#1E293B] whitespace-pre-wrap leading-relaxed">
                      {parsed.deliverable_text || parsed.executive_summary}
                    </div>
                    {meta.visualDesignBrief || meta.videoReelsBrief ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        {meta.visualDesignBrief ? (
                          <div className="rounded-md border border-slate-200 bg-white p-3 space-y-1">
                            <p className="font-semibold text-[#0F1E36]">ডিজাইন ব্রিফ</p>
                            <p className="text-slate-600 whitespace-pre-wrap leading-relaxed">
                              {meta.visualDesignBrief}
                            </p>
                          </div>
                        ) : null}
                        {meta.videoReelsBrief ? (
                          <div className="rounded-md border border-slate-200 bg-white p-3 space-y-1">
                            <p className="font-semibold text-[#0F1E36]">Reels / ভিডিও ব্রিফ</p>
                            <p className="text-slate-600 whitespace-pre-wrap leading-relaxed">
                              {meta.videoReelsBrief}
                            </p>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Direct Publish Now / Schedule controls immediately visible on every Approved post */}
                {isApproved && canPublishMeta ? (
                  <MetaSocialPublishBox
                    task={task}
                    metaStatus={metaStatus}
                    onPostAction={onPostAction}
                    onPublished={onRefreshWorkspace}
                    onToast={onToast}
                  />
                ) : null}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}

/**
 * ROOM 4: Visa & Compliance Chamber — Client Dossier & Fraud Audit Pipeline
 */
export function VisaComplianceRoomSection({
  students,
  leads,
  aiTasks,
  canRun,
  canApprove,
  onPostAction,
  onApproveTask,
  onRefreshWorkspace,
  onToast,
}: {
  students: StudentFile[];
  leads: Lead[];
  aiTasks: AiTaskRecord[];
  canRun: boolean;
  canApprove: boolean;
  onPostAction: <T>(
    action: string,
    payload: Record<string, unknown>
  ) => Promise<{ ok: boolean; error?: string } & T>;
  onApproveTask: (taskId: string, decision: 'approve_task' | 'reject_task') => Promise<void>;
  onRefreshWorkspace: () => Promise<void>;
  onToast: (type: 'ok' | 'err', text: string) => void;
}) {
  const [target, setTarget] = useState('');
  const [note, setNote] = useState('');
  const [running, setRunning] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const latestAudit = useMemo(
    () =>
      aiTasks.find(
        (t) =>
          t.assigned_agent === 'legal_compliance_agent' ||
          t.input_summary.includes('Visa & Compliance Audit')
      ) || null,
    [aiTasks]
  );

  const latestParsed = useMemo(
    () => (latestAudit ? parseJsonSafe<AiStructuredAgentOutput>(latestAudit.output_json) : null),
    [latestAudit]
  );

  const handleRunAudit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canRun || !target || running) return;
    const [kind, id] = target.split(':');
    setRunning(true);
    try {
      const res = await onPostAction<{ task?: AiTaskRecord }>('pipeline_visa_compliance_audit', {
        studentId: kind === 'student' ? id : undefined,
        leadId: kind === 'lead' ? id : undefined,
        extraNote: note.trim() || undefined,
      });
      if (!res.ok) {
        onToast('err', res.error || 'ভিসা ও কমপ্লায়েন্স অডিট চালানো যায়নি।');
        return;
      }
      setNote('');
      onToast('ok', 'ক্লায়েন্ট ভিসা ও ফ্রড অডিট সম্পন্ন হয়েছে (অ্যাডমিন অ্যাপ্রুভাল পেন্ডিং)।');
      await onRefreshWorkspace();
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
      <div className="p-6 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-[#0F1E36]">
            ক্লায়েন্ট ভিসা ও ফ্রড/কমপ্লায়েন্স অডিট
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Visa Counselor + Regional Country Expert + Legal &amp; Compliance Agent একসাথে পাসপোর্ট মেয়াদ, চেকলিস্ট ঘাটতি ও ডকুমেন্টের অসংগতি যাচাই করে।
          </p>
        </div>

        <form onSubmit={handleRunAudit} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <select
              required
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="h-10 px-3 text-sm bg-[#F8FAFC] border border-slate-200 rounded-md text-[#0F1E36] focus:bg-white focus:border-[#D49B2A] focus:outline-none"
            >
              <option value="">অডিটের জন্য সক্রিয় ভিসা ফাইল বা লিড নির্বাচন করুন...</option>
              {students.length > 0 ? (
                <optgroup label="সক্রিয় ভিসা ফাইল (Students)">
                  {students.map((s) => (
                    <option key={s.student_id} value={`student:${s.student_id}`}>
                      {s.student_id} · {s.full_name} ({s.target_country} · {s.visa_type})
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {leads.length > 0 ? (
                <optgroup label="CRM লিড">
                  {leads.slice(0, 30).map((l) => (
                    <option key={l.lead_id} value={`lead:${l.lead_id}`}>
                      {l.lead_id} · {l.full_name} ({l.target_country || 'দেশ অনির্ধারিত'})
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>

            <div className="flex gap-2">
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="বিশেষ যাচাই নোট (যেমন: ব্যাংক স্টেটমেন্ট / পাসপোর্ট মেয়াদ)"
                className="flex-1 h-10 px-3 text-sm bg-[#F8FAFC] border border-slate-200 rounded-md focus:bg-white focus:border-[#D49B2A] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!canRun || !target || running}
                className="h-10 px-4 inline-flex items-center gap-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#192F52] rounded-md whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {running ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                <span>{running ? 'অডিট চলছে...' : 'অডিট চালান'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>

      {latestAudit && latestParsed ? (
        <div className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-[#0F1E36]">{latestParsed.title}</h4>
              <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                {latestAudit.id} · {latestAudit.created_at.replace('T', ' ').slice(0, 16)} ·{' '}
                <span className="font-sans text-[#9A6D14]">
                  {latestAudit.approval_status === 'approved'
                    ? 'অনুমোদিত'
                    : 'অ্যাপ্রুভাল পেন্ডিং'}
                </span>
              </p>
            </div>
            {canApprove &&
            (latestAudit.status === 'needs_approval' || latestAudit.approval_status === 'pending') ? (
              <button
                type="button"
                disabled={approvingId === latestAudit.id}
                onClick={async () => {
                  setApprovingId(latestAudit.id);
                  try {
                    await onApproveTask(latestAudit.id, 'approve_task');
                  } finally {
                    setApprovingId(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-md cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>অডিট অ্যাপ্রুভ করুন</span>
              </button>
            ) : null}
          </div>

          {latestParsed.risks_or_compliance_flags.length > 0 ? (
            <div className="bg-amber-50/70 border border-amber-200 rounded-md p-3.5 space-y-1">
              <p className="text-xs font-semibold text-[#9A6D14]">চিহ্নিত ঝুঁকি ও সতর্কতা</p>
              <ul className="space-y-1 text-xs text-slate-800">
                {latestParsed.risks_or_compliance_flags.map((f, i) => (
                  <li key={i}>— {f}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="bg-[#F8FAFC] border border-slate-200 rounded-md p-4 text-sm text-[#1E293B] whitespace-pre-wrap leading-relaxed">
            {latestParsed.deliverable_text || latestParsed.executive_summary}
          </div>
        </div>
      ) : (
        <div className="p-8 text-center text-sm text-slate-500">
          কোনো ক্লায়েন্ট ফাইল নির্বাচন করে অডিট চালালে পাসপোর্ট মেয়াদ, চেকলিস্ট ও কমপ্লায়েন্স রিপোর্ট এখানে দেখাবে।
        </div>
      )}
    </section>
  );
}

/**
 * ROOM 5: Finance, HR & Tech — Finance Reconciliation, HR Attendance/Calling Intel & Dev -> QA Chained Audit
 */
export function FinanceHrTechRoomSection({
  devQaScopes,
  aiTasks,
  canRun,
  canApprove,
  hideTechTab = false,
  onPostAction,
  onApproveTask,
  onRefreshWorkspace,
  onToast,
}: {
  devQaScopes: DevQaScopeDefinition[];
  aiTasks: AiTaskRecord[];
  canRun: boolean;
  canApprove: boolean;
  hideTechTab?: boolean;
  onPostAction: <T>(
    action: string,
    payload: Record<string, unknown>
  ) => Promise<{ ok: boolean; error?: string } & T>;
  onApproveTask: (taskId: string, decision: 'approve_task' | 'reject_task') => Promise<void>;
  onRefreshWorkspace: () => Promise<void>;
  onToast: (type: 'ok' | 'err', text: string) => void;
}) {
  const [activeTool, setActiveTool] = useState<'finance' | 'hr' | 'dev_qa'>('finance');
  const [financeNote, setFinanceNote] = useState('');
  const [hrNote, setHrNote] = useState('');
  const [scopeId, setScopeId] = useState<DevQaAuditScopeId>('full_health');
  const [devFocus, setDevFocus] = useState('');
  const [devQaView, setDevQaView] = useState<'developer' | 'qa'>('developer');
  const [running, setRunning] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState('');

  const latestFinance = useMemo(
    () => aiTasks.find((t) => t.assigned_agent === 'finance_manager') || null,
    [aiTasks]
  );
  const latestHr = useMemo(
    () => aiTasks.find((t) => t.assigned_agent === 'hr_manager') || null,
    [aiTasks]
  );
  const latestDevQa = useMemo(
    () =>
      aiTasks.find(
        (t) =>
          t.assigned_agent === 'developer_agent' && t.output_json.includes('dev_qa_audit_chain')
      ) || null,
    [aiTasks]
  );

  const financeOutput = useMemo(
    () => (latestFinance ? parseJsonSafe<AiStructuredAgentOutput>(latestFinance.output_json) : null),
    [latestFinance]
  );
  const hrOutput = useMemo(
    () => (latestHr ? parseJsonSafe<AiStructuredAgentOutput>(latestHr.output_json) : null),
    [latestHr]
  );
  const devQaParsed = useMemo(
    () =>
      latestDevQa
        ? parseJsonSafe<AiStructuredAgentOutput & { dev_qa_bundle?: DevQaChainedBundle }>(
            latestDevQa.output_json
          )
        : null,
    [latestDevQa]
  );

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onToast('ok', 'ক্লিপবোর্ডে কপি হয়েছে।');
      window.setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      onToast('err', 'কপি করা যায়নি।');
    }
  };

  const runFinance = async (e: FormEvent) => {
    e.preventDefault();
    if (!canRun || running) return;
    setRunning(true);
    try {
      const res = await onPostAction('executive_finance_intel', {
        focusNote: financeNote.trim() || undefined,
      });
      if (!res.ok) {
        onToast('err', res.error || 'ফিন্যান্স রিপোর্ট তৈরি করতে সমস্যা হয়েছে।');
        return;
      }
      setFinanceNote('');
      onToast('ok', 'ফিন্যান্স রিকনসিলিয়েশন রিপোর্ট তৈরি হয়েছে (অ্যাপ্রুভাল পেন্ডিং)।');
      await onRefreshWorkspace();
    } finally {
      setRunning(false);
    }
  };

  const runHr = async (e: FormEvent) => {
    e.preventDefault();
    if (!canRun || running) return;
    setRunning(true);
    try {
      const res = await onPostAction('executive_hr_intel', {
        focusNote: hrNote.trim() || undefined,
      });
      if (!res.ok) {
        onToast('err', res.error || 'HR রিপোর্ট তৈরি করতে সমস্যা হয়েছে।');
        return;
      }
      setHrNote('');
      onToast('ok', 'HR হাজিরা ও কলিং পারফরম্যান্স রিপোর্ট তৈরি হয়েছে।');
      await onRefreshWorkspace();
    } finally {
      setRunning(false);
    }
  };

  const runDevQa = async (e: FormEvent) => {
    e.preventDefault();
    if (!canRun || running) return;
    setRunning(true);
    try {
      const res = await onPostAction('executive_dev_qa_chain', {
        scopeId,
        focusNote: devFocus.trim() || undefined,
      });
      if (!res.ok) {
        onToast('err', res.error || 'Dev + QA অডিট চালাতে সমস্যা হয়েছে।');
        return;
      }
      setDevFocus('');
      onToast('ok', 'Developer স্পেক ও QA টেস্ট চেকলিস্ট সম্পন্ন হয়েছে।');
      await onRefreshWorkspace();
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
      {/* Segmented Tool Switcher */}
      <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#F8FAFC] border border-slate-200 rounded-lg">
          {(
            [
              { id: 'finance', label: 'ফিন্যান্স রিকনসিলিয়েশন' },
              { id: 'hr', label: 'HR ও কলিং পারফরম্যান্স' },
              ...(hideTechTab ? [] : [{ id: 'dev_qa' as const, label: 'Developer → QA চেইন' }]),
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTool(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                activeTool === tab.id
                  ? 'bg-[#0F1E36] text-white'
                  : 'text-slate-600 hover:text-[#0F1E36]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-slate-400">
          ফিন্যান্স রিপোর্ট সর্বদা অ্যাডমিন অ্যাপ্রুভালসাপেক্ষ
        </span>
      </div>

      {/* Finance Tool */}
      {activeTool === 'finance' ? (
        <div className="p-6 space-y-5">
          <form onSubmit={runFinance} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={financeNote}
              onChange={(e) => setFinanceNote(e.target.value)}
              placeholder="ফিন্যান্স ফোকাস (যেমন: bKash/Bank পেন্ডিং রিসিট ও পার্টনার প্রদেয় কমিশন)"
              className="flex-1 h-10 px-3.5 text-sm bg-[#F8FAFC] border border-slate-200 rounded-md focus:bg-white focus:border-[#D49B2A] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!canRun || running}
              className="h-10 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#192F52] rounded-md whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {running ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>{running ? 'বিশ্লেষণ চলছে...' : 'রিকনসিলিয়েশন রিপোর্ট তৈরি'}</span>
            </button>
          </form>

          {latestFinance && financeOutput ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-[#0F1E36]">{financeOutput.title}</h4>
                  <p className="text-[11px] font-mono tabular-nums text-slate-400">
                    {latestFinance.id} ·{' '}
                    {latestFinance.approval_status === 'approved' ? 'অনুমোদিত' : 'অ্যাপ্রুভাল পেন্ডিং'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void copyText('fin', financeOutput.deliverable_text)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F1E36] border border-slate-200 rounded-md cursor-pointer"
                  >
                    {copiedKey === 'fin' ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
                    <span>কপি</span>
                  </button>
                  {canApprove &&
                  (latestFinance.status === 'needs_approval' ||
                    latestFinance.approval_status === 'pending') ? (
                    <button
                      type="button"
                      disabled={approvingId === latestFinance.id}
                      onClick={async () => {
                        setApprovingId(latestFinance.id);
                        try {
                          await onApproveTask(latestFinance.id, 'approve_task');
                        } finally {
                          setApprovingId(null);
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-md cursor-pointer disabled:opacity-50"
                    >
                      অ্যাপ্রুভ করুন
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="bg-[#F8FAFC] border border-slate-200 rounded-md p-4 text-sm text-[#1E293B] whitespace-pre-wrap leading-relaxed">
                {financeOutput.deliverable_text}
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500 py-4 text-center">
              এখনো কোনো ফিন্যান্স রিকনসিলিয়েশন রিপোর্ট তৈরি হয়নি।
            </p>
          )}
        </div>
      ) : null}

      {/* HR Tool */}
      {activeTool === 'hr' ? (
        <div className="p-6 space-y-5">
          <form onSubmit={runHr} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={hrNote}
              onChange={(e) => setHrNote(e.target.value)}
              placeholder="HR ফোকাস (যেমন: Human Calling Agent 1, 2, 3-এর ইনসেন্টিভ ও লেট হাজিরা বিশ্লেষণ)"
              className="flex-1 h-10 px-3.5 text-sm bg-[#F8FAFC] border border-slate-200 rounded-md focus:bg-white focus:border-[#D49B2A] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!canRun || running}
              className="h-10 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#192F52] rounded-md whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {running ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>{running ? 'বিশ্লেষণ চলছে...' : 'HR রিপোর্ট তৈরি করুন'}</span>
            </button>
          </form>

          {latestHr && hrOutput ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[#0F1E36]">{hrOutput.title}</h4>
                <button
                  type="button"
                  onClick={() => void copyText('hr', hrOutput.deliverable_text)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F1E36] border border-slate-200 rounded-md cursor-pointer"
                >
                  {copiedKey === 'hr' ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
                  <span>কপি</span>
                </button>
              </div>
              <div className="bg-[#F8FAFC] border border-slate-200 rounded-md p-4 text-sm text-[#1E293B] whitespace-pre-wrap leading-relaxed">
                {hrOutput.deliverable_text}
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500 py-4 text-center">
              আজকের হাজিরা ও হিউম্যান কলিং পারফরম্যান্স রিপোর্ট তৈরি করতে বাটনে ক্লিক করুন।
            </p>
          )}
        </div>
      ) : null}

      {/* Developer -> QA Chain Tool */}
      {activeTool === 'dev_qa' ? (
        <div className="p-6 space-y-5">
          <form onSubmit={runDevQa} className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <select
              value={scopeId}
              onChange={(e) => setScopeId(e.target.value as DevQaAuditScopeId)}
              className="h-10 px-3 text-xs bg-[#F8FAFC] border border-slate-200 rounded-md text-[#0F1E36] focus:bg-white focus:border-[#D49B2A] focus:outline-none"
            >
              {devQaScopes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.labelBn}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={devFocus}
              onChange={(e) => setDevFocus(e.target.value)}
              placeholder="নির্দিষ্ট ফিচার বা বাগ ফোকাস (ঐচ্ছিক)"
              className="h-10 px-3 text-sm bg-[#F8FAFC] border border-slate-200 rounded-md focus:bg-white focus:border-[#D49B2A] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!canRun || running}
              className="h-10 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#192F52] rounded-md whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {running ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>{running ? 'চেইন চলছে...' : 'Dev স্পেক + QA চেকলিস্ট'}</span>
            </button>
          </form>

          {latestDevQa && devQaParsed ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 p-1 bg-[#F8FAFC] border border-slate-200 rounded-md">
                  <button
                    type="button"
                    onClick={() => setDevQaView('developer')}
                    className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                      devQaView === 'developer' ? 'bg-white text-[#0F1E36] shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    Developer স্পেক
                  </button>
                  <button
                    type="button"
                    onClick={() => setDevQaView('qa')}
                    className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                      devQaView === 'qa' ? 'bg-white text-[#0F1E36] shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    QA চেকলিস্ট
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void copyText('devqa', devQaParsed.deliverable_text)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F1E36] border border-slate-200 rounded-md cursor-pointer"
                >
                  {copiedKey === 'devqa' ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
                  <span>সম্পূর্ণ কপি</span>
                </button>
              </div>
              <div className="bg-[#F8FAFC] border border-slate-200 rounded-md p-4 text-sm text-[#1E293B] whitespace-pre-wrap leading-relaxed">
                {devQaView === 'developer'
                  ? devQaParsed.dev_qa_bundle?.developer_output?.deliverable_text ||
                    devQaParsed.deliverable_text
                  : devQaParsed.dev_qa_bundle?.qa_output?.deliverable_text ||
                    devQaParsed.deliverable_text}
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500 py-4 text-center">
              ১ ক্লিকে Developer স্পেক এবং QA রিগ্রেশন চেকলিস্ট তৈরি করতে অডিট চালান।
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
