export type Language = 'en' | 'bn';

export const CRM_STAGES = [
  'New Lead',
  'Called',
  'Counselling Done',
  'Documents Collected',
  'File Submitted',
  'Offer Letter',
  'Visa Applied',
  'Visa Approved',
  'Visa Rejected',
  'Flown',
] as const;

export type CrmStage = (typeof CRM_STAGES)[number];

export type PaymentMethod = 'bKash' | 'Bank Transfer';

export type EmployeeRole =
  | 'Super Admin'
  | 'Senior Counsellor'
  | 'Junior Counsellor'
  | 'Document & File Officer'
  | 'Partner Manager'
  | 'Accounts Officer'
  | 'Marketing & Social';

export const PERMISSION_KEYS = [
  // 1. Dashboard & Reports
  'dashboard.view',
  'reports.export_csv',
  'audit.view',
  // 2. CRM (Leads) — Ultra-Granular
  'crm.view_own',
  'crm.view_all',
  'crm.create',
  'crm.edit_details',
  'crm.update_notes',
  'crm.change_stage',
  'crm.assign_staff',
  'crm.convert_student',
  'crm.delete',
  // 3. Student Files & Documents — Ultra-Granular
  'students.view_own',
  'students.view_all',
  'students.create',
  'students.edit_profile',
  'students.update_stage',
  'students.checklist_edit',
  'students.docs_view',
  'students.docs_upload',
  'students.docs_edit_delete',
  'students.delete',
  // 4. Partners Hub (B2B, Service Partner, University)
  'partners.view',
  'partners.create',
  'partners.edit',
  'partners.edit_rates',
  'partners.delete',
  // 5. Finance & Partner Ledger
  'finance.view_summary',
  'finance.student_payments_view',
  'finance.student_payment_create',
  'finance.student_payment_edit',
  'finance.receipt_print',
  'finance.partner_ledger_view',
  'finance.partner_ledger_settle',
  'finance.delete_entry',
  // 6. Website CMS
  'cms.countries_manage',
  'cms.notices_manage',
  'cms.blogs_manage',
  'cms.stories_manage',
  // 7. Marketing, Social & Push Notifications
  'marketing.view',
  'marketing.draft',
  'marketing.publish_meta',
  'marketing.trigger_webhook',
  'marketing.push_broadcast',
  // 7B. Meta Social Hub (FB, IG, Inbox, Lead Ads, Ads)
  'meta.hub_view',
  'meta.engage',
  'meta.leads_sync',
  'meta.ads_view',
  // 8. Team, Attendance & Settings
  'attendance.self_checkin',
  'attendance.view_all',
  'team.view',
  'team.manage_staff',
  'team.manage_permissions',
  'settings.view_edit',
  'settings.clear_demo',
  // 9. AI + Human Hybrid Team HQ
  'ai_team.view',
  'ai_team.run_tasks',
  'ai_team.approve_tasks',
  'ai_team.calling_queue',
  'ai_team.manage_kb',
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export interface SiteSettings {
  company_name: string;
  company_name_bn: string;
  tagline: string;
  tagline_bn: string;
  logo_url: string;
  hero_image_url: string;
  phone: string;
  phone_bn: string;
  whatsapp_number: string;
  email: string;
  address: string;
  address_bn: string;
  office_hours: string;
  office_hours_bn: string;
  facebook_url: string;
  instagram_url: string;
  youtube_url: string;
  linkedin_url: string;
  hero_title: string;
  hero_title_bn: string;
  hero_subtitle: string;
  hero_subtitle_bn: string;
  stat_1_value: string;
  stat_1_label_en: string;
  stat_1_label_bn: string;
  stat_2_value: string;
  stat_2_label_en: string;
  stat_2_label_bn: string;
  stat_3_value: string;
  stat_3_label_en: string;
  stat_3_label_bn: string;
  stat_4_value: string;
  stat_4_label_en: string;
  stat_4_label_bn: string;
  whatsapp_menu_intro: string;
  whatsapp_menu_intro_bn: string;
  footer_disclaimer: string;
  footer_disclaimer_bn: string;
  ai_auto_triage_enabled?: string;
  ai_daily_social_enabled?: string;
}

export type VisaCategoryKey =
  | 'student'
  | 'work'
  | 'tourist'
  | 'business'
  | 'family'
  | 'custom';

export interface CountryFaq {
  question_en: string;
  answer_en: string;
  question_bn: string;
  answer_bn: string;
}

export interface CountryVisaProgram {
  visa_id: string;
  category: VisaCategoryKey;
  label_en: string;
  label_bn: string;
  processing_time: string;
  fee_or_tuition: string;
  intake_or_validity: string;
  /** Work Visa specialized fields (optional, stored inside visa_programs JSON) */
  salary_range?: string;
  contract_duration?: string;
  age_and_job_roles?: string;
  accommodation_and_food?: string;
  eligibility_en: string;
  eligibility_bn: string;
  summary_en: string;
  summary_bn: string;
  requirements: string[];
  brochure_pdf_url: string;
  faqs: CountryFaq[];
}

export interface CountryProgram {
  slug: string;
  name_en: string;
  name_bn: string;
  region: string;
  visa_types: string;
  processing_time: string;
  tuition_or_fee_range: string;
  intake_months: string;
  short_summary_en: string;
  short_summary_bn: string;
  requirements: string[];
  faqs: CountryFaq[];
  visa_programs?: CountryVisaProgram[];
  cover_image_url: string;
  featured: boolean;
  status: 'Active' | 'Draft';
  updated_at: string;
}

export interface ClientNoteEntry {
  note_id: string;
  author: string;
  text: string;
  created_at: string;
}

export interface ChecklistItem {
  item_id: string;
  label: string;
  status: 'Pending' | 'Submitted' | 'Verified';
}

export interface Lead {
  lead_id: string;
  created_at: string;
  full_name: string;
  phone: string;
  email: string;
  passport_no: string;
  passport_expiry?: string;
  target_country: string;
  visa_category: string;
  education_or_profile: string;
  source: string;
  stage: CrmStage;
  assigned_to: string;
  next_followup_date: string;
  notes: string;
  notes_log?: ClientNoteEntry[];
  partner_id?: string;
  partner_name?: string;
  contract_fee_bdt?: number;
  updated_at: string;
}

export interface StudentDocument {
  doc_id: string;
  title: string;
  file_name: string;
  url: string;
  uploaded_at: string;
  uploaded_by: string;
}

export interface StudentFile {
  student_id: string;
  lead_id: string;
  full_name: string;
  phone: string;
  email: string;
  passport_no: string;
  passport_expiry?: string;
  target_country: string;
  university_or_employer: string;
  visa_type: string;
  current_stage: CrmStage;
  status_note_public: string;
  drive_folder_id: string;
  drive_folder_url: string;
  documents: StudentDocument[];
  checklist?: ChecklistItem[];
  notes_log?: ClientNoteEntry[];
  partner_id?: string;
  partner_name?: string;
  service_partner_id?: string;
  university_partner_id?: string;
  contract_fee_bdt?: number;
  counselor_email: string;
  created_at: string;
  updated_at: string;
}

export type PartnerCategory = 'B2B Agent' | 'Service Partner' | 'University';

export type PartnerBusinessModel =
  | 'Commission Payable'
  | 'B2B Fixed Charge'
  | 'Service Fee'
  | 'University Commission';

export interface Partner {
  partner_id: string;
  partner_type: PartnerCategory;
  organization_name: string;
  contact_person: string;
  phone: string;
  email: string;
  country_focus: string;
  service_scope: string;
  business_model: PartnerBusinessModel;
  rate_or_commission: string;
  payout_account: string;
  portal_or_doc_url: string;
  status: 'Active' | 'Paused';
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface PartnerLedgerEntry {
  entry_id: string;
  entry_date: string;
  partner_id: string;
  partner_name: string;
  partner_type: PartnerCategory;
  linked_client_id: string;
  linked_client_name: string;
  direction: 'Receivable from B2B' | 'Payable Commission' | 'Service Fee Payable';
  amount_bdt: number;
  payment_method: PaymentMethod | 'Pending';
  transaction_id: string;
  status: 'Settled' | 'Pending';
  verified_by: string;
  notes: string;
  created_at: string;
}

export interface PaymentRecord {
  receipt_no: string;
  payment_date: string;
  student_id: string;
  student_name: string;
  phone: string;
  purpose: string;
  amount_bdt: number;
  payment_method: PaymentMethod;
  transaction_id: string;
  sender_account_or_bank: string;
  slip_drive_url: string;
  verified_by: string;
  status: 'Verified' | 'Pending Verification';
  notes: string;
  created_at: string;
}

export interface NoticeItem {
  notice_id: string;
  title_en: string;
  title_bn: string;
  category: string;
  publish_date: string;
  summary_en: string;
  summary_bn: string;
  attachment_drive_url: string;
  is_pinned: boolean;
  status: 'Published' | 'Archived';
}

export interface BlogPost {
  slug: string;
  title_en: string;
  title_bn: string;
  category: string;
  country_slug: string;
  excerpt_en: string;
  excerpt_bn: string;
  content_en: string;
  content_bn: string;
  cover_image_url: string;
  author_name: string;
  published_at: string;
  status: 'Published' | 'Draft';
}

export interface EmployeeTask {
  task_id: string;
  title: string;
  due_date: string;
  status: 'Open' | 'Done';
}

export interface Employee {
  employee_id: string;
  full_name: string;
  email: string;
  phone: string;
  role: EmployeeRole;
  pin_hash: string;
  department: string;
  permissions?: PermissionKey[];
  assigned_tasks: EmployeeTask[];
  doc_folder_url: string;
  status: 'Active' | 'Inactive';
  joined_at: string;
}

export interface AttendanceLog {
  log_id: string;
  date: string;
  employee_id: string;
  employee_name: string;
  email: string;
  check_in_time: string;
  check_out_time: string;
  status: 'Present' | 'Late' | 'Leave';
  note: string;
}

export interface MarketingPost {
  post_id: string;
  scheduled_date: string;
  platform: 'Facebook' | 'Instagram' | 'YouTube' | 'TikTok' | 'LinkedIn';
  country_focus: string;
  title: string;
  caption_brief: string;
  asset_drive_url: string;
  assigned_to: string;
  status: 'Planned' | 'In Design' | 'Scheduled' | 'Published' | 'Failed';
  published_link: string;
  external_post_id?: string;
  publish_log?: string;
}

export interface SuccessStory {
  id: string;
  applicant_name: string;
  country_name_en: string;
  country_name_bn: string;
  visa_type: string;
  approval_days: string;
  institution: string;
  quote_en: string;
  quote_bn: string;
  grant_month: string;
  photo_url?: string;
  status?: 'Published' | 'Draft';
}

export interface PushSubscriptionRecord {
  sub_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  lang: Language;
  device_type: string;
  status: 'Active' | 'Expired';
  created_at: string;
}

export interface AuditLogEntry {
  audit_id: string;
  actor_email: string;
  actor_name: string;
  action: string;
  target: string;
  summary: string;
  created_at: string;
}

export interface AutomationLog {
  id: string;
  event:
    | 'lead.created'
    | 'visa.approved'
    | 'attendance.missing'
    | 'webhook.test'
    | 'push.broadcast'
    | 'social.published';
  channel: string;
  recipient: string;
  summary: string;
  created_at: string;
}

export interface PublicTrackingResult {
  reference_id: string;
  applicant_masked: string;
  target_country: string;
  visa_type: string;
  institution_or_track: string;
  current_stage: CrmStage;
  status_note_public: string;
  updated_at: string;
}

export type AiTaskStatus = 'pending' | 'running' | 'completed' | 'needs_approval' | 'failed';
export type AiApprovalStatus = 'auto' | 'pending' | 'approved' | 'rejected';

export interface AiTaskRecord {
  id: string;
  created_at: string;
  assigned_agent: string;
  department: string;
  triggered_by: string;
  input_summary: string;
  output_json: string;
  status: AiTaskStatus;
  approval_status: AiApprovalStatus;
  tokens_or_cost_note: string;
}

export type CallingQueueStatus =
  | 'pending'
  | 'called'
  | 'interested'
  | 'not_interested'
  | 'follow_up'
  | 'handed_to_closer';

export type HumanCallingAgentSlot =
  | 'Human Calling Agent 1'
  | 'Human Calling Agent 2'
  | 'Human Calling Agent 3';

export interface CallingQueueItem {
  id: string;
  date: string;
  lead_id: string;
  client_name: string;
  phone: string;
  visa_type: string;
  country: string;
  assigned_human_agent: string;
  ai_call_script: string;
  call_status: CallingQueueStatus;
  call_notes: string;
  updated_at: string;
}

export type AiKnowledgeCategory =
  | 'visa_rule'
  | 'country_expert'
  | 'compliance_policy'
  | 'brand_guideline';

export interface AiKnowledgeEntry {
  id: string;
  category: AiKnowledgeCategory;
  country_or_region: string;
  visa_type: string;
  title: string;
  content: string;
  last_verified_at: string;
  is_active: boolean;
}
