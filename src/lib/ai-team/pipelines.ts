import {
  getAdminBundle,
  getAiTeamWorkspaceData,
  recordAuditLog,
  updateLeadRecord,
  upsertAiTaskRecord,
  upsertCallingQueueRecord,
  upsertMarketingPost,
} from '../dataStore';
import type { MetaPlatformPublishOutcome } from '../metaHub';
import { publishOrScheduleSocialChannel } from '../metaPublisher';
import { sanitizeExternalUrl } from '../security';
import {
  buildDailySocialSlots,
  buildWeeklySocialBatchSlots,
  countDailyAutoSocialTasksForDate,
  DAILY_SOCIAL_AUTO_LIMIT,
  getDhakaDateString,
  isDailySocialAutoEnabled,
} from './socialAutomation';
import type {
  AiKnowledgeEntry,
  AiTaskRecord,
  CallingQueueItem,
  Lead,
  MarketingPost,
  SiteSettings,
} from '../types';
import {
  buildClientDossierContext,
  buildDepartmentLiveContext,
  inspectPassportExpiry,
  resolveRegionSubRoleForCountry,
  type OperationalDataSnapshot,
} from './contextBuilder';
import { isGeminiConfigured, runGeminiStructuredAgent } from './geminiClient';
import {
  buildAgentSystemInstruction,
  getAgentById,
  selectRelevantKnowledgeEntries,
  type AiStructuredAgentOutput,
  type GeminiModelTier,
} from './registry';

const HUMAN_CALLING_SLOTS = [
  'Human Calling Agent 1',
  'Human Calling Agent 2',
  'Human Calling Agent 3',
] as const;

export interface PipelineActor {
  email: string;
  name: string;
}

export interface SocialFactoryMetaBundle {
  pipeline: 'social_content_factory';
  source?: 'manual' | 'daily_auto' | 'weekly_batch';
  content_category?: string;
  suggested_schedule_at?: string;
  batch_day?: number;
  batch_id?: string;
  topic: string;
  country: string;
  visaType: string;
  facebook_caption: string;
  instagram_caption: string;
  visual_design_brief: string;
  video_reels_brief: string;
  steps: Array<{
    agentId: string;
    agentNameBn: string;
    title: string;
    summary: string;
    deliverable: string;
  }>;
  meta_publish_log?: Array<{
    publishedAt: string;
    mode: 'publish_now' | 'schedule';
    platforms: ('Facebook' | 'Instagram')[];
    results: MetaPlatformPublishOutcome[];
  }>;
}

export async function loadOperationalSnapshot(): Promise<OperationalDataSnapshot> {
  const [bundle, aiWorkspace] = await Promise.all([getAdminBundle(), getAiTeamWorkspaceData()]);
  return {
    countries: bundle.countries,
    leads: bundle.leads,
    students: bundle.students,
    payments: bundle.payments,
    partnerLedger: bundle.partnerLedger,
    employees: bundle.employees,
    attendance: bundle.attendance,
    aiTasks: aiWorkspace.aiTasks,
    callingQueue: aiWorkspace.callingQueue,
  };
}

/**
 * Pure helper: picks up to `maxBatch` unassigned/new CRM leads not yet in CallingQueue
 * and balances them evenly across Human Calling Agent 1, 2, 3 based on active queue load.
 */
export function selectAndBalanceLeadsForCallingQueue(
  leads: readonly Lead[],
  existingQueue: readonly CallingQueueItem[],
  maxBatch = 5
): Array<{ lead: Lead; assignedHumanAgent: (typeof HUMAN_CALLING_SLOTS)[number] }> {
  const queuedLeadIds = new Set(existingQueue.map((c) => c.lead_id.trim()).filter(Boolean));
  const queuedPhones = new Set(
    existingQueue.map((c) => c.phone.replace(/\D+/g, '')).filter((d) => d.length >= 7)
  );

  const excludedStages = new Set(['Visa Approved', 'Visa Rejected', 'Flown']);
  const candidates = leads.filter((lead) => {
    if (excludedStages.has(lead.stage)) return false;
    if (queuedLeadIds.has(lead.lead_id)) return false;
    const digits = lead.phone.replace(/\D+/g, '');
    if (digits.length >= 7 && queuedPhones.has(digits)) return false;
    // Prefer New Lead / Unassigned / Called leads
    return lead.stage === 'New Lead' || !lead.assigned_to || lead.assigned_to === 'Unassigned';
  });

  // Fallback to any active non-queued lead if no purely New Lead/Unassigned candidates remain
  const pool =
    candidates.length > 0
      ? candidates
      : leads.filter((lead) => {
          if (excludedStages.has(lead.stage)) return false;
          if (queuedLeadIds.has(lead.lead_id)) return false;
          const digits = lead.phone.replace(/\D+/g, '');
          return !(digits.length >= 7 && queuedPhones.has(digits));
        });

  const selected = pool.slice(0, Math.max(1, Math.min(maxBatch, 10)));

  const slotLoads: Record<(typeof HUMAN_CALLING_SLOTS)[number], number> = {
    'Human Calling Agent 1': 0,
    'Human Calling Agent 2': 0,
    'Human Calling Agent 3': 0,
  };
  for (const item of existingQueue) {
    if (
      item.call_status === 'pending' ||
      item.call_status === 'follow_up' ||
      item.call_status === 'called'
    ) {
      const slot = item.assigned_human_agent as (typeof HUMAN_CALLING_SLOTS)[number];
      if (slot in slotLoads) slotLoads[slot] += 1;
    }
  }

  return selected.map((lead) => {
    let bestSlot: (typeof HUMAN_CALLING_SLOTS)[number] = HUMAN_CALLING_SLOTS[0];
    let minLoad = slotLoads[bestSlot];
    for (const slot of HUMAN_CALLING_SLOTS) {
      if (slotLoads[slot] < minLoad) {
        bestSlot = slot;
        minLoad = slotLoads[slot];
      }
    }
    slotLoads[bestSlot] += 1;
    return { lead, assignedHumanAgent: bestSlot };
  });
}

/**
 * Pipeline A: Social Media Content Factory (Researcher -> Content Planner -> Writer -> Designer & Video Editor)
 * Saves consolidated social package in AiTasks with status='needs_approval' ready for Meta publish after approval.
 */
export async function runSocialContentFactoryPipeline(params: {
  topic: string;
  country?: string;
  visaType?: string;
  platformFocus?: string;
  source?: 'manual' | 'daily_auto' | 'weekly_batch';
  contentCategory?: string;
  suggestedScheduleAt?: string;
  batchDay?: number;
  batchId?: string;
  formatNoteBn?: string;
  preloadedSnapshot?: OperationalDataSnapshot;
  preloadedKnowledgeBase?: AiKnowledgeEntry[];
  actor: PipelineActor;
}): Promise<{
  task: AiTaskRecord;
  structured: AiStructuredAgentOutput & { meta_bundle: SocialFactoryMetaBundle };
}> {
  const [snapshot, knowledgeBase] =
    params.preloadedSnapshot && params.preloadedKnowledgeBase
      ? [params.preloadedSnapshot, params.preloadedKnowledgeBase]
      : await Promise.all([
          loadOperationalSnapshot(),
          getAiTeamWorkspaceData().then((w) => w.aiKnowledgeBase),
        ]);

  const kbEntries = selectRelevantKnowledgeEntries(knowledgeBase, {
    country: params.country,
    visaType: params.visaType,
    department: 'sales_marketing',
  });

  const researcher = getAgentById('researcher')!;
  const planner = getAgentById('content_planner')!;
  const writer = getAgentById('writer')!;
  const designer = getAgentById('designer')!;
  const videoEditor = getAgentById('video_editor_main')!;

  const liveMarketingCtx = buildDepartmentLiveContext(researcher, snapshot, {
    country: params.country,
    visaType: params.visaType,
  }).text;

  // Step 1: Researcher
  const researchRes = await runGeminiStructuredAgent({
    model: 'fast',
    systemInstruction: buildAgentSystemInstruction(researcher, { knowledgeEntries: kbEntries }),
    userPrompt: `${liveMarketingCtx}\n\nবিষয়/টপিক: ${params.topic}\nটার্গেট প্ল্যাটফর্ম: ${params.platformFocus || 'Facebook & Instagram'}\n\nএই বিষয়ে বাংলাদেশি ভিসা প্রত্যাশীদের প্রধান প্রশ্ন, ট্রেন্ডিং হুক এবং ৩টি কার্যকর কনটেন্ট অ্যাঙ্গেল তৈরি করো।`,
  });

  // Step 2: Content Planner
  const planRes = await runGeminiStructuredAgent({
    model: 'fast',
    systemInstruction: buildAgentSystemInstruction(planner, { knowledgeEntries: kbEntries }),
    userPrompt: `রিসার্চারের ব্রিফ:\n${researchRes.output.executive_summary}\n${researchRes.output.deliverable_text}\n\nউপরের রিসার্চের ভিত্তিতে Facebook ও Instagram-এর জন্য একটি কনভার্সন-ফোকাসড পোস্ট প্ল্যান, পোস্টের সেরা সময়, CTA এবং হ্যাশট্যাগ কৌশল তৈরি করো।`,
  });

  // Step 3: Writer (Facebook + Instagram ready copy)
  const writerRes = await runGeminiStructuredAgent({
    model: 'fast',
    systemInstruction: buildAgentSystemInstruction(writer, { knowledgeEntries: kbEntries }),
    userPrompt: `কনটেন্ট প্ল্যান:\n${planRes.output.executive_summary}\n${planRes.output.deliverable_text}\n\nWasia World-এর জন্য সরাসরি Facebook ও Instagram-এ প্রকাশ করার উপযোগী একটি সম্পূর্ণ, বিশ্বাসযোগ্য ও আকর্ষণীয় বাংলা/বাইলিঙ্গুয়াল ক্যাপশন (হুক, মূল তথ্য, স্বচ্ছতার বার্তা, CTA ও হ্যাশট্যাগসহ) লিখে দাও। কোনো ভুয়া ভিসা গ্যারান্টি লিখবে না।`,
  });

  // Step 4: Designer + Video Editor in parallel for speed
  const [designRes, videoRes] = await Promise.all([
    runGeminiStructuredAgent({
      model: 'fast',
      systemInstruction: buildAgentSystemInstruction(designer, { knowledgeEntries: kbEntries }),
      userPrompt: `পোস্ট ক্যাপশন:\n${writerRes.output.deliverable_text}\n\nএই পোস্টের জন্য Midnight Navy (#0F1E36) ও Warm Gold (#D49B2A) ব্র্যান্ড প্যালেটে পোস্টার/ক্যারোসেল ভিজ্যুয়াল ডিজাইন ব্রিফ ও হেডলাইন টেক্সট তৈরি করো।`,
    }),
    runGeminiStructuredAgent({
      model: 'fast',
      systemInstruction: buildAgentSystemInstruction(videoEditor, {
        subRoleId: 'reels_editor',
        knowledgeEntries: kbEntries,
      }),
      userPrompt: `পোস্ট ক্যাপশন:\n${writerRes.output.deliverable_text}\n\nএই বিষয়ে (১) ৪৫ সেকেন্ডের Reels শট লিস্ট ও হুক, (২) ইউটিউব লং ভিডিও অ্যাঙ্গেল, এবং (৩) পরিষ্কার বাংলা সাবটাইটেল লাইন তৈরি করো।`,
    }),
  ]);

  const facebookCaption = writerRes.output.deliverable_text || writerRes.output.executive_summary;
  const instagramCaption = writerRes.output.deliverable_text || writerRes.output.executive_summary;

  const metaBundle: SocialFactoryMetaBundle = {
    pipeline: 'social_content_factory',
    source: params.source || 'manual',
    content_category: params.contentCategory || 'ক্যাম্পেইন পোস্ট',
    suggested_schedule_at: params.suggestedScheduleAt,
    batch_day: params.batchDay,
    batch_id: params.batchId,
    topic: params.topic,
    country: params.country || 'Global',
    visaType: params.visaType || 'All Visas',
    facebook_caption: facebookCaption,
    instagram_caption: instagramCaption,
    visual_design_brief: designRes.output.deliverable_text || designRes.output.executive_summary,
    video_reels_brief: videoRes.output.deliverable_text || videoRes.output.executive_summary,
    steps: [
      {
        agentId: 'researcher',
        agentNameBn: researcher.nameBn,
        title: researchRes.output.title,
        summary: researchRes.output.executive_summary,
        deliverable: researchRes.output.deliverable_text,
      },
      {
        agentId: 'content_planner',
        agentNameBn: planner.nameBn,
        title: planRes.output.title,
        summary: planRes.output.executive_summary,
        deliverable: planRes.output.deliverable_text,
      },
      {
        agentId: 'writer',
        agentNameBn: writer.nameBn,
        title: writerRes.output.title,
        summary: writerRes.output.executive_summary,
        deliverable: writerRes.output.deliverable_text,
      },
      {
        agentId: 'designer',
        agentNameBn: designer.nameBn,
        title: designRes.output.title,
        summary: designRes.output.executive_summary,
        deliverable: designRes.output.deliverable_text,
      },
      {
        agentId: 'video_editor_main',
        agentNameBn: videoEditor.nameBn,
        title: videoRes.output.title,
        summary: videoRes.output.executive_summary,
        deliverable: videoRes.output.deliverable_text,
      },
    ],
  };

  const sourcePrefix =
    params.source === 'daily_auto'
      ? '[Daily Auto Social]'
      : params.source === 'weekly_batch'
      ? `[Weekly Batch · দিন ${params.batchDay || 1}]`
      : '[Pipeline A · Social Factory]';

  const consolidated: AiStructuredAgentOutput & { meta_bundle: SocialFactoryMetaBundle } = {
    title:
      params.source === 'daily_auto'
        ? `ডেইলি অটো পোস্ট (${params.contentCategory || 'সোশ্যাল'}): ${params.topic}`
        : `সোশ্যাল কনটেন্ট প্যাকেজ: ${params.topic}`,
    executive_summary: `Researcher → Planner → Writer → Designer & Video Editor চেইন সম্পন্ন হয়েছে${params.formatNoteBn ? ` (${params.formatNoteBn})` : ''}। Facebook ও Instagram-এ প্রকাশযোগ্য ক্যাপশন, ডিজাইন ব্রিফ এবং Reels/Long/Subtitle স্ক্রিপ্ট প্রস্তুত—অ্যাডমিন অনুমোদনের পর সরাসরি Meta-তে পোস্ট বা শিডিউল করা যাবে।`,
    action_items: [
      'নিচের প্রস্তুতকৃত Facebook/Instagram ক্যাপশন ও তথ্য যাচাই করুন',
      'পোস্টার বা রিলস অ্যাসেট লিংক (ঐচ্ছিক) যুক্ত করে "অ্যাপ্রুভ করুন" বাটনে ক্লিক করুন',
      'অনুমোদনের পর "Publish Now to Meta" অথবা "Schedule Date & Time" ব্যবহার করে সরাসরি প্রকাশ বা শিডিউল করুন',
    ],
    risks_or_compliance_flags: [
      ...writerRes.output.risks_or_compliance_flags,
      ...planRes.output.risks_or_compliance_flags,
    ].slice(0, 6),
    deliverable_text: facebookCaption,
    recommended_next_agent: 'Social Moderator (পাবলিশের পর কমেন্ট ও ইনবক্স হ্যান্ডলিং)',
    confidence_note:
      'পাবলিক সোশ্যাল মিডিয়া পোস্ট হিসেবে অ্যাডমিন অনুমোদনের পরই Meta-তে প্রকাশের জন্য উন্মুক্ত হবে।',
    meta_bundle: metaBundle,
  };

  const savedTask = await upsertAiTaskRecord({
    assigned_agent: 'social_media_manager',
    department: 'sales_marketing',
    triggered_by: `${params.actor.name} (${params.actor.email})`,
    input_summary: `${sourcePrefix} ${params.topic}${params.country ? ` · ${params.country}` : ''}${params.visaType ? ` · ${params.visaType}` : ''}`,
    output_json: JSON.stringify(consolidated),
    status: 'needs_approval',
    approval_status: 'pending',
    tokens_or_cost_note: `5-agent chain | ${researchRes.model} -> ${videoRes.model}`,
  });

  await recordAuditLog({
    actor_email: params.actor.email,
    actor_name: params.actor.name,
    action:
      params.source === 'daily_auto'
        ? 'ai_team.daily_auto_social_post'
        : 'ai_team.pipeline_social_factory',
    target: savedTask.id,
    summary: `Ran ${sourcePrefix} for "${params.topic}" -> needs_approval`,
  });

  return { task: savedTask, structured: consolidated };
}

/**
 * Daily Automated Social Content Trigger (2 distinct posts/day with strict daily cost guard).
 * Called by /api/cron/daily-social from Google Apps Script Time-Driven Trigger.
 */
export async function runDailyAutoSocialPipeline(params?: {
  actor?: PipelineActor;
  ignoreToggle?: boolean;
}): Promise<{
  ok: boolean;
  skipped: boolean;
  reason?: string;
  dateBdt: string;
  dailyLimit: number;
  generatedTodayBefore: number;
  generatedNow: number;
  tasks: AiTaskRecord[];
}> {
  const actor: PipelineActor = params?.actor || {
    email: 'cron@wasiaworld.system',
    name: 'Apps Script Daily Social Trigger',
  };
  const now = new Date();
  const dateBdt = getDhakaDateString(now);

  const [bundle, aiWorkspace] = await Promise.all([getAdminBundle(), getAiTeamWorkspaceData()]);
  const generatedTodayBefore = countDailyAutoSocialTasksForDate(aiWorkspace.aiTasks, dateBdt);

  if (!params?.ignoreToggle && !isDailySocialAutoEnabled(bundle.settings)) {
    return {
      ok: true,
      skipped: true,
      reason: 'Auto-Generate Daily Post টগল বর্তমানে বন্ধ আছে।',
      dateBdt,
      dailyLimit: DAILY_SOCIAL_AUTO_LIMIT,
      generatedTodayBefore,
      generatedNow: 0,
      tasks: [],
    };
  }

  if (!isGeminiConfigured()) {
    return {
      ok: false,
      skipped: true,
      reason: 'সার্ভারে GEMINI_API_KEY কনফিগার করা নেই।',
      dateBdt,
      dailyLimit: DAILY_SOCIAL_AUTO_LIMIT,
      generatedTodayBefore,
      generatedNow: 0,
      tasks: [],
    };
  }

  const remaining = Math.max(0, DAILY_SOCIAL_AUTO_LIMIT - generatedTodayBefore);
  if (remaining === 0) {
    return {
      ok: true,
      skipped: true,
      reason: `আজকের দৈনিক লিমিট (${DAILY_SOCIAL_AUTO_LIMIT}/${DAILY_SOCIAL_AUTO_LIMIT}) ইতিমধ্যেই পূর্ণ হয়েছে।`,
      dateBdt,
      dailyLimit: DAILY_SOCIAL_AUTO_LIMIT,
      generatedTodayBefore,
      generatedNow: 0,
      tasks: [],
    };
  }

  const snapshot: OperationalDataSnapshot = {
    countries: bundle.countries,
    leads: bundle.leads,
    students: bundle.students,
    payments: bundle.payments,
    partnerLedger: bundle.partnerLedger,
    employees: bundle.employees,
    attendance: bundle.attendance,
    aiTasks: aiWorkspace.aiTasks,
    callingQueue: aiWorkspace.callingQueue,
  };

  const slots = buildDailySocialSlots({
    countries: bundle.countries,
    knowledgeBase: aiWorkspace.aiKnowledgeBase,
    existingTasks: aiWorkspace.aiTasks,
    date: now,
    count: remaining,
  });

  // Run the remaining daily slots (max 2) in parallel so both complete well within server timeout
  const settled = await Promise.all(
    slots.map((slot) =>
      runSocialContentFactoryPipeline({
        topic: slot.topic,
        country: slot.country,
        visaType: slot.visaType,
        platformFocus: slot.platformFocus,
        source: 'daily_auto',
        contentCategory: slot.contentCategory,
        suggestedScheduleAt: slot.suggestedScheduleAt,
        formatNoteBn: slot.formatNoteBn,
        preloadedSnapshot: snapshot,
        preloadedKnowledgeBase: aiWorkspace.aiKnowledgeBase,
        actor,
      })
    )
  );

  const createdTasks = settled.map((s) => s.task);

  await recordAuditLog({
    actor_email: actor.email,
    actor_name: actor.name,
    action: 'ai_team.daily_social_cron',
    target: dateBdt,
    summary: `Generated ${createdTasks.length} daily auto social post(s) for ${dateBdt} (total today: ${generatedTodayBefore + createdTasks.length}/${DAILY_SOCIAL_AUTO_LIMIT}).`,
  });

  return {
    ok: true,
    skipped: false,
    dateBdt,
    dailyLimit: DAILY_SOCIAL_AUTO_LIMIT,
    generatedTodayBefore,
    generatedNow: createdTasks.length,
    tasks: createdTasks,
  };
}

/**
 * 1-Click Weekly 7-Day Content Batch Generator:
 * Creates 7 varied posts (Informative, Document Guide, FAQ, Program Update, Compliance, Process, CTA)
 * with pre-populated suggested publish dates over the next 7 days, saved as individual needs_approval tasks.
 */
export async function runWeeklySocialBatchPipeline(params: {
  focusCountry?: string;
  focusVisaType?: string;
  platformFocus?: string;
  actor: PipelineActor;
}): Promise<{
  batchId: string;
  tasks: AiTaskRecord[];
}> {
  const [bundle, aiWorkspace] = await Promise.all([getAdminBundle(), getAiTeamWorkspaceData()]);
  const snapshot: OperationalDataSnapshot = {
    countries: bundle.countries,
    leads: bundle.leads,
    students: bundle.students,
    payments: bundle.payments,
    partnerLedger: bundle.partnerLedger,
    employees: bundle.employees,
    attendance: bundle.attendance,
    aiTasks: aiWorkspace.aiTasks,
    callingQueue: aiWorkspace.callingQueue,
  };

  const now = new Date();
  const batchId = `WKB-${getDhakaDateString(now).replace(/-/g, '')}-${Date.now().toString().slice(-4)}`;
  const slots = buildWeeklySocialBatchSlots({
    countries: bundle.countries,
    knowledgeBase: aiWorkspace.aiKnowledgeBase,
    focusCountry: params.focusCountry,
    focusVisaType: params.focusVisaType,
    platformFocus: params.platformFocus,
    startDate: now,
  });

  const planner = getAgentById('content_planner')!;
  const writer = getAgentById('writer')!;
  const designer = getAgentById('designer')!;
  const videoEditor = getAgentById('video_editor_main')!;

  const generateSlotPost = async (slot: (typeof slots)[number]): Promise<AiTaskRecord> => {
    const kbEntries = selectRelevantKnowledgeEntries(aiWorkspace.aiKnowledgeBase, {
      country: slot.country,
      visaType: slot.visaType,
      department: 'sales_marketing',
    });
    const liveCtx = buildDepartmentLiveContext(planner, snapshot, {
      country: slot.country,
      visaType: slot.visaType,
    }).text;

    const writerPrompt = `${liveCtx}

সাপ্তাহিক কনটেন্ট ব্যাচ — দিন ${slot.dayNumber}/৭ (${slot.contentCategory})
দেশ: ${slot.country}
ভিসা ক্যাটাগরি: ${slot.visaType}
প্ল্যাটফর্ম: ${slot.platformFocus}
প্রস্তাবিত প্রকাশের তারিখ ও সময় (BDT): ${slot.suggestedScheduleAt.replace('T', ' ')}
ফরম্যাট গাইড: ${slot.formatNoteBn}
টপিক: ${slot.topic}

Wasia World-এর জন্য সরাসরি Facebook ও Instagram-এ প্রকাশ করার উপযোগী একটি সম্পূর্ণ, বিশ্বাসযোগ্য ও আকর্ষণীয় বাংলা/বাইলিঙ্গুয়াল পোস্ট তৈরি করো।
- deliverable_text: সরাসরি Meta-তে পোস্ট করার মতো সম্পূর্ণ ক্যাপশন (হুক, মূল পয়েন্ট/তথ্য, স্বচ্ছতার বার্তা, CTA ও হ্যাশট্যাগসহ)। কোনো ভুয়া ভিসা গ্যারান্টি লিখবে না।
- action_items: ১ম আইটেমে পোস্টার/ভিজ্যুয়াল ডিজাইন ব্রিফ (Midnight Navy #0F1E36 ও Warm Gold #D49B2A থিমে), ২য় আইটেমে ৩০–৪৫ সেকেন্ডের Reels হুক ও শট আইডিয়া, এবং ৩য় আইটেমে কমেন্ট/ইনবক্স ফলো-আপ নির্দেশনা দাও।`;

    const res = await runGeminiStructuredAgent({
      model: 'fast',
      systemInstruction: buildAgentSystemInstruction(writer, { knowledgeEntries: kbEntries }),
      userPrompt: writerPrompt,
    });

    const caption = res.output.deliverable_text || res.output.executive_summary;
    const designBrief =
      res.output.action_items[0] ||
      `Midnight Navy (#0F1E36) ও Warm Gold (#D49B2A) প্যালেটে "${slot.topic}" শিরোনামে পোস্টার/ক্যারোসেল ডিজাইন।`;
    const reelsBrief =
      res.output.action_items[1] ||
      `৪৫ সেকেন্ডের Reels স্ক্রিপ্ট: ${slot.contentCategory} — ${slot.country} ${slot.visaType}।`;

    const metaBundle: SocialFactoryMetaBundle = {
      pipeline: 'social_content_factory',
      source: 'weekly_batch',
      content_category: slot.contentCategory,
      suggested_schedule_at: slot.suggestedScheduleAt,
      batch_day: slot.dayNumber,
      batch_id: batchId,
      topic: slot.topic,
      country: slot.country,
      visaType: slot.visaType,
      facebook_caption: caption,
      instagram_caption: caption,
      visual_design_brief: designBrief,
      video_reels_brief: reelsBrief,
      steps: [
        {
          agentId: 'content_planner',
          agentNameBn: planner.nameBn,
          title: `দিন ${slot.dayNumber}: ${slot.contentCategory}`,
          summary: `${slot.formatNoteBn} · প্রস্তাবিত সময়: ${slot.suggestedScheduleAt.replace('T', ' ')}`,
          deliverable: slot.topic,
        },
        {
          agentId: 'writer',
          agentNameBn: writer.nameBn,
          title: res.output.title,
          summary: res.output.executive_summary,
          deliverable: caption,
        },
        {
          agentId: 'designer',
          agentNameBn: designer.nameBn,
          title: 'ভিজ্যুয়াল ডিজাইন ব্রিফ',
          summary: designBrief,
          deliverable: designBrief,
        },
        {
          agentId: 'video_editor_main',
          agentNameBn: videoEditor.nameBn,
          title: 'Reels / ভিডিও ব্রিফ',
          summary: reelsBrief,
          deliverable: reelsBrief,
        },
      ],
    };

    const consolidated: AiStructuredAgentOutput & { meta_bundle: SocialFactoryMetaBundle } = {
      title: `দিন ${slot.dayNumber} (${slot.contentCategory}): ${slot.country} ${slot.visaType}`,
      executive_summary: `${res.output.executive_summary} · প্রস্তাবিত শিডিউল: ${slot.suggestedScheduleAt.replace('T', ' ')} (BDT)।`,
      action_items: res.output.action_items,
      risks_or_compliance_flags: res.output.risks_or_compliance_flags,
      deliverable_text: caption,
      recommended_next_agent: 'Social Moderator (অ্যাপ্রুভ ও Meta শিডিউলিং)',
      confidence_note:
        '৭ দিনের কনটেন্ট ব্যাচের অংশ হিসেবে তৈরি — অ্যাপ্রুভ করে প্রস্তাবিত তারিখে Meta-তে শিডিউল বা এখনই প্রকাশ করুন।',
      meta_bundle: metaBundle,
    };

    return upsertAiTaskRecord({
      assigned_agent: 'social_media_manager',
      department: 'sales_marketing',
      triggered_by: `${params.actor.name} (${params.actor.email})`,
      input_summary: `[Weekly Batch · দিন ${slot.dayNumber}/৭ · ${slot.contentCategory}] ${slot.country} ${slot.visaType} · শিডিউল: ${slot.suggestedScheduleAt.replace('T', ' ')}`,
      output_json: JSON.stringify(consolidated),
      status: 'needs_approval',
      approval_status: 'pending',
      tokens_or_cost_note: `Weekly Batch ${batchId} · Day ${slot.dayNumber}/7 · ${res.model}`,
    });
  };

  // Run in two fast parallel waves (4 + 3) so all 7 posts complete smoothly within server timeout
  const wave1 = await Promise.all(slots.slice(0, 4).map(generateSlotPost));
  const wave2 = await Promise.all(slots.slice(4).map(generateSlotPost));
  const createdTasks = [...wave1, ...wave2];

  await recordAuditLog({
    actor_email: params.actor.email,
    actor_name: params.actor.name,
    action: 'ai_team.pipeline_weekly_social_batch',
    target: batchId,
    summary: `Generated 7-day weekly social content batch (${batchId}) with ${createdTasks.length} needs_approval posts.`,
  });

  return { batchId, tasks: createdTasks };
}

/**
 * Publishes or schedules an APPROVED social AI task directly to Facebook / Instagram
 * via existing metaPublisher.ts & metaHub.ts and records it in Marketing posts.
 */
export async function publishApprovedSocialTaskToMeta(params: {
  taskId: string;
  platforms: ('Facebook' | 'Instagram')[];
  mode: 'publish_now' | 'schedule';
  scheduledAt?: string;
  imageUrl?: string;
  customCaption?: string;
  actor: PipelineActor;
}): Promise<{
  ok: boolean;
  results: MetaPlatformPublishOutcome[];
  task: AiTaskRecord;
  marketingPost: MarketingPost;
}> {
  const aiWorkspace = await getAiTeamWorkspaceData();
  const task = aiWorkspace.aiTasks.find((t) => t.id === params.taskId);
  if (!task) {
    throw new Error('নির্বাচিত AI টাস্কটি খুঁজে পাওয়া যায়নি।');
  }
  if (task.approval_status !== 'approved') {
    throw new Error(
      'Meta-তে পোস্ট করার আগে এই কনটেন্টটি অবশ্যই অ্যাডমিন অনুমোদিত (Approved) হতে হবে।'
    );
  }

  const platforms: ('Facebook' | 'Instagram')[] = params.platforms.filter(
    (p): p is 'Facebook' | 'Instagram' => p === 'Facebook' || p === 'Instagram'
  );
  if (platforms.length === 0) {
    throw new Error('অন্তত একটি প্ল্যাটফর্ম (Facebook বা Instagram) নির্বাচন করুন।');
  }

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(task.output_json || '{}') as Record<string, unknown>;
  } catch {
    parsed = {};
  }

  const metaBundle = (parsed.meta_bundle || null) as SocialFactoryMetaBundle | null;
  const title = String(parsed.title || metaBundle?.topic || 'Wasia World Update');
  const caption =
    (params.customCaption || '').trim() ||
    metaBundle?.facebook_caption ||
    String(parsed.deliverable_text || parsed.executive_summary || '').trim();

  if (!caption) {
    throw new Error('প্রকাশ করার মতো কোনো পোস্ট ক্যাপশন পাওয়া যায়নি।');
  }

  const safeImageUrl = sanitizeExternalUrl(params.imageUrl || '');

  // Unified direct Meta publishing & scheduling through metaPublisher.ts
  const publishRes = await publishOrScheduleSocialChannel({
    platforms,
    facebookCaption: caption,
    instagramCaption: metaBundle?.instagram_caption || caption,
    imageUrl: safeImageUrl || undefined,
    mode: params.mode,
    scheduledAt: params.scheduledAt,
  });
  const results = publishRes.results;

  const anyOk = results.some((r) => r.ok);
  const firstOk = results.find((r) => r.ok);

  const marketingPost = await upsertMarketingPost({
    post_id: `MKT-AI-${Date.now().toString().slice(-6)}`,
    scheduled_date:
      params.mode === 'schedule' && params.scheduledAt
        ? params.scheduledAt.slice(0, 10)
        : new Date().toISOString().slice(0, 10),
    platform: platforms[0],
    country_focus: metaBundle?.country || 'Global',
    title,
    caption_brief: caption,
    asset_drive_url: safeImageUrl,
    assigned_to: params.actor.email,
    status: anyOk ? (params.mode === 'schedule' ? 'Scheduled' : 'Published') : 'Failed',
    published_link: firstOk?.publishedLink || '',
    external_post_id: firstOk?.externalPostId || '',
    publish_log: results.map((r) => `${r.platform}: ${r.message}`).join(' | '),
  });

  // Save publish history inside task output_json
  const existingLogs = Array.isArray(metaBundle?.meta_publish_log)
    ? metaBundle.meta_publish_log
    : [];
  const nextParsed = {
    ...parsed,
    meta_bundle: {
      ...(metaBundle || {
        pipeline: 'social_content_factory',
        topic: title,
        country: 'Global',
        visaType: 'All Visas',
        facebook_caption: caption,
        instagram_caption: caption,
        visual_design_brief: '',
        video_reels_brief: '',
        steps: [],
      }),
      meta_publish_log: [
        {
          publishedAt: new Date().toISOString(),
          mode: params.mode,
          platforms,
          results,
        },
        ...existingLogs,
      ].slice(0, 10),
    },
  };

  const updatedTask = await upsertAiTaskRecord({
    ...task,
    output_json: JSON.stringify(nextParsed),
  });

  await recordAuditLog({
    actor_email: params.actor.email,
    actor_name: params.actor.name,
    action: 'ai_team.publish_meta',
    target: task.id,
    summary: `Meta ${params.mode} (${platforms.join(', ')}) for AI task ${task.id} -> ${anyOk ? 'OK' : 'Failed'}`,
  });

  return { ok: anyOk, results, task: updatedTask, marketingPost };
}

/**
 * Pipeline B1: CRM Leads -> Calling Queue Auto-Sync (Max 5 leads balanced across Human Calling Agent 1, 2, 3)
 * Generates personalized Bengali call scripts via Calling Team Lead AI.
 */
export async function runCrmToCallingQueuePipeline(params: {
  maxLeads?: number;
  actor: PipelineActor;
}): Promise<{
  syncedItems: CallingQueueItem[];
  task: AiTaskRecord;
  skippedReason?: string;
}> {
  const [snapshot, aiWorkspace] = await Promise.all([
    loadOperationalSnapshot(),
    getAiTeamWorkspaceData(),
  ]);

  const batchLimit = Math.max(1, Math.min(Number(params.maxLeads || 5), 5));
  const assignments = selectAndBalanceLeadsForCallingQueue(
    snapshot.leads,
    snapshot.callingQueue,
    batchLimit
  );

  if (assignments.length === 0) {
    const emptyOutput: AiStructuredAgentOutput = {
      title: 'CRM → কলিং কিউ সিঙ্ক: কোনো নতুন আন-অ্যাসাইনড লিড নেই',
      executive_summary:
        'বর্তমানে CRM Leads শিটে এমন কোনো নতুন বা আন-অ্যাসাইনড লিড পাওয়া যায়নি যা এখনো CallingQueue-তে যুক্ত হয়নি।',
      action_items: ['নতুন লিড আসার পর আবার এক ক্লিকে সিঙ্ক করুন।'],
      risks_or_compliance_flags: [],
      deliverable_text: 'সব সক্রিয় লিড ইতিমধ্যেই CallingQueue-তে যুক্ত আছে।',
      recommended_next_agent: 'Calling Team Lead',
      confidence_note: 'লাইভ CRM এবং CallingQueue ডেটা মিলিয়ে যাচাই করা হয়েছে।',
    };
    const task = await upsertAiTaskRecord({
      assigned_agent: 'calling_team_lead',
      department: 'sales_marketing',
      triggered_by: `${params.actor.name} (${params.actor.email})`,
      input_summary: '[Pipeline B · CRM → Calling Queue Sync] 0 নতুন লিড',
      output_json: JSON.stringify(emptyOutput),
      status: 'completed',
      approval_status: 'auto',
      tokens_or_cost_note: '0 calls needed',
    });
    return { syncedItems: [], task, skippedReason: 'কোনো নতুন লিড পাওয়া যায়নি।' };
  }

  const callingLeadAgent = getAgentById('calling_team_lead')!;
  const today = new Date().toISOString().slice(0, 10);

  const syncedItems: CallingQueueItem[] = [];
  const summaryBullets: string[] = [];

  for (const { lead, assignedHumanAgent } of assignments) {
    const kbEntries = selectRelevantKnowledgeEntries(aiWorkspace.aiKnowledgeBase, {
      country: lead.target_country,
      visaType: lead.visa_category,
      department: 'sales_marketing',
    });
    const systemInstruction = buildAgentSystemInstruction(callingLeadAgent, {
      knowledgeEntries: kbEntries,
    });

    const scriptResult = await runGeminiStructuredAgent({
      model: 'fast',
      systemInstruction,
      userPrompt: `নতুন CRM লিড তথ্য:
নাম: ${lead.full_name}
দেশ: ${lead.target_country}
ভিসার ধরন: ${lead.visa_category}
প্রোফাইল/শিক্ষা/অভিজ্ঞতা: ${lead.education_or_profile || 'উল্লেখ নেই'}
সোর্স: ${lead.source}
নোট: ${lead.notes || 'নেই'}
অ্যাসাইনকৃত হিউম্যান এজেন্ট: ${assignedHumanAgent}

এই ক্লায়েন্টের জন্য ৩ মিনিটের আন্তরিক, স্বচ্ছ ও কনভার্সন-কেন্দ্রিক বাংলা ফোন কল স্ক্রিপ্ট তৈরি করো (শুভেচ্ছা, ৩টি যাচাই প্রশ্ন, সম্ভাব্য আপত্তির উত্তর ও অফিস অ্যাপয়েন্টমেন্ট ক্লোজিং সহ)।`,
    });

    const item = await upsertCallingQueueRecord({
      date: today,
      lead_id: lead.lead_id,
      client_name: lead.full_name,
      phone: lead.phone,
      visa_type: lead.visa_category || 'Work Visa',
      country: lead.target_country,
      assigned_human_agent: assignedHumanAgent,
      ai_call_script:
        scriptResult.output.deliverable_text || scriptResult.output.executive_summary,
      call_status: 'pending',
      call_notes: `Auto-synced from CRM (${lead.lead_id})`,
    });

    syncedItems.push(item);
    summaryBullets.push(
      `${lead.full_name} (${lead.target_country} · ${lead.visa_category}) → ${assignedHumanAgent}`
    );
  }

  const consolidated: AiStructuredAgentOutput = {
    title: `CRM → কলিং কিউ অটো-সিঙ্ক সম্পন্ন (${syncedItems.length}টি লিড)`,
    executive_summary: `মোট ${syncedItems.length}টি নতুন CRM লিড Human Calling Agent 1, 2 ও 3-এর মধ্যে লোড ব্যালেন্স করে CallingQueue-তে যুক্ত করা হয়েছে এবং প্রতিটির জন্য কাস্টম বাংলা কল স্ক্রিপ্ট জেনারেট করা হয়েছে।`,
    action_items: summaryBullets,
    risks_or_compliance_flags: [],
    deliverable_text: summaryBullets.map((b, i) => `${i + 1}. ${b}`).join('\n'),
    recommended_next_agent: 'Sales Closer (আগ্রহী লিড হ্যান্ডওভারের জন্য)',
    confidence_note: 'CallingQueue ট্যাবে গিয়ে প্রতিটি লিডের কাস্টম বাংলা স্ক্রিপ্ট দেখে কল শুরু করা যাবে।',
  };

  const task = await upsertAiTaskRecord({
    assigned_agent: 'calling_team_lead',
    department: 'sales_marketing',
    triggered_by: `${params.actor.name} (${params.actor.email})`,
    input_summary: `[Pipeline B · CRM → Calling Queue] ${syncedItems.length} লিড সিঙ্ক ও স্ক্রিপ্ট`,
    output_json: JSON.stringify(consolidated),
    status: 'completed',
    approval_status: 'auto',
    tokens_or_cost_note: `${syncedItems.length} leads · fast tier`,
  });

  await recordAuditLog({
    actor_email: params.actor.email,
    actor_name: params.actor.name,
    action: 'ai_team.pipeline_crm_calling_sync',
    target: task.id,
    summary: `Synced ${syncedItems.length} CRM leads into CallingQueue across Human Calling Agents 1-3.`,
  });

  return { syncedItems, task };
}

/**
 * Pipeline B2: Interested CallingQueue item -> 1-click handover to Sales Closer AI
 */
export async function runCallingToCloserHandover(params: {
  callingItemId: string;
  actor: PipelineActor;
}): Promise<{
  item: CallingQueueItem;
  task: AiTaskRecord;
  output: AiStructuredAgentOutput;
}> {
  const [snapshot, aiWorkspace] = await Promise.all([
    loadOperationalSnapshot(),
    getAiTeamWorkspaceData(),
  ]);

  const target = aiWorkspace.callingQueue.find((c) => c.id === params.callingItemId);
  if (!target) {
    throw new Error('নির্বাচিত কলিং কিউ রেকর্ডটি খুঁজে পাওয়া যায়নি।');
  }

  const closerAgent = getAgentById('sales_closer')!;
  const kbEntries = selectRelevantKnowledgeEntries(aiWorkspace.aiKnowledgeBase, {
    country: target.country,
    visaType: target.visa_type,
    department: 'front_desk',
  });

  const dossier = buildClientDossierContext(snapshot, { leadId: target.lead_id || undefined });

  const result = await runGeminiStructuredAgent({
    model: closerAgent.defaultModel,
    systemInstruction: buildAgentSystemInstruction(closerAgent, { knowledgeEntries: kbEntries }),
    userPrompt: `${dossier.lines.join('\n')}

কলিং টিম হ্যান্ডওভার তথ্য:
ক্লায়েন্ট: ${target.client_name} (${target.phone})
লক্ষ্য দেশ: ${target.country || 'উল্লেখ নেই'} | ভিসা: ${target.visa_type}
হিউম্যান কলিং এজেন্ট: ${target.assigned_human_agent}
কলিং নোট: ${target.call_notes || 'আগ্রহী হিসেবে মার্ক করা হয়েছে'}

এই আগ্রহী ক্লায়েন্টের ফাইল ওপেন ও অফিস অ্যাপয়েন্টমেন্ট কনফার্ম করতে (১) হোয়াটসঅ্যাপে পাঠানোর মতো পেশাদার বাংলা ফলো-আপ মেসেজ, (২) কনসালটেটিভ ক্লোজিং চেকলিস্ট এবং (৩) প্রথম মিটিংয়ে যা যা স্বচ্ছভাবে ব্যাখ্যা করতে হবে তা তৈরি করো।`,
  });

  const updatedItem = await upsertCallingQueueRecord({
    ...target,
    call_status: 'handed_to_closer',
    call_notes: [
      target.call_notes,
      `[Sales Closer হ্যান্ডওভার ${new Date().toISOString().slice(0, 10)}]: ${result.output.executive_summary}`,
    ]
      .filter(Boolean)
      .join(' | '),
  });

  if (target.lead_id) {
    const existingLead = snapshot.leads.find((l) => l.lead_id === target.lead_id);
    if (existingLead) {
      await updateLeadRecord({
        lead_id: existingLead.lead_id,
        stage: existingLead.stage === 'New Lead' ? 'Called' : existingLead.stage,
        notes_log: [
          {
            note_id: `NOTE-${Date.now().toString().slice(-5)}`,
            author: 'Sales Closer AI Handover',
            text: result.output.deliverable_text || result.output.executive_summary,
            created_at: new Date().toISOString(),
          },
          ...(existingLead.notes_log || []),
        ],
      });
    }
  }

  const task = await upsertAiTaskRecord({
    assigned_agent: closerAgent.id,
    department: closerAgent.department,
    triggered_by: `${params.actor.name} (${params.actor.email})`,
    input_summary: `[Pipeline B · Closer Handover] ${target.client_name} (${target.country} · ${target.visa_type})`,
    output_json: result.rawJson,
    status: 'completed',
    approval_status: 'auto',
    tokens_or_cost_note: result.tokensOrCostNote,
  });

  await recordAuditLog({
    actor_email: params.actor.email,
    actor_name: params.actor.name,
    action: 'ai_team.pipeline_closer_handover',
    target: task.id,
    summary: `Handed over interested client ${target.client_name} to Sales Closer AI.`,
  });

  return { item: updatedItem, task, output: result.output };
}

/**
 * Pipeline C: Visa File Audit & Fraud/Compliance Screening
 * Chains Visa Counselor -> Regional Country Expert -> Legal & Compliance Agent
 * Checks <6 month passport expiry, document mismatches, fraud red flags & saves with needs_approval.
 */
export async function runVisaAuditCompliancePipeline(params: {
  studentId?: string;
  leadId?: string;
  passportExpiryOverride?: string;
  extraAuditNotes?: string;
  actor: PipelineActor;
}): Promise<{
  task: AiTaskRecord;
  output: AiStructuredAgentOutput;
  passportAudit: ReturnType<typeof inspectPassportExpiry>;
  regionSubRole: string;
}> {
  if (!params.studentId && !params.leadId) {
    throw new Error('অডিট চালানোর জন্য একটি ভিসা ফাইল (Student/Client) অথবা CRM লিড নির্বাচন করুন।');
  }

  const [snapshot, aiWorkspace] = await Promise.all([
    loadOperationalSnapshot(),
    getAiTeamWorkspaceData(),
  ]);

  const dossier = buildClientDossierContext(snapshot, {
    studentId: params.studentId,
    leadId: params.leadId,
  });

  const targetName =
    dossier.matchedStudent?.full_name || dossier.matchedLead?.full_name || 'Unknown Applicant';
  const targetCountry =
    dossier.matchedStudent?.target_country || dossier.matchedLead?.target_country || '';
  const targetVisa =
    dossier.matchedStudent?.visa_type || dossier.matchedLead?.visa_category || '';
  const targetRef =
    dossier.matchedStudent?.student_id || dossier.matchedLead?.lead_id || 'FILE';

  if (!dossier.matchedStudent && !dossier.matchedLead) {
    throw new Error('নির্বাচিত ফাইল বা লিডটি ডাটাবেজে খুঁজে পাওয়া যায়নি।');
  }

  const passportAudit = inspectPassportExpiry(
    dossier.matchedStudent?.passport_no || dossier.matchedLead?.passport_no || '',
    [
      dossier.matchedStudent?.status_note_public || '',
      dossier.matchedLead?.notes || '',
      params.extraAuditNotes || '',
    ].join(' '),
    params.passportExpiryOverride ||
      dossier.matchedStudent?.passport_expiry ||
      dossier.matchedLead?.passport_expiry
  );

  const regionSubRole = resolveRegionSubRoleForCountry(targetCountry);
  const kbEntries = selectRelevantKnowledgeEntries(aiWorkspace.aiKnowledgeBase, {
    country: targetCountry,
    visaType: targetVisa,
    department: 'documentation_visa',
  });

  const counselor = getAgentById('visa_counselor')!;
  const countryExpert = getAgentById('country_experts')!;
  const complianceAgent = getAgentById('legal_compliance_agent')!;

  const dossierBlock = [
    ...dossier.lines,
    `সরাসরি পাসপোর্ট এক্সপায়ারি স্ক্যান: ${passportAudit.summaryBn}`,
    params.extraAuditNotes ? `অতিরিক্ত অডিট নোট: ${params.extraAuditNotes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  // Step 1 + Step 2: Visa Counselor + Regional Country Expert in parallel
  const [counselorRes, expertRes] = await Promise.all([
    runGeminiStructuredAgent({
      model: 'fast',
      systemInstruction: buildAgentSystemInstruction(counselor, { knowledgeEntries: kbEntries }),
      userPrompt: `${dossierBlock}\n\nএই আবেদনকারীর ফাইল, বর্তমান স্টেজ ও চেকলিস্টের ঘাটতি মূল্যায়ন করে পরবর্তী করণীয় সুপারিশ তৈরি করো।`,
    }),
    runGeminiStructuredAgent({
      model: 'fast',
      systemInstruction: buildAgentSystemInstruction(countryExpert, {
        subRoleId: regionSubRole,
        knowledgeEntries: kbEntries,
      }),
      userPrompt: `${dossierBlock}\n\nনির্দিষ্ট দেশ (${targetCountry || 'লক্ষ্য দেশ'}) ও ভিসা (${targetVisa}) এর দূতাবাস নিয়ম অনুযায়ী এই ফাইলে কী কী বিশেষ ডকুমেন্ট, ফিন্যান্সিয়াল শর্ত বা রিজেকশন ঝুঁকি আছে তা চিহ্নিত করো।`,
    }),
  ]);

  // Step 3: Legal & Compliance Agent (Pro model for strict fraud & consistency screening)
  const complianceRes = await runGeminiStructuredAgent({
    model: 'pro',
    systemInstruction: buildAgentSystemInstruction(complianceAgent, {
      knowledgeEntries: kbEntries,
    }),
    userPrompt: `${dossierBlock}

--- ভিসা কাউন্সেলরের মূল্যায়ন ---
${counselorRes.output.executive_summary}
করণীয়: ${counselorRes.output.action_items.join('; ')}

--- কান্ট্রি এক্সপার্টের (${regionSubRole}) মূল্যায়ন ---
${expertRes.output.executive_summary}
ঝুঁকি: ${expertRes.output.risks_or_compliance_flags.join('; ')}

উপরের সম্পূর্ণ ফাইল ও দুই বিশেষজ্ঞের মতামতের ভিত্তিতে চূড়ান্ত ভিসা অডিট ও ফ্রড/কমপ্লায়েন্স স্ক্রিনিং রিপোর্ট তৈরি করো:
১. পাসপোর্ট মেয়াদ ৬ মাসের কম কি না এবং তাৎক্ষণিক পদক্ষেপ।
২. ডকুমেন্টের অসংগতি, ঘাটতি ও নকল/জাল কাগজের সম্ভাব্য রেড-ফ্ল্যাগ যাচাই প্রোটোকল।
৩. অ্যাম্বাসি ফাইলিংয়ের আগে বাধ্যতামূলক পরবর্তী করণীয় তালিকা।`,
  });

  const combinedFlags = [
    ...(passportAudit.isExpired ? ['পাসপোর্টের মেয়াদ উত্তীর্ণ — আবেদন স্থগিত রেখে পাসপোর্ট রিনিউ আবশ্যক।'] : []),
    ...(passportAudit.isUnderSixMonths
      ? [`পাসপোর্টের মেয়াদ ৬ মাসের কম (${passportAudit.monthsRemaining} মাস বাকি) — অ্যাম্বাসি রিজেকশন রিস্ক।`]
      : []),
    ...complianceRes.output.risks_or_compliance_flags,
    ...expertRes.output.risks_or_compliance_flags,
  ].slice(0, 10);

  const consolidated: AiStructuredAgentOutput = {
    title: `ভিসা অডিট ও কমপ্লায়েন্স স্ক্রিনিং: ${targetName} (${targetRef})`,
    executive_summary: complianceRes.output.executive_summary,
    action_items: [
      ...complianceRes.output.action_items,
      ...counselorRes.output.action_items.slice(0, 2),
    ].slice(0, 8),
    risks_or_compliance_flags: combinedFlags,
    deliverable_text: [
      `১) পাসপোর্ট মেয়াদ যাচাই:\n${passportAudit.summaryBn}`,
      `\n২) ভিসা কাউন্সেলর মূল্যায়ন:\n${counselorRes.output.executive_summary}`,
      `\n৩) কান্ট্রি এক্সপার্ট (${regionSubRole}) পর্যালোচনা:\n${expertRes.output.deliverable_text || expertRes.output.executive_summary}`,
      `\n৪) লিগ্যাল ও ফ্রড কমপ্লায়েন্স চূড়ান্ত রিপোর্ট:\n${complianceRes.output.deliverable_text}`,
    ].join('\n'),
    recommended_next_agent:
      complianceRes.output.recommended_next_agent ||
      'Documentation & Visa Manager (চূড়ান্ত ফাইল লজমেন্ট অনুমোদন)',
    confidence_note:
      'কমপ্লায়েন্স ও ফ্রড স্ক্রিনিং রিপোর্ট — অ্যাম্বাসি সাবমিশনের আগে অ্যাডমিনের অনুমোদন বাধ্যতামূলক।',
  };

  const savedTask = await upsertAiTaskRecord({
    assigned_agent: 'legal_compliance_agent',
    department: 'documentation_visa',
    triggered_by: `${params.actor.name} (${params.actor.email})`,
    input_summary: `[Pipeline C · Visa Audit] ${targetRef} ${targetName} (${targetCountry} · ${targetVisa})`,
    output_json: JSON.stringify(consolidated),
    status: 'needs_approval',
    approval_status: 'pending',
    tokens_or_cost_note: `3-agent audit (${regionSubRole}) | ${complianceRes.tokensOrCostNote}`,
  });

  await recordAuditLog({
    actor_email: params.actor.email,
    actor_name: params.actor.name,
    action: 'ai_team.pipeline_visa_audit',
    target: savedTask.id,
    summary: `Ran Pipeline C (Visa Audit & Compliance Screening) for ${targetRef} ${targetName} -> needs_approval`,
  });

  return { task: savedTask, output: consolidated, passportAudit, regionSubRole };
}

/**
 * Checks whether automatic Front Desk AI Triage on new leads is enabled
 * (via env AI_AUTO_TRIAGE_LEADS=true OR persisted SiteSettings toggle).
 */
export function isAutoTriageEnabled(
  settings?: Partial<SiteSettings> | null,
  env: Record<string, string | undefined> = process.env
): boolean {
  const envVal = (env.AI_AUTO_TRIAGE_LEADS || '').trim().toLowerCase();
  if (envVal === 'true' || envVal === '1') return true;
  const settingVal = String(settings?.ai_auto_triage_enabled || '')
    .trim()
    .toLowerCase();
  return settingVal === 'true' || settingVal === '1';
}

/**
 * Pipeline D: Front Desk & Auto-Triage via Main Receptionist AI
 * Classifies incoming lead priority (Hot/Warm/Normal), target desk, and next action.
 */
export async function runFrontDeskAutoTriage(params: {
  lead: Lead;
  triggeredBy: string;
  enforceToggle?: boolean;
  model?: GeminiModelTier;
}): Promise<{ ran: boolean; skippedReason?: string; task?: AiTaskRecord; output?: AiStructuredAgentOutput }> {
  if (!isGeminiConfigured()) {
    return { ran: false, skippedReason: 'GEMINI_API_KEY not configured.' };
  }

  const bundle = await getAdminBundle();
  if (params.enforceToggle && !isAutoTriageEnabled(bundle.settings)) {
    return { ran: false, skippedReason: 'Auto-Triage toggle is disabled.' };
  }

  const aiWorkspace = await getAiTeamWorkspaceData();
  const receptionist = getAgentById('main_receptionist')!;
  const kbEntries: AiKnowledgeEntry[] = selectRelevantKnowledgeEntries(
    aiWorkspace.aiKnowledgeBase,
    {
      country: params.lead.target_country,
      visaType: params.lead.visa_category,
      department: 'front_desk',
    }
  );

  const result = await runGeminiStructuredAgent({
    model: params.model || 'fast',
    systemInstruction: buildAgentSystemInstruction(receptionist, { knowledgeEntries: kbEntries }),
    userPrompt: `নতুন লিড ইনটেক তথ্য:
লিড আইডি: ${params.lead.lead_id}
নাম: ${params.lead.full_name}
ফোন: ${params.lead.phone}
লক্ষ্য দেশ: ${params.lead.target_country}
ভিসার ধরন: ${params.lead.visa_category}
শিক্ষা/অভিজ্ঞতা/প্রোফাইল: ${params.lead.education_or_profile || 'উল্লেখ নেই'}
পাসপোর্ট নম্বর: ${params.lead.passport_no || 'উল্লেখ নেই'}
সোর্স: ${params.lead.source}
আবেদনকারীর নোট: ${params.lead.notes || 'নেই'}

এই নতুন লিডটি প্রাথমিক ট্রায়াজ (Triage) করো:
১. প্রায়োরিটি ক্লাসিফিকেশন (Hot / Warm / Normal) ও তার কারণ।
২. কোন ডিপার্টমেন্ট/এজেন্টের কাছে রাউট হবে (Calling Team Lead / Visa Counselor / Sales Closer)।
৩. হোয়াটসঅ্যাপ বা ফোনে প্রথম ২ মিনিটের মধ্যে পাঠানোর মতো সংক্ষিপ্ত বাংলা ওয়েলকাম ও তথ্য যাচাই বার্তা।`,
  });

  const triageNoteText = `[AI Receptionist Triage] ${result.output.title} — ${result.output.executive_summary}`;
  try {
    await updateLeadRecord({
      lead_id: params.lead.lead_id,
      notes_log: [
        {
          note_id: `AI-TRIAGE-${Date.now().toString().slice(-5)}`,
          author: 'Main Receptionist AI',
          text: triageNoteText,
          created_at: new Date().toISOString(),
        },
        ...(params.lead.notes_log || []),
      ],
    });
  } catch {
    // Non-blocking if lead update fails
  }

  const savedTask = await upsertAiTaskRecord({
    assigned_agent: 'main_receptionist',
    department: 'front_desk',
    triggered_by: params.triggeredBy,
    input_summary: `[Pipeline D · Auto-Triage] ${params.lead.lead_id} ${params.lead.full_name} (${params.lead.target_country} · ${params.lead.visa_category})`,
    output_json: result.rawJson,
    status: 'completed',
    approval_status: 'auto',
    tokens_or_cost_note: result.tokensOrCostNote,
  });

  return { ran: true, task: savedTask, output: result.output };
}
