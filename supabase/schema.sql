-- ============================================================================
-- Wasia World — Supabase (PostgreSQL) Master Schema, RLS & Storage Setup (v3.0)
-- ============================================================================
-- নির্দেশনা:
-- ১. আপনার Supabase ড্যাশবোর্ডে SQL Editor -> New Query খুলুন।
-- ২. এই পুরো ফাইলটি কপি করে পেস্ট করুন এবং "Run" বাটনে ক্লিক করুন।
-- ৩. এটি একসাথে:
--    - ১৮টি কোর বিজনেস টেবিল (JSONB কলাম ও ফাস্ট ইনডেক্সসহ)
--    - ২টি সাপোর্ট টেবিল (sync_queue এবং media_assets)
--    - সব ২০টি টেবিলে Row Level Security (RLS) পলিসি
--    - ১টি পাবলিক মিডিয়া Storage বকেট ('public-media') তৈরি করবে।
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. CORE 18 TABLES (Matching Wasia World Google Sheet Tabs 1:1)
-- ----------------------------------------------------------------------------

-- 1.1 Settings
CREATE TABLE IF NOT EXISTS public.settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  value_bn TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'general',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.2 Countries & Visa Programs
CREATE TABLE IF NOT EXISTS public.countries (
  slug TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_bn TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  visa_types TEXT NOT NULL DEFAULT '',
  processing_time TEXT NOT NULL DEFAULT '',
  tuition_or_fee_range TEXT NOT NULL DEFAULT '',
  intake_months TEXT NOT NULL DEFAULT '',
  short_summary_en TEXT NOT NULL DEFAULT '',
  short_summary_bn TEXT NOT NULL DEFAULT '',
  requirements_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  faqs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  cover_image_url TEXT NOT NULL DEFAULT '',
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'Active',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  visa_programs_json JSONB NOT NULL DEFAULT '[]'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_countries_status_featured ON public.countries (status, featured);

-- 1.3 Leads (CRM)
CREATE TABLE IF NOT EXISTS public.leads (
  lead_id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  passport_no TEXT NOT NULL DEFAULT '',
  target_country TEXT NOT NULL DEFAULT '',
  visa_category TEXT NOT NULL DEFAULT '',
  education_or_profile TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'Website',
  stage TEXT NOT NULL DEFAULT 'New Lead',
  assigned_to TEXT NOT NULL DEFAULT '',
  next_followup_date TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes_log_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  partner_id TEXT NOT NULL DEFAULT '',
  partner_name TEXT NOT NULL DEFAULT '',
  contract_fee_bdt NUMERIC(12, 2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_leads_stage_created ON public.leads (stage, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_phone ON public.leads (phone);
CREATE INDEX IF NOT EXISTS idx_leads_partner_id ON public.leads (partner_id);

-- 1.4 Students / Visa Client Files
CREATE TABLE IF NOT EXISTS public.students (
  student_id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL DEFAULT '',
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  passport_no TEXT NOT NULL DEFAULT '',
  target_country TEXT NOT NULL DEFAULT '',
  university_or_employer TEXT NOT NULL DEFAULT '',
  visa_type TEXT NOT NULL DEFAULT '',
  current_stage TEXT NOT NULL DEFAULT 'File Opened',
  status_note_public TEXT NOT NULL DEFAULT '',
  drive_folder_id TEXT NOT NULL DEFAULT '',
  drive_folder_url TEXT NOT NULL DEFAULT '',
  documents_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  counselor_email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checklist_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes_log_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  partner_id TEXT NOT NULL DEFAULT '',
  partner_name TEXT NOT NULL DEFAULT '',
  service_partner_id TEXT NOT NULL DEFAULT '',
  university_partner_id TEXT NOT NULL DEFAULT '',
  contract_fee_bdt NUMERIC(12, 2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_students_passport ON public.students (UPPER(passport_no));
CREATE INDEX IF NOT EXISTS idx_students_phone ON public.students (phone);
CREATE INDEX IF NOT EXISTS idx_students_stage_updated ON public.students (current_stage, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_students_partner ON public.students (partner_id);

-- 1.5 Partners (B2B / Sub-Agents / Universities)
CREATE TABLE IF NOT EXISTS public.partners (
  partner_id TEXT PRIMARY KEY,
  partner_type TEXT NOT NULL DEFAULT 'Referral Agent',
  organization_name TEXT NOT NULL,
  contact_person TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  country_focus TEXT NOT NULL DEFAULT '',
  service_scope TEXT NOT NULL DEFAULT '',
  business_model TEXT NOT NULL DEFAULT '',
  rate_or_commission TEXT NOT NULL DEFAULT '',
  payout_account TEXT NOT NULL DEFAULT '',
  portal_or_doc_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Active',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_partners_status ON public.partners (status, partner_type);

-- 1.6 Partner Ledger
CREATE TABLE IF NOT EXISTS public.partner_ledger (
  entry_id TEXT PRIMARY KEY,
  entry_date TEXT NOT NULL DEFAULT '',
  partner_id TEXT NOT NULL DEFAULT '',
  partner_name TEXT NOT NULL DEFAULT '',
  partner_type TEXT NOT NULL DEFAULT '',
  linked_client_id TEXT NOT NULL DEFAULT '',
  linked_client_name TEXT NOT NULL DEFAULT '',
  direction TEXT NOT NULL DEFAULT 'Payable',
  amount_bdt NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'Bank Transfer',
  transaction_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Pending',
  verified_by TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_partner_ledger_partner ON public.partner_ledger (partner_id, created_at DESC);

-- 1.7 Payments
CREATE TABLE IF NOT EXISTS public.payments (
  receipt_no TEXT PRIMARY KEY,
  payment_date TEXT NOT NULL DEFAULT '',
  student_id TEXT NOT NULL DEFAULT '',
  student_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  purpose TEXT NOT NULL DEFAULT '',
  amount_bdt NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'Bank Transfer',
  transaction_id TEXT NOT NULL DEFAULT '',
  sender_account_or_bank TEXT NOT NULL DEFAULT '',
  slip_drive_url TEXT NOT NULL DEFAULT '',
  verified_by TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Pending',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payments_student ON public.payments (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments (status, created_at DESC);

-- 1.8 Notices
CREATE TABLE IF NOT EXISTS public.notices (
  notice_id TEXT PRIMARY KEY,
  title_en TEXT NOT NULL,
  title_bn TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  publish_date TEXT NOT NULL DEFAULT '',
  summary_en TEXT NOT NULL DEFAULT '',
  summary_bn TEXT NOT NULL DEFAULT '',
  attachment_drive_url TEXT NOT NULL DEFAULT '',
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'Published',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notices_status_pinned ON public.notices (status, is_pinned DESC, publish_date DESC);

-- 1.9 Blogs
CREATE TABLE IF NOT EXISTS public.blogs (
  slug TEXT PRIMARY KEY,
  title_en TEXT NOT NULL,
  title_bn TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Visa Guide',
  country_slug TEXT NOT NULL DEFAULT '',
  excerpt_en TEXT NOT NULL DEFAULT '',
  excerpt_bn TEXT NOT NULL DEFAULT '',
  content_en TEXT NOT NULL DEFAULT '',
  content_bn TEXT NOT NULL DEFAULT '',
  cover_image_url TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT 'Wasia World Editorial',
  published_at TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Published',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_blogs_status_published ON public.blogs (status, published_at DESC);

-- 1.10 Success Stories
CREATE TABLE IF NOT EXISTS public.success_stories (
  id TEXT PRIMARY KEY,
  applicant_name TEXT NOT NULL,
  country_name_en TEXT NOT NULL DEFAULT '',
  country_name_bn TEXT NOT NULL DEFAULT '',
  visa_type TEXT NOT NULL DEFAULT '',
  approval_days TEXT NOT NULL DEFAULT '',
  institution TEXT NOT NULL DEFAULT '',
  quote_en TEXT NOT NULL DEFAULT '',
  quote_bn TEXT NOT NULL DEFAULT '',
  grant_month TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Published',
  photo_url TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_success_stories_status ON public.success_stories (status);

-- 1.11 Employees (Preserves Email + PIN Hash + Granular RBAC + Future Supabase Auth Link)
CREATE TABLE IF NOT EXISTS public.employees (
  employee_id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'Staff',
  pin_hash TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  assigned_tasks_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  doc_folder_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Active',
  joined_at TEXT NOT NULL DEFAULT '',
  permissions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  auth_user_id UUID NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_employees_email_lower ON public.employees (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_employees_status ON public.employees (status);

-- 1.12 Attendance
CREATE TABLE IF NOT EXISTS public.attendance (
  log_id TEXT PRIMARY KEY,
  date TEXT NOT NULL DEFAULT '',
  employee_id TEXT NOT NULL DEFAULT '',
  employee_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  check_in_time TEXT NOT NULL DEFAULT '',
  check_out_time TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Present',
  note TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_attendance_date_email ON public.attendance (date DESC, LOWER(email));

-- 1.13 Marketing (Meta & Social Publishing Log)
CREATE TABLE IF NOT EXISTS public.marketing (
  post_id TEXT PRIMARY KEY,
  scheduled_date TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT 'Facebook',
  country_focus TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  caption_brief TEXT NOT NULL DEFAULT '',
  asset_drive_url TEXT NOT NULL DEFAULT '',
  assigned_to TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Draft',
  published_link TEXT NOT NULL DEFAULT '',
  external_post_id TEXT NOT NULL DEFAULT '',
  publish_log TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_marketing_status_date ON public.marketing (status, scheduled_date DESC);

-- 1.14 Push Subscribers
CREATE TABLE IF NOT EXISTS public.push_subscribers (
  endpoint TEXT PRIMARY KEY,
  sub_id TEXT NOT NULL DEFAULT '',
  p256dh TEXT NOT NULL DEFAULT '',
  auth TEXT NOT NULL DEFAULT '',
  lang TEXT NOT NULL DEFAULT 'bn',
  device_type TEXT NOT NULL DEFAULT 'web',
  status TEXT NOT NULL DEFAULT 'Active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.15 Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  audit_id TEXT PRIMARY KEY,
  actor_email TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL DEFAULT '',
  target TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);

-- 1.16 AI Tasks (AI Team HQ Tasks + Hybrid Meetings)
CREATE TABLE IF NOT EXISTS public.ai_tasks (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  assigned_agent TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  triggered_by TEXT NOT NULL DEFAULT '',
  input_summary TEXT NOT NULL DEFAULT '',
  output_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'completed',
  approval_status TEXT NOT NULL DEFAULT 'auto',
  tokens_or_cost_note TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_tasks_created ON public.ai_tasks (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_tasks_approval ON public.ai_tasks (approval_status, status);

-- 1.17 Calling Queue
CREATE TABLE IF NOT EXISTS public.calling_queue (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL DEFAULT '',
  lead_id TEXT NOT NULL DEFAULT '',
  client_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  visa_type TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  assigned_human_agent TEXT NOT NULL DEFAULT '',
  ai_call_script TEXT NOT NULL DEFAULT '',
  call_status TEXT NOT NULL DEFAULT 'pending',
  call_notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_calling_queue_status_updated ON public.calling_queue (call_status, updated_at DESC);

-- 1.18 AI Knowledge Base
CREATE TABLE IF NOT EXISTS public.ai_knowledge_base (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL DEFAULT 'visa_rule',
  country_or_region TEXT NOT NULL DEFAULT 'Global',
  visa_type TEXT NOT NULL DEFAULT 'All',
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  last_verified_at TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_kb_active ON public.ai_knowledge_base (is_active, last_verified_at DESC);

-- ----------------------------------------------------------------------------
-- 2. SUPPORT TABLES (Backup Sync Retry Queue & Dual Media Asset Registry)
-- ----------------------------------------------------------------------------

-- 2.1 Sync Queue (Tracks failed Google Sheet / Google Drive backup operations for retry)
CREATE TABLE IF NOT EXISTS public.sync_queue (
  id BIGSERIAL PRIMARY KEY,
  target_type TEXT NOT NULL DEFAULT 'sheet', -- 'sheet' | 'drive_media'
  action TEXT NOT NULL,                      -- e.g. 'upsert_lead', 'delete_row', 'backup_media_from_supabase'
  tab_name TEXT NOT NULL DEFAULT '',
  record_id TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'failed',     -- 'pending' | 'failed' | 'synced'
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sync_queue_status_created ON public.sync_queue (status, created_at ASC);

-- 2.2 Media Assets (Links Supabase Public CDN URLs with Google Drive Backup URLs)
CREATE TABLE IF NOT EXISTS public.media_assets (
  id TEXT PRIMARY KEY,
  bucket TEXT NOT NULL,                      -- 'logos' | 'countries' | 'blogs' | 'stories' | 'notices' | 'marketing'
  subfolder TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  supabase_path TEXT NOT NULL DEFAULT '',
  supabase_public_url TEXT NOT NULL DEFAULT '',
  drive_file_id TEXT NOT NULL DEFAULT '',
  drive_backup_url TEXT NOT NULL DEFAULT '',
  sync_status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'synced' | 'failed'
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_media_assets_bucket_created ON public.media_assets (bucket, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (RLS) LOCKDOWN ON ALL 20 TABLES
-- ----------------------------------------------------------------------------
-- Note: Server-side Next.js API routes use SUPABASE_SERVICE_ROLE_KEY which
-- bypasses RLS safely on the backend after authenticating Admin/RBAC sessions.
-- Public browser clients (anon key) can ONLY read active public catalog rows
-- and are completely blocked from private CRM, Finance, Staff, AI & Sync tables.

ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.countries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partner_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blogs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.success_stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calling_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_knowledge_base ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;

-- Public Read-Only Policies (Catalog & CMS content only)
DROP POLICY IF EXISTS "public_read_settings" ON public.settings;
CREATE POLICY "public_read_settings" ON public.settings
  FOR SELECT TO anon, authenticated
  USING (key NOT LIKE 'secret_%' AND key NOT LIKE '%_token');

DROP POLICY IF EXISTS "public_read_active_countries" ON public.countries;
CREATE POLICY "public_read_active_countries" ON public.countries
  FOR SELECT TO anon, authenticated
  USING (status = 'Active');

DROP POLICY IF EXISTS "public_read_published_notices" ON public.notices;
CREATE POLICY "public_read_published_notices" ON public.notices
  FOR SELECT TO anon, authenticated
  USING (status = 'Published');

DROP POLICY IF EXISTS "public_read_published_blogs" ON public.blogs;
CREATE POLICY "public_read_published_blogs" ON public.blogs
  FOR SELECT TO anon, authenticated
  USING (status = 'Published');

DROP POLICY IF EXISTS "public_read_published_stories" ON public.success_stories;
CREATE POLICY "public_read_published_stories" ON public.success_stories
  FOR SELECT TO anon, authenticated
  USING (status = 'Published');

-- Private tables intentionally have NO anon/authenticated policies (deny-by-default).
-- All private reads/writes flow exclusively through verified Next.js API routes
-- using SUPABASE_SERVICE_ROLE_KEY.

-- ----------------------------------------------------------------------------
-- 4. SUPABASE STORAGE BUCKET ('public-media') FOR FAST CDN IMAGE DELIVERY
-- ----------------------------------------------------------------------------
-- Public media folders: logos/, countries/, blogs/, stories/, notices/, marketing/
-- Private client/staff/partner documents stay securely in Google Drive folders.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'public-media',
  'public-media',
  TRUE,
  5242880, -- 5 MB max
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "public_media_cdn_read" ON storage.objects;
CREATE POLICY "public_media_cdn_read" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'public-media');

-- Uploads, updates, and deletes on 'public-media' are performed strictly
-- server-side via SUPABASE_SERVICE_ROLE_KEY inside /api/admin/media.
