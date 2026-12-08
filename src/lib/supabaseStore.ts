import { getSupabaseAdmin, isSupabaseConfigured } from './supabaseServer';
import type {
  AiKnowledgeEntry,
  AiTaskRecord,
  AttendanceLog,
  AuditLogEntry,
  BlogPost,
  CallingQueueItem,
  CountryProgram,
  Employee,
  Lead,
  MarketingPost,
  NoticeItem,
  Partner,
  PartnerLedgerEntry,
  PaymentRecord,
  PushSubscriptionRecord,
  SiteSettings,
  StudentFile,
  SuccessStory,
} from './types';

export interface SyncQueueRow {
  id: number;
  target_type: 'sheet' | 'drive_media';
  action: string;
  tab_name: string;
  record_id: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'failed' | 'synced';
  retry_count: number;
  last_error: string;
  created_at: string;
  updated_at: string;
}

export interface MediaAssetRow {
  id: string;
  bucket: string;
  subfolder: string;
  file_name: string;
  mime_type: string;
  supabase_path: string;
  supabase_public_url: string;
  drive_file_id: string;
  drive_backup_url: string;
  sync_status: 'pending' | 'synced' | 'failed';
}

export type SupabaseCoreTable =
  | 'settings'
  | 'countries'
  | 'leads'
  | 'students'
  | 'partners'
  | 'partner_ledger'
  | 'payments'
  | 'notices'
  | 'blogs'
  | 'success_stories'
  | 'employees'
  | 'attendance'
  | 'marketing'
  | 'push_subscribers'
  | 'audit_logs'
  | 'ai_tasks'
  | 'calling_queue'
  | 'ai_knowledge_base';

export const SUPABASE_TABLE_PK: Record<SupabaseCoreTable, string> = {
  settings: 'key',
  countries: 'slug',
  leads: 'lead_id',
  students: 'student_id',
  partners: 'partner_id',
  partner_ledger: 'entry_id',
  payments: 'receipt_no',
  notices: 'notice_id',
  blogs: 'slug',
  success_stories: 'id',
  employees: 'employee_id',
  attendance: 'log_id',
  marketing: 'post_id',
  push_subscribers: 'endpoint',
  audit_logs: 'audit_id',
  ai_tasks: 'id',
  calling_queue: 'id',
  ai_knowledge_base: 'id',
};

function safeIsoOrNow(val: string | undefined): string {
  if (!val) return new Date().toISOString();
  const parsed = Date.parse(val);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
}

export function toSupabaseCountryRow(c: CountryProgram): Record<string, unknown> {
  return {
    slug: c.slug,
    name_en: c.name_en,
    name_bn: c.name_bn,
    region: c.region,
    visa_types: c.visa_types,
    processing_time: c.processing_time,
    tuition_or_fee_range: c.tuition_or_fee_range,
    intake_months: c.intake_months,
    short_summary_en: c.short_summary_en,
    short_summary_bn: c.short_summary_bn,
    requirements_json: c.requirements || [],
    faqs_json: c.faqs || [],
    cover_image_url: c.cover_image_url || '',
    featured: Boolean(c.featured),
    status: c.status || 'Active',
    updated_at: safeIsoOrNow(c.updated_at),
    visa_programs_json: c.visa_programs || [],
  };
}

export function toSupabaseLeadRow(l: Lead): Record<string, unknown> {
  return {
    lead_id: l.lead_id,
    created_at: safeIsoOrNow(l.created_at),
    full_name: l.full_name,
    phone: l.phone || '',
    email: l.email || '',
    passport_no: l.passport_no || '',
    target_country: l.target_country || '',
    visa_category: l.visa_category || '',
    education_or_profile: l.education_or_profile || '',
    source: l.source || 'Website',
    stage: l.stage || 'New Lead',
    assigned_to: l.assigned_to || '',
    next_followup_date: l.next_followup_date || '',
    notes: l.notes || '',
    updated_at: safeIsoOrNow(l.updated_at),
    notes_log_json: l.notes_log || [],
    partner_id: l.partner_id || '',
    partner_name: l.partner_name || '',
    contract_fee_bdt: Number(l.contract_fee_bdt || 0),
  };
}

export function toSupabaseStudentRow(s: StudentFile): Record<string, unknown> {
  return {
    student_id: s.student_id,
    lead_id: s.lead_id || '',
    full_name: s.full_name,
    phone: s.phone || '',
    email: s.email || '',
    passport_no: s.passport_no || '',
    target_country: s.target_country || '',
    university_or_employer: s.university_or_employer || '',
    visa_type: s.visa_type || '',
    current_stage: s.current_stage || 'File Opened',
    status_note_public: s.status_note_public || '',
    drive_folder_id: s.drive_folder_id || '',
    drive_folder_url: s.drive_folder_url || '',
    documents_json: s.documents || [],
    counselor_email: s.counselor_email || '',
    created_at: safeIsoOrNow(s.created_at),
    updated_at: safeIsoOrNow(s.updated_at),
    checklist_json: s.checklist || [],
    notes_log_json: s.notes_log || [],
    partner_id: s.partner_id || '',
    partner_name: s.partner_name || '',
    service_partner_id: s.service_partner_id || '',
    university_partner_id: s.university_partner_id || '',
    contract_fee_bdt: Number(s.contract_fee_bdt || 0),
  };
}

export function toSupabasePartnerRow(p: Partner): Record<string, unknown> {
  return {
    partner_id: p.partner_id,
    partner_type: p.partner_type,
    organization_name: p.organization_name,
    contact_person: p.contact_person || '',
    phone: p.phone || '',
    email: p.email || '',
    country_focus: p.country_focus || '',
    service_scope: p.service_scope || '',
    business_model: p.business_model || '',
    rate_or_commission: p.rate_or_commission || '',
    payout_account: p.payout_account || '',
    portal_or_doc_url: p.portal_or_doc_url || '',
    status: p.status || 'Active',
    notes: p.notes || '',
    created_at: safeIsoOrNow(p.created_at),
    updated_at: safeIsoOrNow(p.updated_at),
  };
}

export function toSupabasePartnerLedgerRow(e: PartnerLedgerEntry): Record<string, unknown> {
  return {
    entry_id: e.entry_id,
    entry_date: e.entry_date || '',
    partner_id: e.partner_id || '',
    partner_name: e.partner_name || '',
    partner_type: e.partner_type || '',
    linked_client_id: e.linked_client_id || '',
    linked_client_name: e.linked_client_name || '',
    direction: e.direction || 'Payable',
    amount_bdt: Number(e.amount_bdt || 0),
    payment_method: e.payment_method || 'Bank Transfer',
    transaction_id: e.transaction_id || '',
    status: e.status || 'Pending',
    verified_by: e.verified_by || '',
    notes: e.notes || '',
    created_at: safeIsoOrNow(e.created_at),
  };
}

export function toSupabasePaymentRow(p: PaymentRecord): Record<string, unknown> {
  return {
    receipt_no: p.receipt_no,
    payment_date: p.payment_date || '',
    student_id: p.student_id || '',
    student_name: p.student_name || '',
    phone: p.phone || '',
    purpose: p.purpose || '',
    amount_bdt: Number(p.amount_bdt || 0),
    payment_method: p.payment_method || 'Bank Transfer',
    transaction_id: p.transaction_id || '',
    sender_account_or_bank: p.sender_account_or_bank || '',
    slip_drive_url: p.slip_drive_url || '',
    verified_by: p.verified_by || '',
    status: p.status || 'Pending',
    notes: p.notes || '',
    created_at: safeIsoOrNow(p.created_at),
  };
}

export function toSupabaseNoticeRow(n: NoticeItem): Record<string, unknown> {
  return {
    notice_id: n.notice_id,
    title_en: n.title_en,
    title_bn: n.title_bn || '',
    category: n.category || 'General',
    publish_date: n.publish_date || '',
    summary_en: n.summary_en || '',
    summary_bn: n.summary_bn || '',
    attachment_drive_url: n.attachment_drive_url || '',
    is_pinned: Boolean(n.is_pinned),
    status: n.status || 'Published',
    updated_at: new Date().toISOString(),
  };
}

export function toSupabaseBlogRow(b: BlogPost): Record<string, unknown> {
  return {
    slug: b.slug,
    title_en: b.title_en,
    title_bn: b.title_bn || '',
    category: b.category || 'Visa Guide',
    country_slug: b.country_slug || '',
    excerpt_en: b.excerpt_en || '',
    excerpt_bn: b.excerpt_bn || '',
    content_en: b.content_en || '',
    content_bn: b.content_bn || '',
    cover_image_url: b.cover_image_url || '',
    author_name: b.author_name || '',
    published_at: b.published_at || '',
    status: b.status || 'Published',
    updated_at: new Date().toISOString(),
  };
}

export function toSupabaseStoryRow(s: SuccessStory): Record<string, unknown> {
  return {
    id: s.id,
    applicant_name: s.applicant_name,
    country_name_en: s.country_name_en || '',
    country_name_bn: s.country_name_bn || '',
    visa_type: s.visa_type || '',
    approval_days: s.approval_days || '',
    institution: s.institution || '',
    quote_en: s.quote_en || '',
    quote_bn: s.quote_bn || '',
    grant_month: s.grant_month || '',
    status: s.status || 'Published',
    photo_url: s.photo_url || '',
    updated_at: new Date().toISOString(),
  };
}

export function toSupabaseEmployeeRow(e: Employee): Record<string, unknown> {
  return {
    employee_id: e.employee_id,
    full_name: e.full_name,
    email: e.email,
    phone: e.phone || '',
    role: e.role || 'Staff',
    pin_hash: e.pin_hash || '',
    department: e.department || '',
    assigned_tasks_json: e.assigned_tasks || [],
    doc_folder_url: e.doc_folder_url || '',
    status: e.status || 'Active',
    joined_at: e.joined_at || '',
    permissions_json: e.permissions || [],
    updated_at: new Date().toISOString(),
  };
}

export function toSupabaseAttendanceRow(a: AttendanceLog): Record<string, unknown> {
  return {
    log_id: a.log_id,
    date: a.date || '',
    employee_id: a.employee_id || '',
    employee_name: a.employee_name || '',
    email: a.email || '',
    check_in_time: a.check_in_time || '',
    check_out_time: a.check_out_time || '',
    status: a.status || 'Present',
    note: a.note || '',
    updated_at: new Date().toISOString(),
  };
}

export function toSupabaseMarketingRow(m: MarketingPost): Record<string, unknown> {
  return {
    post_id: m.post_id,
    scheduled_date: m.scheduled_date || '',
    platform: m.platform || 'Facebook',
    country_focus: m.country_focus || '',
    title: m.title || '',
    caption_brief: m.caption_brief || '',
    asset_drive_url: m.asset_drive_url || '',
    assigned_to: m.assigned_to || '',
    status: m.status || 'Draft',
    published_link: m.published_link || '',
    external_post_id: m.external_post_id || '',
    publish_log: m.publish_log || '',
    updated_at: new Date().toISOString(),
  };
}

export function toSupabasePushSubscriberRow(p: PushSubscriptionRecord): Record<string, unknown> {
  return {
    endpoint: p.endpoint,
    sub_id: p.sub_id || '',
    p256dh: p.p256dh || '',
    auth: p.auth || '',
    lang: p.lang || 'bn',
    device_type: p.device_type || 'web',
    status: p.status || 'Active',
    created_at: safeIsoOrNow(p.created_at),
  };
}

export function toSupabaseAuditLogRow(a: AuditLogEntry): Record<string, unknown> {
  return {
    audit_id: a.audit_id,
    actor_email: a.actor_email || '',
    actor_name: a.actor_name || '',
    action: a.action || '',
    target: a.target || '',
    summary: a.summary || '',
    created_at: safeIsoOrNow(a.created_at),
  };
}

export function toSupabaseAiTaskRow(t: AiTaskRecord): Record<string, unknown> {
  return {
    id: t.id,
    created_at: safeIsoOrNow(t.created_at),
    assigned_agent: t.assigned_agent || '',
    department: t.department || '',
    triggered_by: t.triggered_by || '',
    input_summary: t.input_summary || '',
    output_json: t.output_json || '{}',
    status: t.status || 'completed',
    approval_status: t.approval_status || 'auto',
    tokens_or_cost_note: t.tokens_or_cost_note || '',
    updated_at: new Date().toISOString(),
  };
}

export function toSupabaseCallingQueueRow(c: CallingQueueItem): Record<string, unknown> {
  return {
    id: c.id,
    date: c.date || '',
    lead_id: c.lead_id || '',
    client_name: c.client_name || '',
    phone: c.phone || '',
    visa_type: c.visa_type || '',
    country: c.country || '',
    assigned_human_agent: c.assigned_human_agent || '',
    ai_call_script: c.ai_call_script || '',
    call_status: c.call_status || 'pending',
    call_notes: c.call_notes || '',
    updated_at: safeIsoOrNow(c.updated_at),
  };
}

export function toSupabaseAiKnowledgeRow(k: AiKnowledgeEntry): Record<string, unknown> {
  return {
    id: k.id,
    category: k.category || 'visa_rule',
    country_or_region: k.country_or_region || 'Global',
    visa_type: k.visa_type || 'All',
    title: k.title || '',
    content: k.content || '',
    last_verified_at: k.last_verified_at || '',
    is_active: Boolean(k.is_active),
    updated_at: new Date().toISOString(),
  };
}

export function toSupabaseSettingsRows(
  patch: Partial<SiteSettings>
): Array<{ key: string; value: string; value_bn: string; category: string; updated_at: string }> {
  const now = new Date().toISOString();
  const rows: Array<{
    key: string;
    value: string;
    value_bn: string;
    category: string;
    updated_at: string;
  }> = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    const strVal = String(v ?? '');
    rows.push({
      key: k,
      value: strVal,
      value_bn: strVal,
      category: 'general',
      updated_at: now,
    });
  }
  return rows;
}

export async function sbUpsertRow(
  table: SupabaseCoreTable,
  row: Record<string, unknown>
): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return false;
  const pk = SUPABASE_TABLE_PK[table];
  const { error } = await supabase.from(table).upsert(row, { onConflict: pk });
  if (error) {
    console.error(`[supabaseStore] Upsert failed on ${table}:`, error.message);
    throw new Error(`Database write failed (${table}).`);
  }
  return true;
}

export async function sbBulkUpsertRows(
  table: SupabaseCoreTable,
  rows: Array<Record<string, unknown>>
): Promise<number> {
  const supabase = getSupabaseAdmin();
  if (!supabase || rows.length === 0) return 0;
  const pk = SUPABASE_TABLE_PK[table];

  // Deduplicate by PK within the batch (PostgreSQL ON CONFLICT rejects duplicate keys in the same statement)
  const dedupedMap = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    const pkVal = String(r[pk] || '').trim();
    if (!pkVal) continue;
    dedupedMap.set(pkVal, r);
  }
  const uniqueRows = Array.from(dedupedMap.values());
  if (uniqueRows.length === 0) return 0;

  const chunkSize = 150;
  let total = 0;
  for (let i = 0; i < uniqueRows.length; i += chunkSize) {
    const chunk = uniqueRows.slice(i, i + chunkSize);
    const { error } = await supabase.from(table).upsert(chunk, { onConflict: pk });
    if (error) {
      console.error(`[supabaseStore] Bulk upsert failed on ${table}:`, error.message);
      throw new Error(`Migration upsert failed on ${table}: ${error.message}`);
    }
    total += chunk.length;
  }
  return total;
}

export async function sbDeleteRow(
  table: SupabaseCoreTable,
  idValue: string
): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return false;
  const pk = SUPABASE_TABLE_PK[table];
  const { error } = await supabase.from(table).delete().eq(pk, idValue);
  if (error) {
    console.error(`[supabaseStore] Delete failed on ${table}:`, error.message);
    throw new Error(`Database delete failed (${table}).`);
  }
  return true;
}

export async function sbClearDemoTables(includeCountries = false): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return false;
  const tables: SupabaseCoreTable[] = [
    'leads',
    'students',
    'partners',
    'partner_ledger',
    'payments',
    'notices',
    'blogs',
    'success_stories',
    'marketing',
    'attendance',
    'audit_logs',
  ];
  if (includeCountries) tables.push('countries');

  for (const t of tables) {
    const pk = SUPABASE_TABLE_PK[t];
    await supabase.from(t).delete().neq(pk, '__never_match__');
  }
  return true;
}

export async function sbFetchPublicBundleRaw(): Promise<{
  settings: Array<Record<string, unknown>>;
  countries: Array<Record<string, unknown>>;
  notices: Array<Record<string, unknown>>;
  blogs: Array<Record<string, unknown>>;
  successStories: Array<Record<string, unknown>>;
} | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  const [settingsRes, countriesRes, noticesRes, blogsRes, storiesRes] = await Promise.all([
    supabase.from('settings').select('*'),
    supabase.from('countries').select('*').eq('status', 'Active'),
    supabase
      .from('notices')
      .select('*')
      .eq('status', 'Published')
      .order('is_pinned', { ascending: false })
      .order('publish_date', { ascending: false }),
    supabase
      .from('blogs')
      .select('*')
      .eq('status', 'Published')
      .order('published_at', { ascending: false }),
    supabase.from('success_stories').select('*').eq('status', 'Published'),
  ]);

  if (
    settingsRes.error ||
    countriesRes.error ||
    noticesRes.error ||
    blogsRes.error ||
    storiesRes.error
  ) {
    console.error('[supabaseStore] sbFetchPublicBundleRaw error:', {
      settings: settingsRes.error?.message,
      countries: countriesRes.error?.message,
      notices: noticesRes.error?.message,
      blogs: blogsRes.error?.message,
      stories: storiesRes.error?.message,
    });
    return null;
  }

  return {
    settings: (settingsRes.data || []) as Array<Record<string, unknown>>,
    countries: (countriesRes.data || []) as Array<Record<string, unknown>>,
    notices: (noticesRes.data || []) as Array<Record<string, unknown>>,
    blogs: (blogsRes.data || []) as Array<Record<string, unknown>>,
    successStories: (storiesRes.data || []) as Array<Record<string, unknown>>,
  };
}

export async function sbFetchAdminBundleRaw(): Promise<Record<
  string,
  Array<Record<string, unknown>>
> | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  const [
    settingsRes,
    countriesRes,
    leadsRes,
    studentsRes,
    partnersRes,
    partnerLedgerRes,
    paymentsRes,
    noticesRes,
    blogsRes,
    storiesRes,
    employeesRes,
    attendanceRes,
    marketingRes,
    pushRes,
    auditRes,
    aiTasksRes,
    callingRes,
    kbRes,
  ] = await Promise.all([
    supabase.from('settings').select('*'),
    supabase.from('countries').select('*').order('updated_at', { ascending: false }),
    supabase.from('leads').select('*').order('created_at', { ascending: false }),
    supabase.from('students').select('*').order('updated_at', { ascending: false }),
    supabase.from('partners').select('*').order('updated_at', { ascending: false }),
    supabase.from('partner_ledger').select('*').order('created_at', { ascending: false }),
    supabase.from('payments').select('*').order('created_at', { ascending: false }),
    supabase.from('notices').select('*').order('publish_date', { ascending: false }),
    supabase.from('blogs').select('*').order('published_at', { ascending: false }),
    supabase.from('success_stories').select('*').order('updated_at', { ascending: false }),
    supabase.from('employees').select('*').order('joined_at', { ascending: false }),
    supabase.from('attendance').select('*').order('date', { ascending: false }),
    supabase.from('marketing').select('*').order('scheduled_date', { ascending: false }),
    supabase.from('push_subscribers').select('*').order('created_at', { ascending: false }),
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(250),
    supabase.from('ai_tasks').select('*').order('created_at', { ascending: false }).limit(300),
    supabase.from('calling_queue').select('*').order('updated_at', { ascending: false }),
    supabase.from('ai_knowledge_base').select('*').order('last_verified_at', { ascending: false }),
  ]);

  const anyError = [
    settingsRes,
    countriesRes,
    leadsRes,
    studentsRes,
    partnersRes,
    partnerLedgerRes,
    paymentsRes,
    noticesRes,
    blogsRes,
    storiesRes,
    employeesRes,
    attendanceRes,
    marketingRes,
    pushRes,
    auditRes,
    aiTasksRes,
    callingRes,
    kbRes,
  ].find((r) => r.error);

  if (anyError?.error) {
    console.error('[supabaseStore] sbFetchAdminBundleRaw error:', anyError.error.message);
    return null;
  }

  return {
    settings: (settingsRes.data || []) as Array<Record<string, unknown>>,
    countries: (countriesRes.data || []) as Array<Record<string, unknown>>,
    leads: (leadsRes.data || []) as Array<Record<string, unknown>>,
    students: (studentsRes.data || []) as Array<Record<string, unknown>>,
    partners: (partnersRes.data || []) as Array<Record<string, unknown>>,
    partnerLedger: (partnerLedgerRes.data || []) as Array<Record<string, unknown>>,
    payments: (paymentsRes.data || []) as Array<Record<string, unknown>>,
    notices: (noticesRes.data || []) as Array<Record<string, unknown>>,
    blogs: (blogsRes.data || []) as Array<Record<string, unknown>>,
    successStories: (storiesRes.data || []) as Array<Record<string, unknown>>,
    employees: (employeesRes.data || []) as Array<Record<string, unknown>>,
    attendance: (attendanceRes.data || []) as Array<Record<string, unknown>>,
    marketing: (marketingRes.data || []) as Array<Record<string, unknown>>,
    pushSubscribers: (pushRes.data || []) as Array<Record<string, unknown>>,
    auditLogs: (auditRes.data || []) as Array<Record<string, unknown>>,
    aiTasks: (aiTasksRes.data || []) as Array<Record<string, unknown>>,
    callingQueue: (callingRes.data || []) as Array<Record<string, unknown>>,
    aiKnowledgeBase: (kbRes.data || []) as Array<Record<string, unknown>>,
  };
}

export async function sbFetchAiTeamWorkspaceRaw(): Promise<{
  aiTasks: Array<Record<string, unknown>>;
  callingQueue: Array<Record<string, unknown>>;
  aiKnowledgeBase: Array<Record<string, unknown>>;
} | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  const [tasksRes, queueRes, kbRes] = await Promise.all([
    supabase.from('ai_tasks').select('*').order('created_at', { ascending: false }).limit(300),
    supabase.from('calling_queue').select('*').order('updated_at', { ascending: false }),
    supabase.from('ai_knowledge_base').select('*').order('last_verified_at', { ascending: false }),
  ]);

  if (tasksRes.error || queueRes.error || kbRes.error) {
    console.error('[supabaseStore] sbFetchAiTeamWorkspaceRaw error:', {
      tasks: tasksRes.error?.message,
      queue: queueRes.error?.message,
      kb: kbRes.error?.message,
    });
    return null;
  }

  return {
    aiTasks: (tasksRes.data || []) as Array<Record<string, unknown>>,
    callingQueue: (queueRes.data || []) as Array<Record<string, unknown>>,
    aiKnowledgeBase: (kbRes.data || []) as Array<Record<string, unknown>>,
  };
}

export async function sbFetchEmployeesRaw(): Promise<Array<Record<string, unknown>> | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;
  const { data, error } = await supabase.from('employees').select('*');
  if (error) {
    console.error('[supabaseStore] sbFetchEmployeesRaw error:', error.message);
    return null;
  }
  return (data || []) as Array<Record<string, unknown>>;
}

export async function sbFetchSingleRow(
  table: SupabaseCoreTable,
  idValue: string
): Promise<Record<string, unknown> | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase || !idValue) return null;
  const pk = SUPABASE_TABLE_PK[table];
  const { data, error } = await supabase.from(table).select('*').eq(pk, idValue).maybeSingle();
  if (error) {
    console.error(`[supabaseStore] sbFetchSingleRow(${table}) error:`, error.message);
    return null;
  }
  return (data as Record<string, unknown> | null) ?? null;
}

export async function sbFetchPushSubscribersRaw(): Promise<Array<Record<string, unknown>> | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('push_subscribers')
    .select('*')
    .eq('status', 'Active');
  if (error) {
    console.error('[supabaseStore] sbFetchPushSubscribersRaw error:', error.message);
    return null;
  }
  return (data || []) as Array<Record<string, unknown>>;
}

export async function sbFetchTrackingCandidate(query: string): Promise<{
  source: 'student' | 'lead';
  row: Record<string, unknown>;
} | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  const clean = query.trim();
  const qLower = clean.toLowerCase();
  const qDigits = clean.replace(/\D+/g, '');

  const [studentsRes, leadsRes] = await Promise.all([
    supabase.from('students').select('*'),
    supabase.from('leads').select('*'),
  ]);

  const students = (studentsRes.data || []) as Array<Record<string, unknown>>;
  const studentMatch = students.find((s) => {
    const sid = String(s.student_id || '').trim().toLowerCase();
    const pass = String(s.passport_no || '').trim().toLowerCase();
    const phoneDigits = String(s.phone || '').replace(/\D+/g, '');
    return (
      sid === qLower ||
      pass === qLower ||
      (qDigits.length >= 6 && phoneDigits.endsWith(qDigits))
    );
  });
  if (studentMatch) return { source: 'student', row: studentMatch };

  const leads = (leadsRes.data || []) as Array<Record<string, unknown>>;
  const leadMatch = leads.find((l) => {
    const lid = String(l.lead_id || '').trim().toLowerCase();
    const pass = String(l.passport_no || '').trim().toLowerCase();
    const phoneDigits = String(l.phone || '').replace(/\D+/g, '');
    return (
      lid === qLower ||
      pass === qLower ||
      (qDigits.length >= 6 && phoneDigits.endsWith(qDigits))
    );
  });
  if (leadMatch) return { source: 'lead', row: leadMatch };

  return null;
}

// ============================================================================
// SYNC QUEUE & DUAL MEDIA REGISTRY HELPERS
// ============================================================================

export async function sbEnqueueSyncFailure(input: {
  targetType: 'sheet' | 'drive_media';
  action: string;
  tabName?: string;
  recordId?: string;
  payload: Record<string, unknown>;
  errorMessage: string;
}): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return;
  try {
    await supabase.from('sync_queue').insert({
      target_type: input.targetType,
      action: input.action,
      tab_name: input.tabName || '',
      record_id: input.recordId || '',
      payload: input.payload,
      status: 'failed',
      retry_count: 0,
      last_error: String(input.errorMessage || 'Unknown sync error').slice(0, 600),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[supabaseStore] Failed to write sync_queue entry:', err);
  }
}

export async function sbListRetryableSyncRows(limit = 40): Promise<SyncQueueRow[]> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('sync_queue')
    .select('*')
    .in('status', ['pending', 'failed'])
    .order('created_at', { ascending: true })
    .limit(limit);
  if (error) {
    console.error('[supabaseStore] sbListRetryableSyncRows error:', error.message);
    return [];
  }
  return (data || []) as SyncQueueRow[];
}

export async function sbUpdateSyncQueueRow(
  id: number,
  status: 'pending' | 'failed' | 'synced',
  retryCount: number,
  lastError = ''
): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return;
  await supabase
    .from('sync_queue')
    .update({
      status,
      retry_count: retryCount,
      last_error: lastError.slice(0, 600),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
}

export async function sbGetSyncQueueSummary(): Promise<{
  configured: boolean;
  pendingCount: number;
  failedCount: number;
  syncedCount: number;
  recentFailed: SyncQueueRow[];
}> {
  if (!isSupabaseConfigured()) {
    return {
      configured: false,
      pendingCount: 0,
      failedCount: 0,
      syncedCount: 0,
      recentFailed: [],
    };
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      configured: false,
      pendingCount: 0,
      failedCount: 0,
      syncedCount: 0,
      recentFailed: [],
    };
  }

  const [pendingRes, failedRes, syncedRes, recentRes] = await Promise.all([
    supabase.from('sync_queue').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    supabase.from('sync_queue').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
    supabase.from('sync_queue').select('id', { count: 'exact', head: true }).eq('status', 'synced'),
    supabase
      .from('sync_queue')
      .select('*')
      .in('status', ['pending', 'failed'])
      .order('updated_at', { ascending: false })
      .limit(15),
  ]);

  return {
    configured: true,
    pendingCount: pendingRes.count || 0,
    failedCount: failedRes.count || 0,
    syncedCount: syncedRes.count || 0,
    recentFailed: (recentRes.data || []) as SyncQueueRow[],
  };
}

export async function sbUpsertMediaAsset(asset: MediaAssetRow): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return;
  try {
    await supabase.from('media_assets').upsert(
      {
        ...asset,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
  } catch (err) {
    console.error('[supabaseStore] sbUpsertMediaAsset warning:', err);
  }
}

export async function sbGetCoreTableCounts(): Promise<Record<string, number>> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return {};
  const tables: SupabaseCoreTable[] = [
    'settings',
    'countries',
    'leads',
    'students',
    'partners',
    'partner_ledger',
    'payments',
    'notices',
    'blogs',
    'success_stories',
    'employees',
    'attendance',
    'marketing',
    'push_subscribers',
    'audit_logs',
    'ai_tasks',
    'calling_queue',
    'ai_knowledge_base',
  ];

  const results = await Promise.all(
    tables.map(async (t) => {
      const { count } = await supabase
        .from(t)
        .select(SUPABASE_TABLE_PK[t], { count: 'exact', head: true });
      return [t, count || 0] as const;
    })
  );

  return Object.fromEntries(results);
}
