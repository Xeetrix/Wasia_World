import assert from 'node:assert/strict';
import test from 'node:test';
import type { AiKnowledgeEntry, AiTaskRecord, CountryProgram } from '../types';
import {
  buildDailySocialSlots,
  buildWeeklySocialBatchSlots,
  countDailyAutoSocialTasksForDate,
  DAILY_SOCIAL_AUTO_LIMIT,
  getDhakaDateString,
  isDailySocialAutoEnabled,
  verifyAppsScriptCronSecret,
  WEEKLY_SOCIAL_BATCH_SIZE,
} from './socialAutomation';

const SAMPLE_COUNTRIES: CountryProgram[] = [
  {
    slug: 'germany',
    name_en: 'Germany',
    name_bn: 'জার্মানি',
    region: 'Europe',
    visa_types: 'Work Visa, Student Visa',
    processing_time: '3-5 months',
    tuition_or_fee_range: 'Low/Free',
    intake_months: 'Apr, Oct',
    short_summary_en: 'Germany visas',
    short_summary_bn: 'জার্মানি ভিসা',
    requirements: [],
    faqs: [],
    cover_image_url: '',
    featured: true,
    status: 'Active',
    updated_at: '2026-12-01T00:00:00.000Z',
  },
  {
    slug: 'italy',
    name_en: 'Italy',
    name_bn: 'ইতালি',
    region: 'Europe',
    visa_types: 'Work Visa, Student Visa',
    processing_time: '2-4 months',
    tuition_or_fee_range: 'Moderate',
    intake_months: 'Sep',
    short_summary_en: 'Italy visas',
    short_summary_bn: 'ইতালি ভিসা',
    requirements: [],
    faqs: [],
    cover_image_url: '',
    featured: true,
    status: 'Active',
    updated_at: '2026-12-01T00:00:00.000Z',
  },
  {
    slug: 'romania',
    name_en: 'Romania',
    name_bn: 'রোমানিয়া',
    region: 'Europe',
    visa_types: 'Work Visa',
    processing_time: '3-4 months',
    tuition_or_fee_range: 'Standard',
    intake_months: 'Rolling',
    short_summary_en: 'Romania work permits',
    short_summary_bn: 'রোমানিয়া ওয়ার্ক পারমিট',
    requirements: [],
    faqs: [],
    cover_image_url: '',
    featured: false,
    status: 'Active',
    updated_at: '2026-12-01T00:00:00.000Z',
  },
];

const SAMPLE_KB: AiKnowledgeEntry[] = [
  {
    id: 'KB-1',
    category: 'visa_rule',
    country_or_region: 'Germany',
    visa_type: 'Work Visa',
    title: 'জার্মানি জব সিকার ও ওয়ার্ক পারমিট আপডেট',
    content: 'বৈধ অফার লেটার ও পাসপোর্টের কমপক্ষে ১ বছর মেয়াদ থাকতে হবে।',
    last_verified_at: '2026-12-01',
    is_active: true,
  },
];

test('verifyAppsScriptCronSecret enforces timing-safe exact match and rejects empty values', () => {
  assert.equal(verifyAppsScriptCronSecret('my-secret-123', 'my-secret-123'), true);
  assert.equal(verifyAppsScriptCronSecret('my-secret-124', 'my-secret-123'), false);
  assert.equal(verifyAppsScriptCronSecret('', 'my-secret-123'), false);
  assert.equal(verifyAppsScriptCronSecret('my-secret-123', ''), false);
  assert.equal(verifyAppsScriptCronSecret(null, 'my-secret-123'), false);
});

test('isDailySocialAutoEnabled defaults to false and respects SiteSettings toggle', () => {
  assert.equal(isDailySocialAutoEnabled({}), false);
  assert.equal(isDailySocialAutoEnabled({ ai_daily_social_enabled: 'false' }), false);
  assert.equal(isDailySocialAutoEnabled({ ai_daily_social_enabled: 'true' }), true);
  assert.equal(isDailySocialAutoEnabled({ ai_daily_social_enabled: '1' }), true);
});

test('countDailyAutoSocialTasksForDate enforces daily cost guard for Asia/Dhaka calendar day', () => {
  const targetDate = '2026-12-08';
  const tasks: AiTaskRecord[] = [
    {
      id: 'AIT-1',
      created_at: '2026-12-08T03:00:00.000Z', // 09:00 BDT on 2026-12-08
      assigned_agent: 'social_media_manager',
      department: 'sales_marketing',
      triggered_by: 'Apps Script',
      input_summary: '[Daily Auto Social] Post 1',
      output_json: JSON.stringify({ meta_bundle: { source: 'daily_auto', country: 'Germany' } }),
      status: 'needs_approval',
      approval_status: 'pending',
      tokens_or_cost_note: '',
    },
    {
      id: 'AIT-2',
      created_at: '2026-12-08T03:05:00.000Z', // 09:05 BDT on 2026-12-08
      assigned_agent: 'social_media_manager',
      department: 'sales_marketing',
      triggered_by: 'Apps Script',
      input_summary: '[Daily Auto Social] Post 2',
      output_json: JSON.stringify({ meta_bundle: { source: 'daily_auto', country: 'Italy' } }),
      status: 'needs_approval',
      approval_status: 'pending',
      tokens_or_cost_note: '',
    },
    {
      id: 'AIT-3',
      created_at: '2026-12-08T04:00:00.000Z', // Manual post should not count toward daily auto cap
      assigned_agent: 'social_media_manager',
      department: 'sales_marketing',
      triggered_by: 'Admin',
      input_summary: '[Pipeline A · Social Factory] Manual Post',
      output_json: JSON.stringify({ meta_bundle: { source: 'manual', country: 'Romania' } }),
      status: 'needs_approval',
      approval_status: 'pending',
      tokens_or_cost_note: '',
    },
    {
      id: 'AIT-4',
      created_at: '2026-12-07T03:00:00.000Z', // Previous day
      assigned_agent: 'social_media_manager',
      department: 'sales_marketing',
      triggered_by: 'Apps Script',
      input_summary: '[Daily Auto Social] Yesterday',
      output_json: JSON.stringify({ meta_bundle: { source: 'daily_auto', country: 'Germany' } }),
      status: 'needs_approval',
      approval_status: 'pending',
      tokens_or_cost_note: '',
    },
  ];

  assert.equal(DAILY_SOCIAL_AUTO_LIMIT, 2);
  assert.equal(countDailyAutoSocialTasksForDate(tasks, targetDate), 2);
  assert.equal(countDailyAutoSocialTasksForDate(tasks, '2026-12-07'), 1);
  assert.equal(getDhakaDateString(new Date('2026-12-08T19:00:00.000Z')), '2026-12-09');
});

test('buildDailySocialSlots returns 2 distinct topics, categories, and schedules', () => {
  const slots = buildDailySocialSlots({
    countries: SAMPLE_COUNTRIES,
    knowledgeBase: SAMPLE_KB,
    existingTasks: [],
    date: new Date('2026-12-08T03:00:00.000Z'),
  });

  assert.equal(slots.length, 2);
  assert.notEqual(slots[0].contentCategory, slots[1].contentCategory);
  assert.notEqual(slots[0].country, slots[1].country);
  assert.match(slots[0].suggestedScheduleAt, /^2026-12-08T11:00$/);
  assert.match(slots[1].suggestedScheduleAt, /^2026-12-08T18:00$/);
});

test('buildWeeklySocialBatchSlots generates 7 varied posts across the upcoming 7 days', () => {
  const slots = buildWeeklySocialBatchSlots({
    countries: SAMPLE_COUNTRIES,
    knowledgeBase: SAMPLE_KB,
    startDate: new Date('2026-12-08T03:00:00.000Z'),
  });

  assert.equal(slots.length, WEEKLY_SOCIAL_BATCH_SIZE);
  const categories = new Set(slots.map((s) => s.contentCategory));
  assert.equal(categories.size, 7);
  const dates = new Set(slots.map((s) => s.suggestedScheduleAt.slice(0, 10)));
  assert.equal(dates.size, 7);
  assert.equal(slots[0].dayNumber, 1);
  assert.equal(slots[0].suggestedScheduleAt.slice(0, 10), '2026-12-09');
  assert.equal(slots[6].dayNumber, 7);
  assert.equal(slots[6].suggestedScheduleAt.slice(0, 10), '2026-12-15');
});
