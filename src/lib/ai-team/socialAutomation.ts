import crypto from 'crypto';
import type {
  AiKnowledgeEntry,
  AiTaskRecord,
  CountryProgram,
  SiteSettings,
} from '../types';

export const DAILY_SOCIAL_AUTO_LIMIT = 2;
export const WEEKLY_SOCIAL_BATCH_SIZE = 7;

export interface SocialContentSlot {
  slotIndex: number;
  dayNumber?: number;
  topic: string;
  country: string;
  visaType: string;
  platformFocus: string;
  contentCategory: string;
  formatNoteBn: string;
  suggestedScheduleAt: string; // YYYY-MM-DDTHH:mm (Asia/Dhaka local time)
}

interface ParsedSocialTaskMeta {
  meta_bundle?: {
    source?: string;
    country?: string;
    content_category?: string;
    suggested_schedule_at?: string;
  };
}

/**
 * Formats a Date into Asia/Dhaka calendar date (YYYY-MM-DD) without external timezone deps.
 * Bangladesh Standard Time is fixed UTC+6 (no DST).
 */
export function getDhakaDateString(date: Date = new Date()): string {
  const bdtMs = date.getTime() + 6 * 60 * 60 * 1000;
  return new Date(bdtMs).toISOString().slice(0, 10);
}

/**
 * Produces a YYYY-MM-DDTHH:mm string in Asia/Dhaka (+06:00) for datetime-local prefill.
 */
export function formatDhakaScheduleLocal(
  baseDate: Date,
  daysAhead: number,
  hourBdt: number,
  minuteBdt = 0
): string {
  const bdtBase = new Date(baseDate.getTime() + 6 * 60 * 60 * 1000);
  bdtBase.setUTCDate(bdtBase.getUTCDate() + daysAhead);
  const yyyy = bdtBase.getUTCFullYear();
  const mm = String(bdtBase.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(bdtBase.getUTCDate()).padStart(2, '0');
  const hh = String(Math.max(0, Math.min(23, hourBdt))).padStart(2, '0');
  const min = String(Math.max(0, Math.min(59, minuteBdt))).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

export function isDailySocialAutoEnabled(settings: Partial<SiteSettings> | null | undefined): boolean {
  const raw = String(settings?.ai_daily_social_enabled || '')
    .trim()
    .toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on';
}

/**
 * Timing-safe verification of APPS_SCRIPT_SECRET for the daily cron endpoint.
 */
export function verifyAppsScriptCronSecret(
  providedSecret: string | null | undefined,
  configuredSecret: string | undefined = process.env.APPS_SCRIPT_SECRET
): boolean {
  const cleanProvided = String(providedSecret || '').trim();
  const cleanConfigured = String(configuredSecret || '').trim();
  if (!cleanProvided || !cleanConfigured) return false;

  const hashA = crypto.createHash('sha256').update(cleanProvided).digest();
  const hashB = crypto.createHash('sha256').update(cleanConfigured).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function parseSocialTaskMeta(task: AiTaskRecord): ParsedSocialTaskMeta | null {
  try {
    return JSON.parse(task.output_json || '{}') as ParsedSocialTaskMeta;
  } catch {
    return null;
  }
}

/**
 * Counts how many daily auto-generated social tasks were created on a given Asia/Dhaka date.
 * Enforces the server-side daily cost guard (max 2 auto posts per day).
 */
export function countDailyAutoSocialTasksForDate(
  tasks: readonly AiTaskRecord[],
  dateYmd: string = getDhakaDateString()
): number {
  let count = 0;
  for (const task of tasks) {
    const parsed = parseSocialTaskMeta(task);
    const isDailyAuto =
      parsed?.meta_bundle?.source === 'daily_auto' ||
      task.input_summary.includes('[Daily Auto Social]');
    if (!isDailyAuto) continue;

    const createdMs = Date.parse(task.created_at);
    const taskDateYmd = Number.isFinite(createdMs)
      ? getDhakaDateString(new Date(createdMs))
      : String(task.created_at || '').slice(0, 10);

    if (taskDateYmd === dateYmd) {
      count += 1;
    }
  }
  return count;
}

function getActiveCountryPool(countries: readonly CountryProgram[]): Array<{
  nameEn: string;
  nameBn: string;
  visaTypes: string[];
}> {
  const active = countries.filter((c) => c.status === 'Active');
  if (active.length === 0) {
    return [
      { nameEn: 'Germany', nameBn: 'জার্মানি', visaTypes: ['Work Visa', 'Student Visa'] },
      { nameEn: 'Italy', nameBn: 'ইতালি', visaTypes: ['Work Visa', 'Student Visa'] },
      { nameEn: 'Romania', nameBn: 'রোমানিয়া', visaTypes: ['Work Visa'] },
      { nameEn: 'United Kingdom', nameBn: 'যুক্তরাজ্য', visaTypes: ['Student Visa', 'Tourist Visa'] },
      { nameEn: 'Canada', nameBn: 'কানাডা', visaTypes: ['Student Visa', 'Tourist Visa'] },
      { nameEn: 'Dubai (UAE)', nameBn: 'দুবাই (UAE)', visaTypes: ['Work Visa', 'Tourist Visa'] },
      { nameEn: 'Japan', nameBn: 'জাপান', visaTypes: ['Student Visa', 'Work Visa'] },
    ];
  }

  return active.map((c) => {
    const structuredTypes = Array.isArray(c.visa_programs)
      ? c.visa_programs
          .map((vp) => vp.label_en || vp.category)
          .filter(Boolean)
      : [];
    const csvTypes = String(c.visa_types || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const visaTypes = structuredTypes.length > 0 ? structuredTypes : csvTypes.length > 0 ? csvTypes : ['Work Visa', 'Student Visa'];
    return {
      nameEn: c.name_en,
      nameBn: c.name_bn || c.name_en,
      visaTypes,
    };
  });
}

function pickDaySeed(dateYmd: string): number {
  let hash = 0;
  for (let i = 0; i < dateYmd.length; i += 1) {
    hash = (hash * 31 + dateYmd.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Selects up to 2 distinct daily social content slots (different countries, topics & formats)
 * grounded in active Countries and AiKnowledgeBase entries.
 */
export function buildDailySocialSlots(params: {
  countries: readonly CountryProgram[];
  knowledgeBase: readonly AiKnowledgeEntry[];
  existingTasks: readonly AiTaskRecord[];
  date?: Date;
  count?: number;
}): SocialContentSlot[] {
  const now = params.date || new Date();
  const dateYmd = getDhakaDateString(now);
  const seed = pickDaySeed(dateYmd);
  const pool = getActiveCountryPool(params.countries);
  const activeKb = params.knowledgeBase.filter((k) => k.is_active);
  const slotCount = Math.max(1, Math.min(params.count ?? DAILY_SOCIAL_AUTO_LIMIT, DAILY_SOCIAL_AUTO_LIMIT));

  // Avoid repeating countries from the last 2 auto-generated tasks when pool has alternatives
  const recentAutoCountries = new Set<string>();
  for (const task of params.existingTasks.slice(0, 12)) {
    const parsed = parseSocialTaskMeta(task);
    if (parsed?.meta_bundle?.source === 'daily_auto' && parsed.meta_bundle.country) {
      recentAutoCountries.add(parsed.meta_bundle.country.toLowerCase());
    }
  }

  const orderedPool = [
    ...pool.filter((c) => !recentAutoCountries.has(c.nameEn.toLowerCase())),
    ...pool.filter((c) => recentAutoCountries.has(c.nameEn.toLowerCase())),
  ];

  const dailyBlueprints: Array<{
    category: string;
    platformFocus: string;
    hourBdt: number;
    formatNoteBn: string;
    buildTopic: (countryBn: string, visaType: string, kbHint?: string) => string;
  }> = [
    {
      category: 'প্রোগ্রাম আপডেট ও তথ্যমূলক',
      platformFocus: 'Facebook & Instagram',
      hourBdt: 11,
      formatNoteBn: 'সকালের তথ্যমূলক পোস্টার + Facebook/Instagram ক্যাপশন',
      buildTopic: (countryBn, visaType, kbHint) =>
        `${countryBn} ${visaType} বৈধ আবেদন প্রক্রিয়া, যোগ্যতা ও আপডেট তথ্য${kbHint ? ` (${kbHint})` : ''}`,
    },
    {
      category: 'ডকুমেন্ট গাইড, FAQ ও Reels',
      platformFocus: 'Instagram Reels & Facebook',
      hourBdt: 18,
      formatNoteBn: 'বিকেলের FAQ / ডকুমেন্ট চেকলিস্ট + ৪৫ সেকেন্ডের Reels স্ক্রিপ্ট',
      buildTopic: (countryBn, visaType, kbHint) =>
        `${countryBn} ${visaType} আবশ্যক ডকুমেন্ট চেকলিস্ট, সাধারণ ভুল ও প্রতারণা থেকে সতর্কতা${kbHint ? ` (${kbHint})` : ''}`,
    },
  ];

  const slots: SocialContentSlot[] = [];
  for (let i = 0; i < slotCount; i += 1) {
    const bp = dailyBlueprints[i % dailyBlueprints.length];
    const countryItem = orderedPool[(seed + i) % orderedPool.length];
    const visaType = countryItem.visaTypes[(seed + i) % countryItem.visaTypes.length] || 'Work Visa';
    const matchingKb = activeKb.find(
      (k) =>
        k.country_or_region.toLowerCase().includes(countryItem.nameEn.toLowerCase()) ||
        k.visa_type.toLowerCase().includes(visaType.toLowerCase())
    );

    slots.push({
      slotIndex: i + 1,
      topic: bp.buildTopic(countryItem.nameBn, visaType, matchingKb?.title),
      country: countryItem.nameEn,
      visaType,
      platformFocus: bp.platformFocus,
      contentCategory: bp.category,
      formatNoteBn: bp.formatNoteBn,
      suggestedScheduleAt: formatDhakaScheduleLocal(now, 0, bp.hourBdt, 0),
    });
  }

  return slots;
}

const WEEKLY_DAY_TEMPLATES: Array<{
  dayNumber: number;
  category: string;
  platformFocus: string;
  hourBdt: number;
  formatNoteBn: string;
  buildTopic: (countryBn: string, visaType: string, kbHint?: string) => string;
}> = [
  {
    dayNumber: 1,
    category: 'তথ্যমূলক গাইড',
    platformFocus: 'Facebook & Instagram',
    hourBdt: 11,
    formatNoteBn: 'তথ্যমূলক এডুকেশনাল ক্যারোসেল পোস্ট ও ক্যাপশন',
    buildTopic: (countryBn, visaType, kbHint) =>
      `${countryBn} ${visaType} সম্পূর্ণ তথ্যমূলক গাইড ও যোগ্যতার শর্তাবলি${kbHint ? ` — ${kbHint}` : ''}`,
  },
  {
    dayNumber: 2,
    category: 'ডকুমেন্ট গাইড',
    platformFocus: 'Facebook & Instagram',
    hourBdt: 18,
    formatNoteBn: 'ধাপে ধাপে ডকুমেন্ট চেকলিস্ট পোস্টার ও সেভ-যোগ্য ক্যাপশন',
    buildTopic: (countryBn, visaType) =>
      `${countryBn} ${visaType} ফাইল জমা দেওয়ার আগে আবশ্যক ডকুমেন্ট চেকলিস্ট ও পাসপোর্ট যাচাই`,
  },
  {
    dayNumber: 3,
    category: 'FAQ ও ভুল ধারণা',
    platformFocus: 'Instagram Reels & Facebook',
    hourBdt: 11,
    formatNoteBn: 'শীর্ষ ৫টি সাধারণ প্রশ্নোত্তর (FAQ) + Reels স্ক্রিপ্ট',
    buildTopic: (countryBn, visaType) =>
      `${countryBn} ${visaType} নিয়ে আবেদনকারীদের শীর্ষ ৫টি প্রশ্নোত্তর (FAQ) ও সঠিক তথ্য`,
  },
  {
    dayNumber: 4,
    category: 'প্রোগ্রাম আপডেট',
    platformFocus: 'Facebook & Instagram',
    hourBdt: 18,
    formatNoteBn: 'সক্রিয় প্রোগ্রাম ইনটেক, প্রসেসিং সময় ও ফি-স্বচ্ছতা আপডেট',
    buildTopic: (countryBn, visaType, kbHint) =>
      `${countryBn} ${visaType} সর্বশেষ প্রোগ্রাম আপডেট, প্রসেসিং সময় ও আবেদন প্রস্তুতি${kbHint ? ` — ${kbHint}` : ''}`,
  },
  {
    dayNumber: 5,
    category: 'কমপ্লায়েন্স ও সতর্কতা',
    platformFocus: 'Facebook & Instagram',
    hourBdt: 11,
    formatNoteBn: 'ভুয়া এজেন্ট ও ভিসা প্রতারণা প্রতিরোধে সচেতনতামূলক পোস্ট',
    buildTopic: (countryBn, visaType) =>
      `${countryBn} ${visaType} আবেদনে প্রতারণা এড়ানোর উপায়, আসল কাগজপত্র যাচাই ও Wasia World-এর স্বচ্ছতা`,
  },
  {
    dayNumber: 6,
    category: 'প্রসেস ও ক্যারিয়ার গাইড',
    platformFocus: 'Instagram Reels & Facebook',
    hourBdt: 18,
    formatNoteBn: 'ফাইল অ্যাসেসমেন্ট থেকে ফ্লাইট পর্যন্ত রোডম্যাপ ও Reels ব্রিফ',
    buildTopic: (countryBn, visaType) =>
      `${countryBn} ${visaType} আবেদন থেকে ভিসা স্ট্যাম্পিং পর্যন্ত ধাপে ধাপে রোডম্যাপ`,
  },
  {
    dayNumber: 7,
    category: 'সাপ্তাহিক কাউন্সেলিং ও CTA',
    platformFocus: 'Facebook & Instagram',
    hourBdt: 11,
    formatNoteBn: 'ফ্রি এলিজিবিলিটি অ্যাসেসমেন্ট ও অফিস কাউন্সেলিং বুকিং CTA',
    buildTopic: (countryBn, visaType) =>
      `${countryBn} ${visaType} ফ্রি প্রোফাইল অ্যাসেসমেন্ট ও ঢাকা অফিসে সরাসরি কাউন্সেলিং বুকিং`,
  },
];

/**
 * Generates 7 distinct, balanced slots for the upcoming 7 days (Day 1..7)
 * with pre-populated suggested publish dates/times in Asia/Dhaka time.
 */
export function buildWeeklySocialBatchSlots(params: {
  countries: readonly CountryProgram[];
  knowledgeBase: readonly AiKnowledgeEntry[];
  focusCountry?: string;
  focusVisaType?: string;
  platformFocus?: string;
  startDate?: Date;
}): SocialContentSlot[] {
  const startDate = params.startDate || new Date();
  const pool = getActiveCountryPool(params.countries);
  const activeKb = params.knowledgeBase.filter((k) => k.is_active);
  const cleanFocusCountry = String(params.focusCountry || '').trim();
  const cleanFocusVisa = String(params.focusVisaType || '').trim();
  const cleanPlatform = String(params.platformFocus || '').trim();

  const focusEntry = cleanFocusCountry
    ? pool.find((c) => c.nameEn.toLowerCase() === cleanFocusCountry.toLowerCase()) || {
        nameEn: cleanFocusCountry,
        nameBn: cleanFocusCountry,
        visaTypes: [cleanFocusVisa || 'Work Visa'],
      }
    : null;

  return WEEKLY_DAY_TEMPLATES.map((tpl, idx) => {
    const countryItem = focusEntry || pool[idx % pool.length];
    const visaType =
      cleanFocusVisa || countryItem.visaTypes[idx % countryItem.visaTypes.length] || 'Work Visa';
    const matchingKb = activeKb.find(
      (k) =>
        k.country_or_region.toLowerCase().includes(countryItem.nameEn.toLowerCase()) ||
        k.visa_type.toLowerCase().includes(visaType.toLowerCase())
    );

    return {
      slotIndex: idx + 1,
      dayNumber: tpl.dayNumber,
      topic: tpl.buildTopic(countryItem.nameBn, visaType, matchingKb?.title),
      country: countryItem.nameEn,
      visaType,
      platformFocus: cleanPlatform || tpl.platformFocus,
      contentCategory: tpl.category,
      formatNoteBn: tpl.formatNoteBn,
      suggestedScheduleAt: formatDhakaScheduleLocal(startDate, tpl.dayNumber, tpl.hourBdt, 0),
    };
  });
}
