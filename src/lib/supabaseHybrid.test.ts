import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPublicMediaStoragePath,
  isSupabaseConfigured,
  PUBLIC_MEDIA_BUCKET,
} from './supabaseServer';
import {
  SUPABASE_TABLE_PK,
  toSupabaseAiTaskRow,
  toSupabaseCountryRow,
  toSupabaseSettingsRows,
  toSupabaseStudentRow,
} from './supabaseStore';
import {
  assertPersistentBackendForWrite,
  isPersistentBackendConnected,
} from './dataStore';

test('isSupabaseConfigured requires both NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY', () => {
  assert.equal(isSupabaseConfigured({}), false);
  assert.equal(
    isSupabaseConfigured({ NEXT_PUBLIC_SUPABASE_URL: 'https://demo.supabase.co' }),
    false
  );
  assert.equal(
    isSupabaseConfigured({ SUPABASE_SERVICE_ROLE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9_demo' }),
    false
  );
  assert.equal(
    isSupabaseConfigured({
      NEXT_PUBLIC_SUPABASE_URL: 'https://demo.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9_demo',
    }),
    true
  );
});

test('isPersistentBackendConnected accepts either Supabase or Apps Script and protects strict serverless writes', () => {
  const onlySupabase: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    VERCEL: '1',
    NEXT_PUBLIC_SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9_demo',
  };
  assert.equal(isPersistentBackendConnected(onlySupabase), true);
  assert.doesNotThrow(() => assertPersistentBackendForWrite(onlySupabase));

  const neither: NodeJS.ProcessEnv = { NODE_ENV: 'test', VERCEL: '1' };
  assert.equal(isPersistentBackendConnected(neither), false);
  assert.throws(() => assertPersistentBackendForWrite(neither));
});

test('buildPublicMediaStoragePath sanitizes path traversal and scopes into bucket folders', () => {
  assert.equal(PUBLIC_MEDIA_BUCKET, 'public-media');
  const p = buildPublicMediaStoragePath({
    bucket: 'countries',
    subfolder: '../../etc/passwd',
    fileName: 'germany cover (1).png',
  });
  assert.ok(p.startsWith('countries/'));
  assert.equal(p.includes('..'), false);
  assert.ok(p.endsWith('-germany_cover_1_.png'));
});

test('SUPABASE_TABLE_PK covers all 18 core Wasia World tabs', () => {
  const keys = Object.keys(SUPABASE_TABLE_PK);
  assert.equal(keys.length, 18);
  assert.equal(SUPABASE_TABLE_PK.settings, 'key');
  assert.equal(SUPABASE_TABLE_PK.countries, 'slug');
  assert.equal(SUPABASE_TABLE_PK.leads, 'lead_id');
  assert.equal(SUPABASE_TABLE_PK.students, 'student_id');
  assert.equal(SUPABASE_TABLE_PK.ai_tasks, 'id');
  assert.equal(SUPABASE_TABLE_PK.ai_knowledge_base, 'id');
});

test('Supabase row mappers preserve JSONB arrays and required fields cleanly', () => {
  const countryRow = toSupabaseCountryRow({
    slug: 'germany',
    name_en: 'Germany',
    name_bn: 'জার্মানি',
    region: 'Europe',
    visa_types: 'Student Visa',
    processing_time: '8-12 Weeks',
    tuition_or_fee_range: 'Low Tuition',
    intake_months: 'Apr / Oct',
    short_summary_en: 'Study in Germany',
    short_summary_bn: 'জার্মানিতে পড়াশোনা',
    requirements: ['Valid Passport', 'IELTS 6.0'],
    faqs: [],
    cover_image_url: 'https://demo.supabase.co/storage/v1/object/public/public-media/countries/de.jpg',
    featured: true,
    status: 'Active',
    updated_at: '2026-12-08T10:00:00.000Z',
  });
  assert.deepEqual(countryRow.requirements_json, ['Valid Passport', 'IELTS 6.0']);
  assert.equal(countryRow.featured, true);

  const studentRow = toSupabaseStudentRow({
    student_id: 'STD-2026-101',
    lead_id: 'LD-2026-1001',
    full_name: 'Karim Rahman',
    phone: '01700000000',
    email: 'karim@example.com',
    passport_no: 'A12345678',
    target_country: 'Germany',
    university_or_employer: 'TU Berlin',
    visa_type: 'Student Visa',
    current_stage: 'Visa Approved',
    status_note_public: 'Approved',
    drive_folder_id: 'drv-1',
    drive_folder_url: 'https://drive.google.com/drive/folders/drv-1',
    documents: [],
    checklist: [],
    notes_log: [],
    counselor_email: 'counsellor@wasiaworld.com',
    contract_fee_bdt: 150000,
    created_at: '2026-12-08T10:00:00.000Z',
    updated_at: '2026-12-08T10:00:00.000Z',
  });
  assert.equal(studentRow.student_id, 'STD-2026-101');
  assert.equal(studentRow.contract_fee_bdt, 150000);

  const taskRow = toSupabaseAiTaskRow({
    id: 'AIT-12345',
    created_at: '2026-12-08T10:00:00.000Z',
    assigned_agent: 'social_writer',
    department: 'Social Media',
    triggered_by: 'admin@wasiaworld.com',
    input_summary: 'Daily social post',
    output_json: '{"title":"Test"}',
    status: 'needs_approval',
    approval_status: 'pending',
    tokens_or_cost_note: 'gemini-3-flash-preview',
  });
  assert.equal(taskRow.id, 'AIT-12345');
  assert.equal(taskRow.approval_status, 'pending');

  const settingRows = toSupabaseSettingsRows({ company_name: 'Wasia World' });
  assert.equal(settingRows.length, 1);
  assert.equal(settingRows[0].key, 'company_name');
  assert.equal(settingRows[0].value, 'Wasia World');
});

test('getSessionSecret stays deterministic across serverless instances even without ADMIN_SESSION_SECRET', async () => {
  const { getSessionSecret } = await import('./auth');
  const envA = {
    APPS_SCRIPT_SECRET: 'short123',
    SUPABASE_SERVICE_ROLE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9_demo',
  };
  const s1 = getSessionSecret(envA);
  const s2 = getSessionSecret({ ...envA });
  assert.equal(s1, s2);
  assert.ok(s1.length >= 32);

  const explicit = getSessionSecret({
    ADMIN_SESSION_SECRET: 'my-super-secure-session-secret-key-2026',
  });
  assert.equal(explicit, 'my-super-secure-session-secret-key-2026');
});

