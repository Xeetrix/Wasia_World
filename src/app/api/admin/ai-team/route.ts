import { NextResponse } from 'next/server';
import { authenticateAdminRequest } from '@/lib/adminAuth';
import {
  deleteAiKnowledgeRecord,
  deleteAiTaskRecord,
  deleteCallingQueueRecord,
  getAdminBundle,
  getAiTeamWorkspaceData,
  recordAuditLog,
  saveSiteSettings,
  updateAiTaskApproval,
  upsertAiKnowledgeRecord,
  upsertAiTaskRecord,
  upsertCallingQueueRecord,
} from '@/lib/dataStore';
import { getSocialIntegrationStatus } from '@/lib/metaPublisher';
import { hasPermission } from '@/lib/permissions';
import { sanitizeUserFacingError } from '@/lib/security';
import { buildDepartmentLiveContext } from '@/lib/ai-team/contextBuilder';
import {
  buildExecutiveMetricsDigest,
  DEV_QA_AUDIT_SCOPES,
  runCeoDailyExecutiveBrief,
  runDevQaSystemAuditChain,
  runFinanceOperationalIntelligence,
  runHrOperationalIntelligence,
  type DevQaAuditScopeId,
} from '@/lib/ai-team/executiveOps';
import {
  formatGeminiErrorBn,
  getConfiguredGeminiModels,
  isGeminiConfigured,
  resolveGeminiModel,
  runGeminiStructuredAgent,
} from '@/lib/ai-team/geminiClient';
import {
  isAutoTriageEnabled,
  loadOperationalSnapshot,
  publishApprovedSocialTaskToMeta,
  runCallingToCloserHandover,
  runCrmToCallingQueuePipeline,
  runFrontDeskAutoTriage,
  runSocialContentFactoryPipeline,
  runVisaAuditCompliancePipeline,
  runWeeklySocialBatchPipeline,
  selectAndBalanceLeadsForCallingQueue,
} from '@/lib/ai-team/pipelines';
import {
  countDailyAutoSocialTasksForDate,
  DAILY_SOCIAL_AUTO_LIMIT,
  getDhakaDateString,
  isDailySocialAutoEnabled,
} from '@/lib/ai-team/socialAutomation';
import {
  AI_AGENT_REGISTRY,
  AI_DEPARTMENTS,
  buildAgentSystemInstruction,
  getAgentById,
  resolveApprovalPolicy,
  selectRelevantKnowledgeEntries,
} from '@/lib/ai-team/registry';
import {
  buildHumanParticipantDirectory,
  canStaffAccessMeeting,
  createHybridMeeting,
  endMeetingAndGenerateMinutes,
  extractMeetingsFromTasks,
  HYBRID_MEETING_PRESETS,
  isHybridMeetingTask,
  postHybridMeetingMessage,
  reopenHybridMeeting,
  updateHybridMeetingRoster,
  type MeetingHumanParticipant,
} from '@/lib/ai-team/meetingRoom';
import {
  analyzeTechIncidentWithAi,
  runDevQaSecurityAuditChain,
  runLiveTechDiagnostics,
  TECH_AUDIT_SCOPES,
  type TechAuditScopeId,
} from '@/lib/ai-team/techOps';
import type {
  AiKnowledgeCategory,
  CallingQueueStatus,
  PermissionKey,
} from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function extractTaskId(payload: Record<string, unknown>): string {
  const candidate = payload.taskId ?? payload.id ?? payload.task_id ?? '';
  return String(candidate).trim();
}

async function authenticateAdmin(request: Request): Promise<
  | {
      ok: true;
      session: { email: string; name: string; role: string };
      permissions: PermissionKey[];
    }
  | { ok: false; response: NextResponse }
> {
  const auth = await authenticateAdminRequest(request);
  if (!auth.ok) return auth;
  return {
    ok: true,
    session: { email: auth.email, name: auth.fullName, role: auth.role },
    permissions: auth.permissions,
  };
}

function serializeAgentsForClient() {
  return AI_AGENT_REGISTRY.map((agent) => ({
    id: agent.id,
    nameEn: agent.nameEn,
    nameBn: agent.nameBn,
    titleEn: agent.titleEn,
    titleBn: agent.titleBn,
    department: agent.department,
    reportsTo: agent.reportsTo,
    defaultModel: agent.defaultModel,
    requiresApproval: agent.requiresApproval,
    approvalReasonBn: agent.approvalReasonBn || '',
    subRoles: agent.subRoles || [],
    humanDirectReports: agent.humanDirectReports || [],
    responsibilitiesBn: agent.responsibilitiesBn,
    quickPrompts: agent.quickPrompts,
  }));
}

export async function GET(request: Request) {
  const auth = await authenticateAdmin(request);
  if (!auth.ok) return auth.response;

  const canView = hasPermission(auth.permissions, [
    'ai_team.view',
    'ai_team.run_tasks',
    'ai_team.approve_tasks',
    'ai_team.calling_queue',
    'ai_team.manage_kb',
  ]);
  if (!canView) {
    return NextResponse.json(
      { ok: false, error: 'Permission denied: AI Team HQ access required.' },
      { status: 403 }
    );
  }

  try {
    const loadStartedAt = Date.now();
    const [workspace, bundle] = await Promise.all([getAiTeamWorkspaceData(), getAdminBundle()]);
    const loadLatencyMs = Date.now() - loadStartedAt;

    const visibleAiTasks = workspace.aiTasks.filter((t) => !isHybridMeetingTask(t));
    const allMeetings = extractMeetingsFromTasks(workspace.aiTasks);
    const accessibleMeetings = allMeetings.filter((m) =>
      canStaffAccessMeeting(m, auth.session.email, auth.session.role, auth.permissions)
    );

    const pendingApprovals = visibleAiTasks.filter(
      (t) => t.status === 'needs_approval' || t.approval_status === 'pending'
    ).length;
    const callingPending = workspace.callingQueue.filter(
      (c) => c.call_status === 'pending' || c.call_status === 'follow_up'
    ).length;
    const activeKbCount = workspace.aiKnowledgeBase.filter((k) => k.is_active).length;

    const autoTriageEnvForced = ['true', '1'].includes(
      (process.env.AI_AUTO_TRIAGE_LEADS || '').trim().toLowerCase()
    );
    const autoTriageEnabled = isAutoTriageEnabled(bundle.settings);
    const dailySocialAutoEnabled = isDailySocialAutoEnabled(bundle.settings);
    const dailyAutoGeneratedToday = countDailyAutoSocialTasksForDate(
      workspace.aiTasks,
      getDhakaDateString()
    );
    const unsyncedCallingLeadsCount = selectAndBalanceLeadsForCallingQueue(
      bundle.leads,
      workspace.callingQueue,
      10
    ).length;

    const executiveMetrics = buildExecutiveMetricsDigest({
      countries: bundle.countries,
      leads: bundle.leads,
      students: bundle.students,
      payments: bundle.payments,
      partnerLedger: bundle.partnerLedger,
      employees: bundle.employees,
      attendance: bundle.attendance,
      aiTasks: visibleAiTasks,
      callingQueue: workspace.callingQueue,
    });

    const techDiagnostics = await runLiveTechDiagnostics({
      runGeminiPing: false,
      preloaded: {
        bundle,
        workspace,
        latencyMs: loadLatencyMs,
      },
    });

    return NextResponse.json(
      {
        ok: true,
        data: {
          currentUser: {
            name: auth.session.name,
            email: auth.session.email,
            role: auth.session.role,
          },
          geminiConfigured: isGeminiConfigured(),
          geminiModels: getConfiguredGeminiModels(),
          connected: workspace.connected,
          metaStatus: getSocialIntegrationStatus(),
          autoTriageEnabled,
          autoTriageEnvForced,
          dailySocialAutoEnabled,
          dailyAutoGeneratedToday,
          dailyAutoLimit: DAILY_SOCIAL_AUTO_LIMIT,
          unsyncedCallingLeadsCount,
          executiveMetrics,
          devQaScopes: DEV_QA_AUDIT_SCOPES,
          techAuditScopes: TECH_AUDIT_SCOPES,
          techDiagnostics,
          departments: AI_DEPARTMENTS,
          agents: serializeAgentsForClient(),
          humanStaffDirectory: buildHumanParticipantDirectory(bundle.employees),
          meetings: accessibleMeetings,
          meetingPresets: HYBRID_MEETING_PRESETS,
          aiTasks: visibleAiTasks,
          callingQueue: workspace.callingQueue,
          aiKnowledgeBase: workspace.aiKnowledgeBase,
          summary: {
            totalAgents: AI_AGENT_REGISTRY.length,
            totalTasks: visibleAiTasks.length,
            pendingApprovals,
            callingPending,
            activeKbCount,
            activeMeetingsCount: accessibleMeetings.filter((m) => m.status === 'active').length,
          },
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[AI Team GET error]', err);
    return NextResponse.json(
      { ok: false, error: sanitizeUserFacingError(err, 'Failed to load AI Team HQ workspace.') },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await authenticateAdmin(request);
  if (!auth.ok) return auth.response;

  let body: { action?: string; payload?: Record<string, unknown> };
  try {
    body = (await request.json()) as { action?: string; payload?: Record<string, unknown> };
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const action = String(body.action || '').trim();
  const payload = body.payload || {};

  try {
    // 1. RUN ANY AI AGENT TASK VIA GEMINI (WITH LIVE DEPARTMENT CONTEXT + CLIENT DOSSIER)
    if (action === 'run_agent') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }

      const agentId = String(payload.agentId || '').trim();
      const promptText = String(payload.prompt || '').trim();
      let country = String(payload.country || '').trim();
      let visaType = String(payload.visaType || '').trim();
      const subRoleId = String(payload.subRoleId || '').trim();
      const studentId = String(payload.studentId || '').trim();
      const leadId = String(payload.leadId || '').trim();
      const includeLiveSnapshot = payload.includeLiveSnapshot !== false;

      const agent = getAgentById(agentId);
      if (!agent) {
        return NextResponse.json({ ok: false, error: 'Invalid AI agent selected.' }, { status: 400 });
      }
      if (!promptText || promptText.length < 4) {
        return NextResponse.json(
          { ok: false, error: 'টাস্কের নির্দেশনা (Prompt) কমপক্ষে ৪ অক্ষরের হতে হবে।' },
          { status: 400 }
        );
      }

      const selected = resolveGeminiModel(
        typeof payload.modelOverride === 'string' ? payload.modelOverride : undefined,
        agent.defaultModel
      );

      const rawHistory = Array.isArray(payload.conversationHistory)
        ? payload.conversationHistory
        : [];
      const historyLines = rawHistory
        .slice(-8)
        .map((entry) => {
          if (!entry || typeof entry !== 'object') return '';
          const rec = entry as { role?: unknown; text?: unknown };
          const roleLabel = rec.role === 'assistant' ? `${agent.nameBn} (আগের উত্তর)` : 'অ্যাডমিন (আগের প্রশ্ন)';
          const text = String(rec.text || '').trim().slice(0, 1200);
          return text ? `${roleLabel}: ${text}` : '';
        })
        .filter(Boolean);

      const workspace = await getAiTeamWorkspaceData();

      let liveContextBlock = '';
      let liveContextLabel = '';
      let selectedSubjectTag = '';

      if (includeLiveSnapshot || studentId || leadId) {
        try {
          const snapshot = await loadOperationalSnapshot();
          const built = buildDepartmentLiveContext(agent, snapshot, {
            studentId: studentId || undefined,
            leadId: leadId || undefined,
            country: country || undefined,
            visaType: visaType || undefined,
          });
          liveContextBlock = built.text;

          if (built.matchedStudent) {
            if (!country) country = built.matchedStudent.target_country;
            if (!visaType) visaType = built.matchedStudent.visa_type;
            selectedSubjectTag = `${built.matchedStudent.student_id} ${built.matchedStudent.full_name}`;
          } else if (built.matchedLead) {
            if (!country) country = built.matchedLead.target_country;
            if (!visaType) visaType = built.matchedLead.visa_category;
            selectedSubjectTag = `${built.matchedLead.lead_id} ${built.matchedLead.full_name}`;
          }

          liveContextLabel = selectedSubjectTag
            ? `${agent.nameBn} + ${selectedSubjectTag}`
            : `${agent.nameBn} (${built.summaryStats.leadsCount} লিড · ${built.summaryStats.studentsCount} ফাইল)`;
        } catch {
          // Proceed cleanly without live snapshot if Google Sheet fetch fails
        }
      }

      const matchedKb = selectRelevantKnowledgeEntries(workspace.aiKnowledgeBase, {
        country,
        visaType,
        department: agent.department,
      });

      const systemInstruction = buildAgentSystemInstruction(agent, {
        subRoleId: subRoleId || undefined,
        knowledgeEntries: matchedKb,
      });

      const contextLines: string[] = [];
      if (country) contextLines.push(`লক্ষ্য দেশ / অঞ্চল: ${country}`);
      if (visaType) contextLines.push(`ভিসার ধরন: ${visaType}`);
      if (liveContextBlock) contextLines.push(liveContextBlock);

      const fullPrompt = [
        contextLines.length > 0 ? `প্রাসঙ্গিক লাইভ অপারেশনাল কনটেক্সট:\n${contextLines.join('\n\n')}` : '',
        historyLines.length > 0
          ? `এই সেশনের আগের কথোপকথনের ধারাবাহিকতা:\n${historyLines.join('\n\n')}`
          : '',
        `অ্যাডমিনের বর্তমান নির্দেশনা:\n${promptText}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const inputSummary = [
        subRoleId ? `[${subRoleId}]` : '',
        selectedSubjectTag ? `[${selectedSubjectTag}]` : '',
        country ? `${country}` : '',
        visaType ? `${visaType}` : '',
        promptText.slice(0, 200),
      ]
        .filter(Boolean)
        .join(' · ');

      try {
        const result = await runGeminiStructuredAgent({
          model: selected.modelId,
          systemInstruction,
          userPrompt: fullPrompt,
        });

        const policy = resolveApprovalPolicy(agent);
        const savedTask = await upsertAiTaskRecord({
          assigned_agent: agent.id,
          department: agent.department,
          triggered_by: `${auth.session.name} (${auth.session.email})`,
          input_summary: inputSummary,
          output_json: result.rawJson,
          status: policy.status,
          approval_status: policy.approvalStatus,
          tokens_or_cost_note: result.tokensOrCostNote,
        });

        await recordAuditLog({
          actor_email: auth.session.email,
          actor_name: auth.session.name,
          action: 'ai_team.run_agent',
          target: savedTask.id,
          summary: `Ran ${agent.nameEn} (${result.model}) -> ${savedTask.status}`,
        });

        return NextResponse.json({
          ok: true,
          task: savedTask,
          parsedOutput: result.output,
          usedKnowledgeCount: matchedKb.length,
          liveContextLabel,
        });
      } catch (geminiErr) {
        const errMessage = formatGeminiErrorBn(geminiErr, selected.modelId);
        const failedTask = await upsertAiTaskRecord({
          assigned_agent: agent.id,
          department: agent.department,
          triggered_by: `${auth.session.name} (${auth.session.email})`,
          input_summary: inputSummary,
          output_json: JSON.stringify({ error: errMessage }),
          status: 'failed',
          approval_status: 'auto',
          tokens_or_cost_note: `${selected.modelId} | failed`,
        });

        return NextResponse.json(
          {
            ok: false,
            error: errMessage,
            task: failedTask,
          },
          { status: isGeminiConfigured() ? 502 : 503 }
        );
      }
    }

    // 1B. PIPELINE A: SOCIAL MEDIA CONTENT FACTORY
    if (action === 'pipeline_social_factory') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      const topic = String(payload.topic || '').trim();
      if (topic.length < 4) {
        return NextResponse.json(
          { ok: false, error: 'সোশ্যাল কনটেন্টের বিষয় বা টপিক কমপক্ষে ৪ অক্ষরের লিখুন।' },
          { status: 400 }
        );
      }
      const res = await runSocialContentFactoryPipeline({
        topic,
        country: typeof payload.country === 'string' ? payload.country.trim() : '',
        visaType: typeof payload.visaType === 'string' ? payload.visaType.trim() : '',
        platformFocus: typeof payload.platformFocus === 'string' ? payload.platformFocus.trim() : '',
        actor: { email: auth.session.email, name: auth.session.name },
      });
      return NextResponse.json({
        ok: true,
        task: res.task,
        parsedOutput: res.structured,
      });
    }

    // 1B-2. PIPELINE A (WEEKLY BATCH): 1-CLICK 7-DAY VARIED SOCIAL CONTENT BATCH
    if (action === 'pipeline_weekly_social_batch') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      if (!isGeminiConfigured()) {
        return NextResponse.json(
          { ok: false, error: 'সার্ভারে GEMINI_API_KEY সেট করা নেই।' },
          { status: 503 }
        );
      }
      const batchRes = await runWeeklySocialBatchPipeline({
        focusCountry: typeof payload.country === 'string' ? payload.country.trim() : '',
        focusVisaType: typeof payload.visaType === 'string' ? payload.visaType.trim() : '',
        platformFocus: typeof payload.platformFocus === 'string' ? payload.platformFocus.trim() : '',
        actor: { email: auth.session.email, name: auth.session.name },
      });
      return NextResponse.json({
        ok: true,
        batchId: batchRes.batchId,
        count: batchRes.tasks.length,
        tasks: batchRes.tasks,
      });
    }

    // 1B-3. TOGGLE AUTO-GENERATE DAILY SOCIAL POST SETTING
    if (action === 'toggle_daily_social_auto') {
      const canToggle = hasPermission(auth.permissions, [
        'ai_team.approve_tasks',
        'settings.view_edit',
      ]);
      if (!canToggle) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Permission denied: ai_team.approve_tasks or settings.view_edit required.',
          },
          { status: 403 }
        );
      }
      const enabled = Boolean(payload.enabled);
      const updatedSettings = await saveSiteSettings({
        ai_daily_social_enabled: enabled ? 'true' : 'false',
      });
      await recordAuditLog({
        actor_email: auth.session.email,
        actor_name: auth.session.name,
        action: 'ai_team.toggle_daily_social_auto',
        target: 'ai_daily_social_enabled',
        summary: `Set Auto-Generate Daily Post (2 posts/day) to ${enabled ? 'ON' : 'OFF'}.`,
      });
      return NextResponse.json({
        ok: true,
        dailySocialAutoEnabled: isDailySocialAutoEnabled(updatedSettings),
      });
    }

    // 1C. PIPELINE A (PUBLISH): PUBLISH OR SCHEDULE APPROVED SOCIAL TASK TO META
    if (action === 'publish_social_to_meta') {
      const canPublish = hasPermission(auth.permissions, [
        'ai_team.approve_tasks',
        'marketing.publish_meta',
      ]);
      if (!canPublish) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Permission denied: ai_team.approve_tasks or marketing.publish_meta required.',
          },
          { status: 403 }
        );
      }
      const taskId = extractTaskId(payload);
      if (!taskId) {
        console.warn('[AI Team API] Task ID is required', {
          action,
          payloadKeys: Object.keys(payload),
          actor: auth.session.email,
        });
        return NextResponse.json({ ok: false, error: 'Task ID is required.' }, { status: 400 });
      }
      const rawPlatforms = Array.isArray(payload.platforms) ? payload.platforms : [];
      const platforms = rawPlatforms.filter(
        (p): p is 'Facebook' | 'Instagram' => p === 'Facebook' || p === 'Instagram'
      );
      const mode: 'publish_now' | 'schedule' =
        payload.mode === 'schedule' ? 'schedule' : 'publish_now';
      const scheduledAt =
        typeof payload.scheduledAt === 'string' ? payload.scheduledAt.trim() : undefined;
      const imageUrl = typeof payload.imageUrl === 'string' ? payload.imageUrl.trim() : undefined;
      const customCaption =
        typeof payload.customCaption === 'string' ? payload.customCaption.trim() : undefined;

      if (mode === 'schedule' && !scheduledAt) {
        return NextResponse.json(
          { ok: false, error: 'শিডিউল পোস্টের জন্য তারিখ ও সময় (Scheduled At) নির্বাচন করুন।' },
          { status: 400 }
        );
      }

      const publishRes = await publishApprovedSocialTaskToMeta({
        taskId,
        platforms,
        mode,
        scheduledAt,
        imageUrl,
        customCaption,
        actor: { email: auth.session.email, name: auth.session.name },
      });

      return NextResponse.json({
        ok: publishRes.ok,
        results: publishRes.results,
        task: publishRes.task,
        marketingPost: publishRes.marketingPost,
        error: publishRes.ok
          ? undefined
          : publishRes.results.map((r) => `${r.platform}: ${r.message}`).join(' | '),
      });
    }

    // 1D. PIPELINE B1: CRM LEAD -> CALLING QUEUE AUTO-SYNC (MAX 5 LEADS)
    if (action === 'pipeline_crm_calling_sync') {
      if (
        !hasPermission(auth.permissions, 'ai_team.calling_queue') ||
        !hasPermission(auth.permissions, 'ai_team.run_tasks')
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Permission denied: ai_team.calling_queue and ai_team.run_tasks required.',
          },
          { status: 403 }
        );
      }
      const maxLeads = Math.max(1, Math.min(Number(payload.maxLeads || 5), 5));
      const syncRes = await runCrmToCallingQueuePipeline({
        maxLeads,
        actor: { email: auth.session.email, name: auth.session.name },
      });
      return NextResponse.json({
        ok: true,
        syncedItems: syncRes.syncedItems,
        task: syncRes.task,
        skippedReason: syncRes.skippedReason,
      });
    }

    // 1E. PIPELINE B2: CALLING QUEUE INTERESTED -> SALES CLOSER HANDOVER
    if (action === 'pipeline_closer_handover') {
      if (
        !hasPermission(auth.permissions, 'ai_team.calling_queue') ||
        !hasPermission(auth.permissions, 'ai_team.run_tasks')
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Permission denied: ai_team.calling_queue and ai_team.run_tasks required.',
          },
          { status: 403 }
        );
      }
      const callingItemId = String(payload.callingItemId || payload.id || '').trim();
      if (!callingItemId) {
        return NextResponse.json(
          { ok: false, error: 'Calling queue item ID is required.' },
          { status: 400 }
        );
      }
      const handoverRes = await runCallingToCloserHandover({
        callingItemId,
        actor: { email: auth.session.email, name: auth.session.name },
      });
      return NextResponse.json({
        ok: true,
        item: handoverRes.item,
        task: handoverRes.task,
        parsedOutput: handoverRes.output,
      });
    }

    // 1F. PIPELINE C: VISA FILE AUDIT & FRAUD/COMPLIANCE SCREENING
    if (action === 'pipeline_visa_audit') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      const studentId = String(payload.studentId || '').trim();
      const leadId = String(payload.leadId || '').trim();
      const passportExpiryOverride = String(payload.passportExpiryOverride || '').trim();
      const extraAuditNotes = String(payload.extraAuditNotes || '').trim();

      if (!studentId && !leadId) {
        return NextResponse.json(
          { ok: false, error: 'একটি ভিসা ফাইল অথবা CRM লিড নির্বাচন করুন।' },
          { status: 400 }
        );
      }

      const auditRes = await runVisaAuditCompliancePipeline({
        studentId: studentId || undefined,
        leadId: leadId || undefined,
        passportExpiryOverride: passportExpiryOverride || undefined,
        extraAuditNotes: extraAuditNotes || undefined,
        actor: { email: auth.session.email, name: auth.session.name },
      });

      return NextResponse.json({
        ok: true,
        task: auditRes.task,
        parsedOutput: auditRes.output,
        passportAudit: auditRes.passportAudit,
        regionSubRole: auditRes.regionSubRole,
      });
    }

    // 1G. PIPELINE D: MANUAL FRONT DESK AUTO-TRIAGE ON A SELECTED LEAD
    if (action === 'pipeline_lead_triage') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      const leadId = String(payload.leadId || '').trim();
      if (!leadId) {
        return NextResponse.json({ ok: false, error: 'Lead ID is required.' }, { status: 400 });
      }
      const bundle = await getAdminBundle();
      const targetLead = bundle.leads.find((l) => l.lead_id === leadId);
      if (!targetLead) {
        return NextResponse.json({ ok: false, error: 'Lead not found.' }, { status: 404 });
      }

      const triageRes = await runFrontDeskAutoTriage({
        lead: targetLead,
        triggeredBy: `${auth.session.name} (${auth.session.email})`,
        enforceToggle: false,
      });

      if (!triageRes.ran) {
        return NextResponse.json(
          { ok: false, error: triageRes.skippedReason || 'Auto-triage could not run.' },
          { status: 503 }
        );
      }

      await recordAuditLog({
        actor_email: auth.session.email,
        actor_name: auth.session.name,
        action: 'ai_team.pipeline_lead_triage',
        target: triageRes.task?.id || leadId,
        summary: `Ran Main Receptionist Triage on lead ${targetLead.lead_id} (${targetLead.full_name}).`,
      });

      return NextResponse.json({
        ok: true,
        task: triageRes.task,
        parsedOutput: triageRes.output,
      });
    }

    // 1H. PIPELINE D: TOGGLE AUTO-TRIAGE SETTING (PERSISTED IN SETTINGS SHEET)
    if (action === 'toggle_auto_triage') {
      const canToggle = hasPermission(auth.permissions, [
        'ai_team.approve_tasks',
        'settings.view_edit',
      ]);
      if (!canToggle) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Permission denied: ai_team.approve_tasks or settings.view_edit required.',
          },
          { status: 403 }
        );
      }
      const enabled = Boolean(payload.enabled);
      const updatedSettings = await saveSiteSettings({
        ai_auto_triage_enabled: enabled ? 'true' : 'false',
      });
      const autoTriageEnvForced = ['true', '1'].includes(
        (process.env.AI_AUTO_TRIAGE_LEADS || '').trim().toLowerCase()
      );
      await recordAuditLog({
        actor_email: auth.session.email,
        actor_name: auth.session.name,
        action: 'ai_team.toggle_auto_triage',
        target: 'SiteSettings.ai_auto_triage_enabled',
        summary: `Set AI Lead Auto-Triage setting to ${enabled ? 'ON' : 'OFF'}.`,
      });
      return NextResponse.json({
        ok: true,
        autoTriageEnabled: isAutoTriageEnabled(updatedSettings),
        autoTriageEnvForced,
      });
    }

    // 1I. EXECUTIVE OPS — AUTOMATED CEO DAILY BRIEFING & ACTION DIGEST
    if (action === 'executive_ceo_brief') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      const focusNote = typeof payload.focusNote === 'string' ? payload.focusNote.trim() : '';
      const briefRes = await runCeoDailyExecutiveBrief({
        focusNote: focusNote || undefined,
        actor: { email: auth.session.email, name: auth.session.name },
      });
      return NextResponse.json({
        ok: true,
        task: briefRes.task,
        parsedOutput: briefRes.output,
        metrics: briefRes.metrics,
      });
    }

    // 1J. EXECUTIVE OPS — FINANCE RECONCILIATION & CASH-FLOW ALERT (NEEDS_APPROVAL)
    if (action === 'executive_finance_intel') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      const focusNote = typeof payload.focusNote === 'string' ? payload.focusNote.trim() : '';
      const finRes = await runFinanceOperationalIntelligence({
        focusNote: focusNote || undefined,
        actor: { email: auth.session.email, name: auth.session.name },
      });
      return NextResponse.json({
        ok: true,
        task: finRes.task,
        parsedOutput: finRes.output,
        metrics: finRes.metrics,
      });
    }

    // 1K. EXECUTIVE OPS — HR ATTENDANCE & HUMAN CALLING TEAM PERFORMANCE NOTE
    if (action === 'executive_hr_intel') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      const focusNote = typeof payload.focusNote === 'string' ? payload.focusNote.trim() : '';
      const hrRes = await runHrOperationalIntelligence({
        focusNote: focusNote || undefined,
        actor: { email: auth.session.email, name: auth.session.name },
      });
      return NextResponse.json({
        ok: true,
        task: hrRes.task,
        parsedOutput: hrRes.output,
        metrics: hrRes.metrics,
      });
    }

    // 1L. EXECUTIVE OPS — DEVELOPER -> QA/TESTER CHAINED SYSTEM AUDIT & FEATURE SPEC
    if (action === 'executive_dev_qa_chain') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      const validScopes = new Set<DevQaAuditScopeId>([
        'full_health',
        'public_forms_tracker',
        'admin_crm_finance',
        'meta_ai_pipelines',
        'custom_feature',
      ]);
      const rawScope = String(payload.scopeId || 'full_health') as DevQaAuditScopeId;
      const scopeId: DevQaAuditScopeId = validScopes.has(rawScope) ? rawScope : 'full_health';
      const focusNote = typeof payload.focusNote === 'string' ? payload.focusNote.trim() : '';

      const chainRes = await runDevQaSystemAuditChain({
        scopeId,
        focusNote: focusNote || undefined,
        actor: { email: auth.session.email, name: auth.session.name },
      });
      return NextResponse.json({
        ok: true,
        task: chainRes.task,
        parsedOutput: chainRes.output,
      });
    }

    // 2. APPROVE OR REJECT AN AI TASK
    if (action === 'approve_task' || action === 'reject_task') {
      if (!hasPermission(auth.permissions, 'ai_team.approve_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.approve_tasks required.' },
          { status: 403 }
        );
      }
      const taskId = extractTaskId(payload);
      if (!taskId) {
        console.warn('[AI Team API] Task ID is required', {
          action,
          payloadKeys: Object.keys(payload),
          actor: auth.session.email,
        });
        return NextResponse.json({ ok: false, error: 'Task ID is required.' }, { status: 400 });
      }
      const decision = action === 'approve_task' ? 'approved' : 'rejected';
      const updated = await updateAiTaskApproval(taskId, decision);
      if (!updated) {
        return NextResponse.json({ ok: false, error: 'AI task not found.' }, { status: 404 });
      }
      await recordAuditLog({
        actor_email: auth.session.email,
        actor_name: auth.session.name,
        action: `ai_team.${action}`,
        target: taskId,
        summary: `Marked AI task ${taskId} (${updated.assigned_agent}) as ${decision}.`,
      });
      return NextResponse.json({ ok: true, task: updated });
    }

    // 3. DELETE AI TASK
    if (action === 'delete_task') {
      if (!hasPermission(auth.permissions, 'ai_team.approve_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.approve_tasks required.' },
          { status: 403 }
        );
      }
      const taskId = extractTaskId(payload);
      if (!taskId) {
        console.warn('[AI Team API] Task ID is required', {
          action,
          payloadKeys: Object.keys(payload),
          actor: auth.session.email,
        });
        return NextResponse.json({ ok: false, error: 'Task ID is required.' }, { status: 400 });
      }
      await deleteAiTaskRecord(taskId);
      await recordAuditLog({
        actor_email: auth.session.email,
        actor_name: auth.session.name,
        action: 'ai_team.delete_task',
        target: taskId,
        summary: `Deleted AI task ${taskId}.`,
      });
      return NextResponse.json({ ok: true, deleted: true });
    }

    // 4. CALLING QUEUE CRUD
    if (action === 'upsert_calling_item') {
      if (!hasPermission(auth.permissions, 'ai_team.calling_queue')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.calling_queue required.' },
          { status: 403 }
        );
      }
      const clientName = String(payload.client_name || '').trim();
      const phone = String(payload.phone || '').trim();
      if (!clientName || !phone) {
        return NextResponse.json(
          { ok: false, error: 'ক্লায়েন্টের নাম ও ফোন নম্বর আবশ্যক।' },
          { status: 400 }
        );
      }
      const saved = await upsertCallingQueueRecord({
        id: typeof payload.id === 'string' ? payload.id : undefined,
        date: typeof payload.date === 'string' ? payload.date : undefined,
        lead_id: typeof payload.lead_id === 'string' ? payload.lead_id : '',
        client_name: clientName,
        phone,
        visa_type: typeof payload.visa_type === 'string' ? payload.visa_type : 'Work Visa',
        country: typeof payload.country === 'string' ? payload.country : '',
        assigned_human_agent:
          typeof payload.assigned_human_agent === 'string'
            ? payload.assigned_human_agent
            : 'Human Calling Agent 1',
        ai_call_script: typeof payload.ai_call_script === 'string' ? payload.ai_call_script : '',
        call_status: (typeof payload.call_status === 'string'
          ? payload.call_status
          : 'pending') as CallingQueueStatus,
        call_notes: typeof payload.call_notes === 'string' ? payload.call_notes : '',
      });
      await recordAuditLog({
        actor_email: auth.session.email,
        actor_name: auth.session.name,
        action: 'ai_team.upsert_calling_item',
        target: saved.id,
        summary: `Updated CallingQueue for ${saved.client_name} (${saved.assigned_human_agent} · ${saved.call_status}).`,
      });
      return NextResponse.json({ ok: true, item: saved });
    }

    if (action === 'delete_calling_item') {
      if (!hasPermission(auth.permissions, 'ai_team.calling_queue')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.calling_queue required.' },
          { status: 403 }
        );
      }
      const id = String(payload.id || '').trim();
      if (!id) {
        return NextResponse.json({ ok: false, error: 'Queue item ID is required.' }, { status: 400 });
      }
      await deleteCallingQueueRecord(id);
      return NextResponse.json({ ok: true, deleted: true });
    }

    // 5. GENERATE AI CALL SCRIPT FOR A SPECIFIC CALLING QUEUE ITEM
    if (action === 'generate_call_script') {
      if (
        !hasPermission(auth.permissions, 'ai_team.calling_queue') ||
        !hasPermission(auth.permissions, 'ai_team.run_tasks')
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Permission denied: ai_team.calling_queue and ai_team.run_tasks required.',
          },
          { status: 403 }
        );
      }
      const itemId = String(payload.id || '').trim();
      const workspace = await getAiTeamWorkspaceData();
      const target = workspace.callingQueue.find((c) => c.id === itemId);
      if (!target) {
        return NextResponse.json(
          { ok: false, error: 'Calling queue item not found.' },
          { status: 404 }
        );
      }
      const leadAgent = getAgentById('calling_team_lead')!;
      const matchedKb = selectRelevantKnowledgeEntries(workspace.aiKnowledgeBase, {
        country: target.country,
        visaType: target.visa_type,
        department: 'sales_marketing',
      });
      const systemInstruction = buildAgentSystemInstruction(leadAgent, {
        knowledgeEntries: matchedKb,
      });
      const userPrompt = `ক্লায়েন্টের নাম: ${target.client_name}
দেশ: ${target.country || 'উল্লেখ নেই'}
ভিসার ধরন: ${target.visa_type || 'উল্লেখ নেই'}
অ্যাসাইনকৃত হিউম্যান কলিং এজেন্ট: ${target.assigned_human_agent}
আগের নোট: ${target.call_notes || 'নেই'}

এই ক্লায়েন্টকে ফোন করার জন্য একটি আন্তরিক, স্বচ্ছ ও সংক্ষিপ্ত বাংলা কলিং স্ক্রিপ্ট তৈরি করো (শুভেচ্ছা, ৩টি যাচাই প্রশ্ন, সম্ভাব্য আপত্তির উত্তর ও অফিস ভিজিট/কাউন্সেলিং বুকিং ক্লোজিং সহ)।`;

      const result = await runGeminiStructuredAgent({
        model: 'fast',
        systemInstruction,
        userPrompt,
      });

      const updatedQueueItem = await upsertCallingQueueRecord({
        ...target,
        ai_call_script: result.output.deliverable_text || result.output.executive_summary,
      });

      const savedTask = await upsertAiTaskRecord({
        assigned_agent: leadAgent.id,
        department: leadAgent.department,
        triggered_by: `${auth.session.name} (${auth.session.email})`,
        input_summary: `কল স্ক্রিপ্ট: ${target.client_name} (${target.country} · ${target.visa_type})`,
        output_json: result.rawJson,
        status: 'completed',
        approval_status: 'auto',
        tokens_or_cost_note: result.tokensOrCostNote,
      });

      return NextResponse.json({
        ok: true,
        item: updatedQueueItem,
        task: savedTask,
      });
    }

    // 6. AI KNOWLEDGE BASE CRUD
    if (action === 'upsert_kb') {
      if (!hasPermission(auth.permissions, 'ai_team.manage_kb')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.manage_kb required.' },
          { status: 403 }
        );
      }
      const title = String(payload.title || '').trim();
      const content = String(payload.content || '').trim();
      if (!title || !content) {
        return NextResponse.json(
          { ok: false, error: 'শিরোনাম ও বিস্তারিত নীতিমালা/তথ্য আবশ্যক।' },
          { status: 400 }
        );
      }
      const saved = await upsertAiKnowledgeRecord({
        id: typeof payload.id === 'string' ? payload.id : undefined,
        category: (typeof payload.category === 'string'
          ? payload.category
          : 'visa_rule') as AiKnowledgeCategory,
        country_or_region:
          typeof payload.country_or_region === 'string' ? payload.country_or_region : 'Global',
        visa_type: typeof payload.visa_type === 'string' ? payload.visa_type : 'All',
        title,
        content,
        last_verified_at:
          typeof payload.last_verified_at === 'string' && payload.last_verified_at.trim()
            ? payload.last_verified_at.trim()
            : new Date().toISOString().slice(0, 10),
        is_active: payload.is_active !== false,
      });

      await recordAuditLog({
        actor_email: auth.session.email,
        actor_name: auth.session.name,
        action: 'ai_team.upsert_kb',
        target: saved.id,
        summary: `Saved AI Knowledge Base entry "${saved.title}" (${saved.category}).`,
      });
      return NextResponse.json({ ok: true, entry: saved });
    }

    if (action === 'delete_kb') {
      if (!hasPermission(auth.permissions, 'ai_team.manage_kb')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.manage_kb required.' },
          { status: 403 }
        );
      }
      const id = String(payload.id || '').trim();
      if (!id) {
        return NextResponse.json({ ok: false, error: 'Knowledge entry ID is required.' }, { status: 400 });
      }
      await deleteAiKnowledgeRecord(id);
      return NextResponse.json({ ok: true, deleted: true });
    }

    // 7. HYBRID AI + HUMAN MEETING ROOM ACTIONS
    if (action === 'create_meeting') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      const title = String(payload.title || '').trim();
      const agenda = String(payload.agenda || '').trim();
      const aiParticipants = Array.isArray(payload.aiParticipants)
        ? payload.aiParticipants.map(String)
        : ['general_manager'];
      const humanParticipants = Array.isArray(payload.humanParticipants)
        ? (payload.humanParticipants as MeetingHumanParticipant[]).map((h) => ({
            id: String(h?.id || ''),
            name: String(h?.name || '').trim(),
            email: String(h?.email || '').trim(),
            role: String(h?.role || 'Staff').trim(),
            department: String(h?.department || 'Operations').trim(),
            phone: h?.phone ? String(h.phone).trim() : '',
            kind: h?.kind === 'calling_agent' ? ('calling_agent' as const) : ('staff' as const),
          })).filter((h) => Boolean(h.name))
        : [];

      const created = await createHybridMeeting({
        title,
        agenda,
        aiParticipants,
        humanParticipants,
        linkedLeadId: typeof payload.linkedLeadId === 'string' ? payload.linkedLeadId : undefined,
        linkedStudentId:
          typeof payload.linkedStudentId === 'string' ? payload.linkedStudentId : undefined,
        linkedCountry: typeof payload.linkedCountry === 'string' ? payload.linkedCountry : undefined,
        actor: {
          name: auth.session.name,
          email: auth.session.email,
          role: auth.session.role,
        },
      });
      return NextResponse.json({ ok: true, meeting: created.meeting });
    }

    if (action === 'update_meeting_roster') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      const meetingId = String(payload.meetingId || '').trim();
      if (!meetingId) {
        return NextResponse.json({ ok: false, error: 'Meeting ID is required.' }, { status: 400 });
      }
      const aiParticipants = Array.isArray(payload.aiParticipants)
        ? payload.aiParticipants.map(String)
        : ['general_manager'];
      const humanParticipants = Array.isArray(payload.humanParticipants)
        ? (payload.humanParticipants as MeetingHumanParticipant[]).map((h) => ({
            id: String(h?.id || ''),
            name: String(h?.name || '').trim(),
            email: String(h?.email || '').trim(),
            role: String(h?.role || 'Staff').trim(),
            department: String(h?.department || 'Operations').trim(),
            phone: h?.phone ? String(h.phone).trim() : '',
            kind: h?.kind === 'calling_agent' ? ('calling_agent' as const) : ('staff' as const),
          })).filter((h) => Boolean(h.name))
        : [];

      const updated = await updateHybridMeetingRoster({
        meetingId,
        aiParticipants,
        humanParticipants,
        linkedLeadId: typeof payload.linkedLeadId === 'string' ? payload.linkedLeadId : undefined,
        linkedStudentId:
          typeof payload.linkedStudentId === 'string' ? payload.linkedStudentId : undefined,
        linkedCountry: typeof payload.linkedCountry === 'string' ? payload.linkedCountry : undefined,
        actor: { name: auth.session.name, email: auth.session.email },
      });
      return NextResponse.json({ ok: true, meeting: updated.meeting });
    }

    if (action === 'post_meeting_message') {
      const canParticipate = hasPermission(auth.permissions, ['ai_team.view', 'ai_team.run_tasks']);
      if (!canParticipate) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: AI Team meeting access required.' },
          { status: 403 }
        );
      }
      const meetingId = String(payload.meetingId || '').trim();
      const message = String(payload.message || '').trim();
      const mode = payload.mode === 'human_note' ? 'human_note' : 'ai_assisted';
      if (!meetingId || !message) {
        return NextResponse.json(
          { ok: false, error: 'মিটিং আইডি এবং বার্তা উভয়ই আবশ্যক।' },
          { status: 400 }
        );
      }
      const res = await postHybridMeetingMessage({
        meetingId,
        message,
        mode,
        targetAgentId: typeof payload.targetAgentId === 'string' ? payload.targetAgentId : undefined,
        modelTier: payload.modelTier === 'pro' ? 'pro' : payload.modelTier === 'fast' ? 'fast' : undefined,
        includeLiveContext: payload.includeLiveContext !== false,
        actor: {
          name: auth.session.name,
          email: auth.session.email,
          role: auth.session.role,
        },
        permissions: auth.permissions,
      });
      return NextResponse.json({
        ok: true,
        meeting: res.meeting,
        newMessages: res.newMessages,
        routedMode: res.routedMode,
        truncatedMentions: res.truncatedMentions,
      });
    }

    if (action === 'end_meeting_generate_minutes') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      const meetingId = String(payload.meetingId || '').trim();
      if (!meetingId) {
        return NextResponse.json({ ok: false, error: 'Meeting ID is required.' }, { status: 400 });
      }
      const res = await endMeetingAndGenerateMinutes({
        meetingId,
        actor: {
          name: auth.session.name,
          email: auth.session.email,
          role: auth.session.role,
        },
        permissions: auth.permissions,
      });
      return NextResponse.json({
        ok: true,
        meeting: res.meeting,
        minutes: res.minutes,
        minutesTask: res.minutesTask,
      });
    }

    if (action === 'reopen_meeting') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      const meetingId = String(payload.meetingId || '').trim();
      if (!meetingId) {
        return NextResponse.json({ ok: false, error: 'Meeting ID is required.' }, { status: 400 });
      }
      const res = await reopenHybridMeeting({
        meetingId,
        actor: { name: auth.session.name, email: auth.session.email },
      });
      return NextResponse.json({ ok: true, meeting: res.meeting });
    }

    // 8. UPGRADED TECH & ENGINEERING COMMAND ACTIONS
    if (action === 'run_tech_diagnostics') {
      const runGeminiPing = payload.runGeminiPing === true;
      if (runGeminiPing && !hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required for live Gemini ping.' },
          { status: 403 }
        );
      }
      if (!hasPermission(auth.permissions, ['ai_team.view', 'ai_team.run_tasks'])) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: AI Team access required.' },
          { status: 403 }
        );
      }
      const report = await runLiveTechDiagnostics({ runGeminiPing });
      return NextResponse.json({ ok: true, diagnostics: report });
    }

    if (action === 'analyze_tech_incident') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      const incidentTitle = String(payload.incidentTitle || '').trim();
      const incidentDetail = String(payload.incidentDetail || '').trim();
      if (!incidentTitle || !incidentDetail) {
        return NextResponse.json(
          { ok: false, error: 'বিশ্লেষণের জন্য এরর শিরোনাম ও বিবরণ আবশ্যক।' },
          { status: 400 }
        );
      }
      const res = await analyzeTechIncidentWithAi({
        incidentTitle,
        incidentDetail,
        actor: { name: auth.session.name, email: auth.session.email },
      });
      return NextResponse.json({ ok: true, task: res.task, output: res.output });
    }

    if (action === 'run_dev_qa_security_chain') {
      if (!hasPermission(auth.permissions, 'ai_team.run_tasks')) {
        return NextResponse.json(
          { ok: false, error: 'Permission denied: ai_team.run_tasks required.' },
          { status: 403 }
        );
      }
      const scopeId = String(payload.scopeId || 'full_health').trim() as TechAuditScopeId;
      const focusNote = String(payload.focusNote || '').trim();
      const res = await runDevQaSecurityAuditChain({
        scopeId,
        focusNote,
        actor: { name: auth.session.name, email: auth.session.email },
      });
      return NextResponse.json({ ok: true, task: res.task, output: res.output });
    }

    return NextResponse.json({ ok: false, error: `Unknown AI Team action: ${action}` }, { status: 400 });
  } catch (err) {
    console.error('[AI Team POST error]', action, err);
    const rawMsg = err instanceof Error ? err.message : '';
    const friendly =
      rawMsg.includes('{') ||
      /404|403|429|NOT_FOUND|PERMISSION_DENIED|RESOURCE_EXHAUSTED|gemini/i.test(rawMsg)
        ? formatGeminiErrorBn(err)
        : sanitizeUserFacingError(err, 'AI Team অ্যাকশন সম্পন্ন করতে সমস্যা হয়েছে।');
    return NextResponse.json({ ok: false, error: friendly }, { status: 500 });
  }
}
