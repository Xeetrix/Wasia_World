'use client';

import { FormEvent, useEffect, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe2,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { hasPermission } from '@/lib/permissions';
import { sanitizeExternalUrl } from '@/lib/security';
import {
  getAllCountryFaqs,
  normalizeDriveImageUrl,
  resolveCountryVisaPrograms,
  summarizeCountryVisaTypes,
} from '@/lib/visaPrograms';
import type { ConfirmDialogOptions } from '../ConfirmDialog';
import { ResilientImage } from '../ResilientImage';
import BackendHealthPanel from './BackendHealthPanel';
import CountryBuilderModal from './CountryBuilderModal';
import MediaUploader from './MediaUploader';
import SupabaseSyncPanel from './SupabaseSyncPanel';
import type {
  AttendanceLog,
  AuditLogEntry,
  BlogPost,
  CountryProgram,
  Employee,
  EmployeeRole,
  MarketingPost,
  NoticeItem,
  PermissionKey,
  SiteSettings,
  SuccessStory,
} from '@/lib/types';

type ActionHandler = (
  action: string,
  payload: Record<string, unknown>,
  successMsg: string
) => Promise<boolean>;

type ConfirmHandler = (opts: ConfirmDialogOptions) => Promise<boolean>;

export interface AdminMetaInfo {
  socialStatus: {
    facebookConfigured: boolean;
    instagramConfigured: boolean;
    webhookConfigured: boolean;
  };
  vapidConfigured: boolean;
  subscriberCount: number;
}

const EMPLOYEE_ROLES: EmployeeRole[] = [
  'Super Admin',
  'Senior Counsellor',
  'Junior Counsellor',
  'Document & File Officer',
  'Partner Manager',
  'Accounts Officer',
  'Marketing & Social',
];

const NOTICE_DRAFT_KEY = 'cms_draft_notice_v1';
const BLOG_DRAFT_KEY = 'cms_draft_blog_v1';

// ============================================================
// 5. FULL CRUD WEBSITE CMS TAB (MULTI-VISA COUNTRY BUILDER + MEDIA + DRAFTS)
// ============================================================
export function CmsTab({
  token,
  countries,
  notices,
  blogs,
  successStories,
  companyName,
  permissions,
  lang = 'en',
  saving = false,
  onAction,
  onRequestConfirm,
}: {
  token: string;
  countries: CountryProgram[];
  notices: NoticeItem[];
  blogs: BlogPost[];
  successStories: SuccessStory[];
  companyName: string;
  permissions: PermissionKey[];
  lang?: 'en' | 'bn';
  saving?: boolean;
  onAction: ActionHandler;
  onRequestConfirm: ConfirmHandler;
}) {
  const bn = lang === 'bn';
  const canCountries = hasPermission(permissions, 'cms.countries_manage');
  const canNotices = hasPermission(permissions, 'cms.notices_manage');
  const canBlogs = hasPermission(permissions, 'cms.blogs_manage');
  const canStories = hasPermission(permissions, 'cms.stories_manage');

  const defaultTab = canCountries
    ? 'countries'
    : canNotices
    ? 'notices'
    : canBlogs
    ? 'blogs'
    : 'stories';
  const [sub, setSub] = useState<'countries' | 'notices' | 'blogs' | 'stories'>(defaultTab);

  const defaultCountry = countries[0];
  const currentMonthYear = new Date().toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  // Multi-Visa Country Builder Modal State
  const [countryModalOpen, setCountryModalOpen] = useState(false);
  const [editingCountry, setEditingCountry] = useState<CountryProgram | null>(null);

  // Notice Editor State + Local Draft
  const emptyNotice = (): Partial<NoticeItem> & { send_push: boolean; auto_post_facebook: boolean } => ({
    title_en: '',
    title_bn: '',
    category: 'Embassy Update',
    summary_en: '',
    summary_bn: '',
    attachment_drive_url: '',
    is_pinned: false,
    status: 'Published',
    send_push: true,
    auto_post_facebook: false,
  });
  const [noticeForm, setNoticeForm] = useState<
    Partial<NoticeItem> & { send_push: boolean; auto_post_facebook: boolean }
  >(emptyNotice);
  const [noticeDraftAvailable, setNoticeDraftAvailable] = useState(false);

  // Blog Editor State + Local Draft
  const emptyBlog = (): Partial<BlogPost> & { send_push: boolean; auto_post_facebook: boolean } => ({
    slug: '',
    title_en: '',
    title_bn: '',
    category: 'Study Abroad',
    country_slug: defaultCountry?.slug || '',
    excerpt_en: '',
    excerpt_bn: '',
    content_en: '',
    content_bn: '',
    cover_image_url: '',
    author_name: companyName || 'Editorial Team',
    status: 'Published',
    send_push: true,
    auto_post_facebook: false,
  });
  const [blogForm, setBlogForm] = useState<
    Partial<BlogPost> & { send_push: boolean; auto_post_facebook: boolean }
  >(emptyBlog);
  const [blogDraftAvailable, setBlogDraftAvailable] = useState(false);

  // Success Story Editor State
  const emptyStory = (): Partial<SuccessStory> => ({
    applicant_name: '',
    country_name_en: defaultCountry?.name_en || '',
    country_name_bn: defaultCountry?.name_bn || '',
    visa_type: '',
    approval_days: '',
    institution: '',
    quote_en: '',
    quote_bn: '',
    grant_month: currentMonthYear,
    photo_url: '',
    status: 'Published',
  });
  const [storyForm, setStoryForm] = useState<Partial<SuccessStory>>(emptyStory);

  // Detect saved drafts on mount
  useEffect(() => {
    try {
      if (window.localStorage.getItem(NOTICE_DRAFT_KEY)) setNoticeDraftAvailable(true);
      if (window.localStorage.getItem(BLOG_DRAFT_KEY)) setBlogDraftAvailable(true);
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  // Auto-save Notice draft while typing
  useEffect(() => {
    if (!noticeForm.title_en && !noticeForm.summary_en) return;
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(NOTICE_DRAFT_KEY, JSON.stringify(noticeForm));
      } catch {
        // Ignore quota errors
      }
    }, 600);
    return () => window.clearTimeout(t);
  }, [noticeForm]);

  // Auto-save Blog draft while typing
  useEffect(() => {
    if (!blogForm.title_en && !blogForm.content_en) return;
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(BLOG_DRAFT_KEY, JSON.stringify(blogForm));
      } catch {
        // Ignore quota errors
      }
    }, 600);
    return () => window.clearTimeout(t);
  }, [blogForm]);

  const restoreNoticeDraft = () => {
    try {
      const raw = window.localStorage.getItem(NOTICE_DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<NoticeItem> & {
          send_push?: boolean;
          auto_post_facebook?: boolean;
        };
        setNoticeForm({
          ...emptyNotice(),
          ...parsed,
          send_push: Boolean(parsed.send_push ?? true),
          auto_post_facebook: Boolean(parsed.auto_post_facebook),
        });
        setNoticeDraftAvailable(false);
      }
    } catch {
      setNoticeDraftAvailable(false);
    }
  };

  const discardNoticeDraft = () => {
    try {
      window.localStorage.removeItem(NOTICE_DRAFT_KEY);
    } catch {
      // ignore
    }
    setNoticeDraftAvailable(false);
  };

  const restoreBlogDraft = () => {
    try {
      const raw = window.localStorage.getItem(BLOG_DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<BlogPost> & {
          send_push?: boolean;
          auto_post_facebook?: boolean;
        };
        setBlogForm({
          ...emptyBlog(),
          ...parsed,
          send_push: Boolean(parsed.send_push ?? true),
          auto_post_facebook: Boolean(parsed.auto_post_facebook),
        });
        setBlogDraftAvailable(false);
      }
    } catch {
      setBlogDraftAvailable(false);
    }
  };

  const discardBlogDraft = () => {
    try {
      window.localStorage.removeItem(BLOG_DRAFT_KEY);
    } catch {
      // ignore
    }
    setBlogDraftAvailable(false);
  };

  const handleSaveCountryFromModal = async (
    country: CountryProgram & { auto_post_facebook?: boolean }
  ): Promise<boolean> => {
    const visas = resolveCountryVisaPrograms(country);
    const totalFaqs = getAllCountryFaqs(country).length;
    const ok = await onAction(
      'upsert_country',
      country as unknown as Record<string, unknown>,
      bn
        ? `${country.name_en} (${visas.length}টি ভিসা, ${totalFaqs}টি FAQ) লাইভ সেভ হয়েছে।`
        : `Saved ${country.name_en} (${visas.length} visas, ${totalFaqs} FAQs live on site).`
    );
    if (ok) {
      setCountryModalOpen(false);
      setEditingCountry(null);
    }
    return ok;
  };

  const handleDeleteCountry = async (c: CountryProgram) => {
    const confirmed = await onRequestConfirm({
      variant: 'danger',
      title: bn ? `"${c.name_en}" দেশটি মুছে ফেলবেন?` : `Delete Country "${c.name_en}"?`,
      description: bn
        ? `এই দেশের সকল ভিসা প্রোগ্রাম, রিকোয়ারমেন্টস এবং FAQ ওয়েবসাইট থেকে স্থায়ীভাবে মুছে যাবে।`
        : `All visa tracks, requirements, and FAQs under "${c.name_en}" will be permanently removed from the website.`,
      confirmLabel: bn ? 'হ্যাঁ, মুছে ফেলুন' : 'Delete Country',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;
    await onAction('delete_country', { slug: c.slug }, `Deleted country ${c.name_en}.`);
  };

  const handleSaveNotice = async (e: FormEvent) => {
    e.preventDefault();
    const confirmed = await onRequestConfirm({
      variant: 'confirm',
      title: noticeForm.notice_id
        ? bn
          ? 'নোটিশ আপডেট করবেন?'
          : 'Update Published Notice?'
        : bn
        ? 'নতুন নোটিশ পাবলিশ করবেন?'
        : 'Publish New Notice?',
      description: bn
        ? `"${noticeForm.title_en}" ওয়েবসাইটের নোটিশ বোর্ডে লাইভ হবে।`
        : `"${noticeForm.title_en}" will be published immediately to the public notice board.`,
      confirmLabel: bn ? 'হ্যাঁ, পাবলিশ করুন' : 'Publish Notice',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;

    const ok = await onAction(
      'upsert_notice',
      noticeForm as unknown as Record<string, unknown>,
      noticeForm.notice_id
        ? 'Notice updated live.'
        : 'Notice published live (Push notification triggered if enabled).'
    );
    if (ok) {
      discardNoticeDraft();
      setNoticeForm(emptyNotice());
    }
  };

  const handleDeleteNotice = async (n: NoticeItem) => {
    const confirmed = await onRequestConfirm({
      variant: 'danger',
      title: bn ? 'নোটিশ ডিলিট করবেন?' : 'Delete Notice Permanently?',
      description: bn
        ? `"${n.title_en}" নোটিশটি ওয়েবসাইট থেকে মুছে ফেলা হবে।`
        : `Delete "${n.title_en}" from the public notice board?`,
      confirmLabel: bn ? 'হ্যাঁ, ডিলিট করুন' : 'Delete Notice',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;
    await onAction('delete_notice', { notice_id: n.notice_id }, 'Notice deleted.');
  };

  const handleSaveBlog = async (e: FormEvent) => {
    e.preventDefault();
    const confirmed = await onRequestConfirm({
      variant: 'confirm',
      title: blogForm.slug
        ? bn
          ? 'ব্লগ আর্টিকেল আপডেট করবেন?'
          : 'Update Blog Article?'
        : bn
        ? 'নতুন ব্লগ আর্টিকেল পাবলিশ করবেন?'
        : 'Publish New Blog Guide?',
      description: bn
        ? `"${blogForm.title_en}" ব্লগ সেকশনে লাইভ প্রকাশ করা হবে।`
        : `"${blogForm.title_en}" will be published live on your blog.`,
      confirmLabel: bn ? 'হ্যাঁ, পাবলিশ করুন' : 'Publish Article',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;

    const ok = await onAction(
      'upsert_blog',
      blogForm as unknown as Record<string, unknown>,
      'Blog article saved live.'
    );
    if (ok) {
      discardBlogDraft();
      setBlogForm(emptyBlog());
    }
  };

  const handleDeleteBlog = async (b: BlogPost) => {
    const confirmed = await onRequestConfirm({
      variant: 'danger',
      title: bn ? 'ব্লগ আর্টিকেল মুছে ফেলবেন?' : 'Delete Blog Article?',
      description: bn
        ? `"${b.title_en}" আর্টিকেলটি স্থায়ীভাবে মুছে ফেলা হবে।`
        : `Permanently delete "${b.title_en}" from the website?`,
      confirmLabel: bn ? 'হ্যাঁ, ডিলিট করুন' : 'Delete Article',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;
    await onAction('delete_blog', { slug: b.slug }, 'Blog deleted.');
  };

  const handleSaveStory = async (e: FormEvent) => {
    e.preventDefault();
    const confirmed = await onRequestConfirm({
      variant: 'confirm',
      title: bn ? 'সাকসেস স্টোরি সেভ করবেন?' : 'Save Visa Success Story?',
      description: bn
        ? `"${storyForm.applicant_name}" (${storyForm.country_name_en}) হোমপেজে ভিসা সাকসেস স্টোরি হিসেবে যুক্ত হবে।`
        : `Publish "${storyForm.applicant_name}" (${storyForm.country_name_en}) to the public success stories section?`,
      confirmLabel: bn ? 'হ্যাঁ, সেভ করুন' : 'Save Story',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;

    const ok = await onAction(
      'upsert_story',
      storyForm as unknown as Record<string, unknown>,
      'Visa Success Story published live.'
    );
    if (ok) {
      setStoryForm(emptyStory());
    }
  };

  const handleDeleteStory = async (s: SuccessStory) => {
    const confirmed = await onRequestConfirm({
      variant: 'danger',
      title: bn ? 'সাকসেস স্টোরি মুছে ফেলবেন?' : 'Delete Success Story?',
      description: bn
        ? `"${s.applicant_name}"-এর সাকসেস স্টোরি স্থায়ীভাবে মুছে ফেলা হবে।`
        : `Permanently remove "${s.applicant_name}" from success stories?`,
      confirmLabel: bn ? 'হ্যাঁ, ডিলিট করুন' : 'Delete Story',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;
    await onAction('delete_story', { id: s.id }, 'Success story deleted.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {canCountries && (
          <button
            type="button"
            onClick={() => setSub('countries')}
            className={`min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer ${
              sub === 'countries'
                ? 'bg-[#0F1E36] text-[#F3E5C2]'
                : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {bn ? 'দেশ ও মাল্টি-ভিসা' : 'Countries & Multi-Visa'} ({countries.length})
          </button>
        )}
        {canNotices && (
          <button
            type="button"
            onClick={() => setSub('notices')}
            className={`min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer ${
              sub === 'notices'
                ? 'bg-[#0F1E36] text-[#F3E5C2]'
                : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {bn ? 'নোটিশ ও সার্কুলার' : 'Notices & Circulars'} ({notices.length})
          </button>
        )}
        {canBlogs && (
          <button
            type="button"
            onClick={() => setSub('blogs')}
            className={`min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer ${
              sub === 'blogs'
                ? 'bg-[#0F1E36] text-[#F3E5C2]'
                : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {bn ? 'ব্লগ গাইডস' : 'Blog Guides'} ({blogs.length})
          </button>
        )}
        {canStories && (
          <button
            type="button"
            onClick={() => setSub('stories')}
            className={`min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer ${
              sub === 'stories'
                ? 'bg-[#0F1E36] text-[#F3E5C2]'
                : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {bn ? 'সাকসেস স্টোরি' : 'Success Stories'} ({successStories.length})
          </button>
        )}
      </div>

      {/* COUNTRIES + MULTI-VISA BUILDER */}
      {sub === 'countries' && canCountries && (
        <div className="space-y-5">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <p className="text-xs text-slate-600 max-w-2xl">
              {bn
                ? 'প্রতিটি দেশের জন্য কভার ফটো, উপলব্ধ ভিসা টাইপ (স্টুডেন্ট, ওয়ার্ক, টুরিস্ট, বিজনেস, ফ্যামিলি ও কাস্টম), প্রতিটি ভিসার আলাদা রিকোয়ারমেন্টস, ব্রোশিউর PDF এবং আলাদা FAQ যুক্ত করুন।'
                : 'Configure cover photos, available visa tracks (Student, Work, Tourist, Business, Family/PR, or Custom), per-visa requirements, downloadable PDFs, and per-visa + default country FAQs.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setEditingCountry(null);
                setCountryModalOpen(true);
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#091324] bg-[#D49B2A] hover:bg-[#BC8720] rounded-md cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              {bn ? 'নতুন দেশ যোগ করুন' : 'Add Country'}
            </button>
          </div>

          {countries.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center space-y-3">
              <Globe2 className="w-8 h-8 text-[#D49B2A] mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#0F1E36]">
                {bn ? 'এখনো কোনো দেশ যুক্ত করা হয়নি' : 'No countries added yet'}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {bn
                  ? '"নতুন দেশ যোগ করুন" বাটনে ক্লিক করে আপনার প্রথম দেশের ভিসা প্রোগ্রাম, কভার ফটো ও FAQ তৈরি করুন।'
                  : 'Click "Add Country" to configure your first destination with multi-visa tabs, cover photo, and FAQs.'}
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
              {countries.map((c) => {
                const visas = resolveCountryVisaPrograms(c);
                const totalFaqs = getAllCountryFaqs(c).length;
                const thumb = normalizeDriveImageUrl(c.cover_image_url);
                return (
                  <div
                    key={c.slug}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-16 h-12 rounded-md overflow-hidden shrink-0 border border-[#D49B2A]/40 bg-gradient-to-br from-[#091324] to-[#0F1E36] flex items-center justify-center text-[#F3E5C2] font-serif text-sm font-semibold">
                        {thumb ? (
                          <ResilientImage
                            src={c.cover_image_url}
                            alt={c.name_en}
                            fallbackTitle={(c.name_en || 'C').slice(0, 2).toUpperCase()}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span>{(c.name_en || 'C').slice(0, 2).toUpperCase()}</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#0F1E36] truncate">
                          {c.name_en} {c.name_bn ? `(${c.name_bn})` : ''}
                        </p>
                        <p className="text-[11px] text-slate-600 truncate mt-0.5">
                          {summarizeCountryVisaTypes(visas)}
                        </p>
                        <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                          /{c.slug} · {visas.length} {bn ? 'ভিসা' : 'visas'} · {totalFaqs} FAQs
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCountry(c);
                          setCountryModalOpen(true);
                        }}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded-md font-medium text-[#0F1E36] hover:border-[#0F1E36] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        {bn ? 'এডিট ও ভিসা' : 'Edit & Visas'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCountry(c)}
                        aria-label={`Delete country ${c.name_en}`}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center border border-red-200 text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {countryModalOpen && (
            <CountryBuilderModal
              token={token}
              initialCountry={editingCountry}
              lang={lang}
              saving={saving}
              onRequestConfirm={onRequestConfirm}
              onSave={handleSaveCountryFromModal}
              onClose={() => {
                setCountryModalOpen(false);
                setEditingCountry(null);
              }}
            />
          )}
        </div>
      )}

      {/* NOTICES CRUD + DRIVE UPLOAD + AUTO-DRAFT + CONFIRM */}
      {sub === 'notices' && canNotices && (
        <div className="space-y-5 text-xs">
          {noticeDraftAvailable && !noticeForm.notice_id && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-900">
              <span>
                {bn
                  ? 'আগের অসংরক্ষিত নোটিশ ড্রাফট পাওয়া গেছে।'
                  : 'An unsaved local Notice draft was found.'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={restoreNoticeDraft}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-700 text-white rounded font-medium cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  {bn ? 'পুনরুদ্ধার করুন' : 'Restore Draft'}
                </button>
                <button
                  type="button"
                  onClick={discardNoticeDraft}
                  className="px-2.5 py-1 border border-amber-300 rounded cursor-pointer"
                >
                  {bn ? 'মুছুন' : 'Discard'}
                </button>
              </div>
            </div>
          )}

          <form
            onSubmit={handleSaveNotice}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-[#0F1E36]">
              {noticeForm.notice_id
                ? bn
                  ? `নোটিশ এডিট (${noticeForm.notice_id})`
                  : `Edit Notice (${noticeForm.notice_id})`
                : bn
                ? 'নতুন নোটিশ / সার্কুলার পাবলিশ করুন'
                : 'Publish New Notice / Circular'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                value={noticeForm.title_en || ''}
                onChange={(e) => setNoticeForm((f) => ({ ...f, title_en: e.target.value }))}
                placeholder="Notice Title (EN) *"
                className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <input
                value={noticeForm.title_bn || ''}
                onChange={(e) => setNoticeForm((f) => ({ ...f, title_bn: e.target.value }))}
                placeholder="নোটিশ শিরোনাম (বাংলা)"
                className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <input
                value={noticeForm.category || ''}
                onChange={(e) => setNoticeForm((f) => ({ ...f, category: e.target.value }))}
                placeholder="Category (Embassy Update / Intake Deadline)"
                className="sm:col-span-2 h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <textarea
                rows={2}
                required
                value={noticeForm.summary_en || ''}
                onChange={(e) => setNoticeForm((f) => ({ ...f, summary_en: e.target.value }))}
                placeholder="Summary (EN) *"
                className="p-2.5 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <textarea
                rows={2}
                value={noticeForm.summary_bn || ''}
                onChange={(e) => setNoticeForm((f) => ({ ...f, summary_bn: e.target.value }))}
                placeholder="বিস্তারিত (বাংলা)"
                className="p-2.5 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
            </div>

            <MediaUploader
              token={token}
              bucket="notices"
              acceptPdf
              label={
                bn
                  ? 'নোটিশ সার্কুলার ফাইল বা ছবি (PDF / JPG / PNG)'
                  : 'Notice Circular Image or PDF Attachment'
              }
              hint={
                bn
                  ? 'Google Drive-এ আপলোড করুন অথবা সরাসরি লিংক দিন।'
                  : 'Upload directly to Google Drive or paste a link.'
              }
              value={noticeForm.attachment_drive_url || ''}
              onChange={(url) => setNoticeForm((f) => ({ ...f, attachment_drive_url: url }))}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={Boolean(noticeForm.is_pinned)}
                    onChange={(e) =>
                      setNoticeForm((f) => ({ ...f, is_pinned: e.target.checked }))
                    }
                  />
                  {bn ? 'হোমপেজে পিন করুন' : 'Pin on Homepage'}
                </label>
                <label className="inline-flex items-center gap-1.5 text-[#9A6D14] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={noticeForm.send_push}
                    onChange={(e) =>
                      setNoticeForm((f) => ({ ...f, send_push: e.target.checked }))
                    }
                  />
                  {bn ? 'সাবস্ক্রাইবারদের পুশ নোটিফিকেশন পাঠান' : 'Auto-Send Push Notification'}
                </label>
                <label className="inline-flex items-center gap-1.5 text-[#0F1E36] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={noticeForm.auto_post_facebook}
                    onChange={(e) =>
                      setNoticeForm((f) => ({ ...f, auto_post_facebook: e.target.checked }))
                    }
                    className="accent-[#0F1E36]"
                  />
                  {bn ? 'ফেসবুক পেজেও অটো-পোস্ট করুন' : 'Auto-Post to Facebook Page'}
                </label>
              </div>
              <div className="flex items-center gap-2">
                {noticeForm.notice_id && (
                  <button
                    type="button"
                    onClick={() => setNoticeForm(emptyNotice())}
                    className="min-h-[38px] px-3 py-2 border border-slate-300 rounded-md cursor-pointer"
                  >
                    {bn ? 'বাতিল' : 'Cancel Edit'}
                  </button>
                )}
                <button
                  type="submit"
                  className="min-h-[40px] px-4 py-2 font-semibold text-[#091324] bg-[#D49B2A] hover:bg-[#BC8720] rounded-md cursor-pointer"
                >
                  {bn ? 'নোটিশ পাবলিশ করুন' : 'Save & Publish Notice'}
                </button>
              </div>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
            {notices.map((n) => (
              <div key={n.notice_id} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-[#0F1E36] truncate">
                    {n.title_en}{' '}
                    {n.is_pinned && <span className="text-[#9A6D14] font-normal">(Pinned)</span>}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {n.notice_id} · {n.category} · {n.publish_date}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setNoticeForm({ ...n, send_push: false, auto_post_facebook: false })}
                    aria-label={`Edit notice ${n.title_en}`}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-[#0F1E36] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteNotice(n)}
                    aria-label={`Delete notice ${n.title_en}`}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-red-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* BLOGS CRUD + COVER PHOTO UPLOADER + AUTO-DRAFT + CONFIRM */}
      {sub === 'blogs' && canBlogs && (
        <div className="space-y-5 text-xs">
          {blogDraftAvailable && !blogForm.slug && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-900">
              <span>
                {bn
                  ? 'আগের অসংরক্ষিত ব্লগ ড্রাফট পাওয়া গেছে।'
                  : 'An unsaved local Blog draft was found.'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={restoreBlogDraft}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-700 text-white rounded font-medium cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  {bn ? 'পুনরুদ্ধার করুন' : 'Restore Draft'}
                </button>
                <button
                  type="button"
                  onClick={discardBlogDraft}
                  className="px-2.5 py-1 border border-amber-300 rounded cursor-pointer"
                >
                  {bn ? 'মুছুন' : 'Discard'}
                </button>
              </div>
            </div>
          )}

          <form
            onSubmit={handleSaveBlog}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-[#0F1E36]">
              {blogForm.slug
                ? bn
                  ? `ব্লগ এডিট (${blogForm.slug})`
                  : `Edit Blog Article (${blogForm.slug})`
                : bn
                ? 'নতুন ব্লগ আর্টিকেল লিখুন'
                : 'Publish New Blog Guide'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                value={blogForm.title_en || ''}
                onChange={(e) => setBlogForm((f) => ({ ...f, title_en: e.target.value }))}
                placeholder="Article Title (EN) *"
                className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <input
                value={blogForm.title_bn || ''}
                onChange={(e) => setBlogForm((f) => ({ ...f, title_bn: e.target.value }))}
                placeholder="আর্টিকেল শিরোনাম (বাংলা)"
                className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <input
                value={blogForm.slug || ''}
                onChange={(e) => setBlogForm((f) => ({ ...f, slug: e.target.value }))}
                placeholder="Slug (auto if blank)"
                className="h-10 px-3 font-mono bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <input
                value={blogForm.category || ''}
                onChange={(e) => setBlogForm((f) => ({ ...f, category: e.target.value }))}
                placeholder="Category"
                className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <input
                value={blogForm.author_name || ''}
                onChange={(e) => setBlogForm((f) => ({ ...f, author_name: e.target.value }))}
                placeholder="Author Name"
                className="sm:col-span-2 h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <div className="sm:col-span-3">
                <MediaUploader
                  token={token}
                  bucket="blogs"
                  aspect="wide"
                  label={bn ? 'ব্লগ কভার ফটো' : 'Blog Cover Photo'}
                  hint={
                    bn
                      ? 'অটো-কম্প্রেস হয়ে Google Drive-এ আপলোড হবে। ছবি না দিলে ক্লিন ব্র্যান্ড কার্ড দেখাবে।'
                      : 'Auto-compressed before Google Drive upload. Leave empty for a clean brand banner.'
                  }
                  value={blogForm.cover_image_url || ''}
                  onChange={(url) => setBlogForm((f) => ({ ...f, cover_image_url: url }))}
                />
              </div>
              <textarea
                rows={2}
                value={blogForm.excerpt_en || ''}
                onChange={(e) => setBlogForm((f) => ({ ...f, excerpt_en: e.target.value }))}
                placeholder="Excerpt (EN)"
                className="sm:col-span-3 p-2.5 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <textarea
                rows={4}
                required
                value={blogForm.content_en || ''}
                onChange={(e) => setBlogForm((f) => ({ ...f, content_en: e.target.value }))}
                placeholder="Markdown Content (EN) *"
                className="sm:col-span-3 p-2.5 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <textarea
                rows={3}
                value={blogForm.content_bn || ''}
                onChange={(e) => setBlogForm((f) => ({ ...f, content_bn: e.target.value }))}
                placeholder="আর্টিকেল কনটেন্ট (বাংলা)"
                className="sm:col-span-3 p-2.5 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-1.5 text-[#9A6D14] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={blogForm.send_push}
                    onChange={(e) => setBlogForm((f) => ({ ...f, send_push: e.target.checked }))}
                  />
                  {bn ? 'সাবস্ক্রাইবারদের পুশ নোটিফিকেশন পাঠান' : 'Auto-Send Push Notification'}
                </label>
                <label className="inline-flex items-center gap-1.5 text-[#0F1E36] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={blogForm.auto_post_facebook}
                    onChange={(e) =>
                      setBlogForm((f) => ({ ...f, auto_post_facebook: e.target.checked }))
                    }
                    className="accent-[#0F1E36]"
                  />
                  {bn ? 'ফেসবুক পেজেও অটো-পোস্ট করুন' : 'Auto-Post to Facebook Page'}
                </label>
              </div>
              <div className="flex items-center gap-2">
                {blogForm.slug && (
                  <button
                    type="button"
                    onClick={() => setBlogForm(emptyBlog())}
                    className="min-h-[38px] px-3 py-2 border border-slate-300 rounded-md cursor-pointer"
                  >
                    {bn ? 'বাতিল' : 'Cancel Edit'}
                  </button>
                )}
                <button
                  type="submit"
                  className="min-h-[40px] px-4 py-2 font-semibold text-[#091324] bg-[#D49B2A] hover:bg-[#BC8720] rounded-md cursor-pointer"
                >
                  {bn ? 'ব্লগ পাবলিশ করুন' : 'Publish Blog Guide'}
                </button>
              </div>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
            {blogs.map((b) => (
              <div key={b.slug} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-[#0F1E36] truncate">{b.title_en}</p>
                  <p className="text-[11px] text-slate-500">
                    /blog/{b.slug} · {b.category} · {b.published_at}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setBlogForm({ ...b, send_push: false, auto_post_facebook: false })}
                    aria-label={`Edit blog ${b.title_en}`}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-[#0F1E36] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteBlog(b)}
                    aria-label={`Delete blog ${b.title_en}`}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-red-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUCCESS STORIES CRUD + CLIENT PHOTO UPLOADER */}
      {sub === 'stories' && canStories && (
        <div className="space-y-5 text-xs">
          <form
            onSubmit={handleSaveStory}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-[#0F1E36] flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#16A34A]" aria-hidden="true" />
              {storyForm.id
                ? bn
                  ? 'সাকসেস স্টোরি এডিট করুন'
                  : 'Edit Visa Success Story'
                : bn
                ? 'নতুন ভিসা সাকসেস স্টোরি যুক্ত করুন'
                : 'Add Approved Visa Success Story'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                value={storyForm.applicant_name || ''}
                onChange={(e) => setStoryForm((f) => ({ ...f, applicant_name: e.target.value }))}
                placeholder="Applicant Name (e.g., Farhana T.) *"
                className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <input
                required
                value={storyForm.country_name_en || ''}
                onChange={(e) => setStoryForm((f) => ({ ...f, country_name_en: e.target.value }))}
                placeholder="Country (EN) *"
                className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <input
                value={storyForm.country_name_bn || ''}
                onChange={(e) => setStoryForm((f) => ({ ...f, country_name_bn: e.target.value }))}
                placeholder="দেশ (বাংলা)"
                className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <input
                required
                value={storyForm.visa_type || ''}
                onChange={(e) => setStoryForm((f) => ({ ...f, visa_type: e.target.value }))}
                placeholder="Visa Type *"
                className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <input
                value={storyForm.institution || ''}
                onChange={(e) => setStoryForm((f) => ({ ...f, institution: e.target.value }))}
                placeholder="University / Employer"
                className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <input
                value={storyForm.approval_days || ''}
                onChange={(e) => setStoryForm((f) => ({ ...f, approval_days: e.target.value }))}
                placeholder="Approval Time (e.g., 16 Working Days)"
                className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <div className="sm:col-span-3">
                <MediaUploader
                  token={token}
                  bucket="stories"
                  aspect="square"
                  label={bn ? 'ক্লায়েন্টের ছবি (ঐচ্ছিক)' : 'Client Photo (Optional)'}
                  hint={
                    bn
                      ? 'ছবি না দিলে ক্লায়েন্টের নামের আদ্যক্ষর (Initials) দেখানো হবে।'
                      : 'Optional portrait photo; displays clean initials monogram if empty.'
                  }
                  value={storyForm.photo_url || ''}
                  onChange={(url) => setStoryForm((f) => ({ ...f, photo_url: url }))}
                />
              </div>
              <textarea
                rows={2}
                value={storyForm.quote_en || ''}
                onChange={(e) => setStoryForm((f) => ({ ...f, quote_en: e.target.value }))}
                placeholder="Client Testimonial Quote (EN)"
                className="sm:col-span-3 p-2.5 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
              <textarea
                rows={2}
                value={storyForm.quote_bn || ''}
                onChange={(e) => setStoryForm((f) => ({ ...f, quote_bn: e.target.value }))}
                placeholder="ক্লায়েন্ট রিভিউ (বাংলা)"
                className="sm:col-span-3 p-2.5 bg-[#F8FAFC] border border-slate-300 rounded-md"
              />
            </div>
            <div className="flex justify-end gap-2">
              {storyForm.id && (
                <button
                  type="button"
                  onClick={() => setStoryForm(emptyStory())}
                  className="min-h-[38px] px-3 py-2 border border-slate-300 rounded-md cursor-pointer"
                >
                  {bn ? 'বাতিল' : 'Cancel'}
                </button>
              )}
              <button
                type="submit"
                className="min-h-[40px] px-4 py-2 font-semibold text-[#091324] bg-[#D49B2A] hover:bg-[#BC8720] rounded-md cursor-pointer"
              >
                {bn ? 'সাকসেস স্টোরি সেভ করুন' : 'Save Success Story'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
            {successStories.map((s) => (
              <div key={s.id} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-[#0F1E36] truncate">
                    {s.applicant_name} — {s.country_name_en} ({s.visa_type})
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {s.institution} · {s.approval_days}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setStoryForm(s)}
                    aria-label={`Edit story ${s.applicant_name}`}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-[#0F1E36] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteStory(s)}
                    aria-label={`Delete story ${s.applicant_name}`}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-red-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// 6. MARKETING, DIRECT PUBLISHER & PUSH BROADCAST TAB
// ============================================================
export function MarketingTab({
  token,
  posts,
  countries,
  meta,
  permissions,
  lang = 'en',
  onAction,
  onRequestConfirm,
}: {
  token: string;
  posts: MarketingPost[];
  countries: CountryProgram[];
  meta?: AdminMetaInfo;
  permissions: PermissionKey[];
  lang?: 'en' | 'bn';
  onAction: ActionHandler;
  onRequestConfirm: ConfirmHandler;
}) {
  const bn = lang === 'bn';
  const defaultFocus = countries[0]?.name_en || '';
  const [form, setForm] = useState<Partial<MarketingPost>>({
    scheduled_date: new Date().toISOString().slice(0, 10),
    platform: 'Facebook',
    country_focus: defaultFocus,
    title: '',
    caption_brief: '',
    asset_drive_url: '',
    assigned_to: 'Marketing Desk',
    status: 'Scheduled',
    published_link: '',
  });

  const [pushTitle, setPushTitle] = useState('');
  const [pushBody, setPushBody] = useState('');
  const [pushUrl, setPushUrl] = useState('/notices');

  const canDraft = hasPermission(permissions, 'marketing.draft');
  const canPublishMeta = hasPermission(permissions, 'marketing.publish_meta');
  const canTriggerWebhook = hasPermission(permissions, 'marketing.trigger_webhook');
  const canBroadcastPush = hasPermission(permissions, 'marketing.push_broadcast');

  const handleSavePost = async (e: FormEvent) => {
    e.preventDefault();
    const confirmed = await onRequestConfirm({
      variant: 'confirm',
      title: bn ? 'সোশ্যাল পোস্ট সেভ করবেন?' : 'Save Social Campaign Post?',
      description: bn
        ? `"${form.title}" (${form.platform}) মার্কেটিং ক্যালেন্ডারে যুক্ত করা হবে।`
        : `Save "${form.title}" (${form.platform}) to the marketing calendar?`,
      confirmLabel: bn ? 'হ্যাঁ, সেভ করুন' : 'Save Post',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;

    const ok = await onAction(
      'upsert_marketing',
      form as Record<string, unknown>,
      'Marketing post saved.'
    );
    if (ok) {
      setForm({
        scheduled_date: new Date().toISOString().slice(0, 10),
        platform: 'Facebook',
        country_focus: defaultFocus,
        title: '',
        caption_brief: '',
        asset_drive_url: '',
        assigned_to: 'Marketing Desk',
        status: 'Scheduled',
        published_link: '',
      });
    }
  };

  const handleBroadcastPush = async (e: FormEvent) => {
    e.preventDefault();
    const confirmed = await onRequestConfirm({
      variant: 'confirm',
      title: bn ? 'সব সাবস্ক্রাইবারকে পুশ নোটিফিকেশন পাঠাবেন?' : 'Send Push Broadcast Now?',
      description: bn
        ? `"${pushTitle}" বার্তাটি ${meta?.subscriberCount ?? 0} জন সাবস্ক্রাইবারের ডিভাইসে পাঠানো হবে।`
        : `Send "${pushTitle}" immediately to ${meta?.subscriberCount ?? 0} subscribed visitor devices?`,
      confirmLabel: bn ? 'হ্যাঁ, পাঠান' : 'Send Broadcast',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;

    const ok = await onAction(
      'broadcast_push',
      { title: pushTitle, body: pushBody, url: pushUrl },
      'Push notification broadcast dispatched.'
    );
    if (ok) {
      setPushTitle('');
      setPushBody('');
    }
  };

  const handleDirectPublish = async (post: MarketingPost) => {
    const confirmed = await onRequestConfirm({
      variant: 'confirm',
      title: bn ? `${post.platform}-এ সরাসরি পাবলিশ করবেন?` : `Publish Live to ${post.platform}?`,
      description: bn
        ? `"${post.title}" পোস্টটি এখনই ${post.platform}-এ প্রকাশ করা হবে।`
        : `Publish "${post.title}" immediately to ${post.platform}?`,
      confirmLabel: bn ? 'হ্যাঁ, পাবলিশ করুন' : `Publish to ${post.platform}`,
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;
    await onAction(
      'publish_social_post',
      post as unknown as Record<string, unknown>,
      `Published to ${post.platform}.`
    );
  };

  const handleDeletePost = async (post: MarketingPost) => {
    const confirmed = await onRequestConfirm({
      variant: 'danger',
      title: bn ? 'ক্যাম্পেইন পোস্ট ডিলিট করবেন?' : 'Delete Campaign Post?',
      description: bn
        ? `"${post.title}" মার্কেটিং ক্যালেন্ডার থেকে স্থায়ীভাবে মুছে ফেলা হবে।`
        : `Permanently delete "${post.title}" from the marketing calendar?`,
      confirmLabel: bn ? 'হ্যাঁ, ডিলিট করুন' : 'Delete Post',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;
    await onAction('delete_marketing', { post_id: post.post_id }, 'Post deleted.');
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Connected Channels Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-slate-500">Facebook &amp; Instagram</p>
          <p className="font-semibold text-[#0F1E36] mt-1">
            {meta?.socialStatus.facebookConfigured ? 'Facebook Ready' : 'Facebook Pending'} ·{' '}
            {meta?.socialStatus.instagramConfigured ? 'Instagram Ready' : 'Instagram Pending'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-slate-500">LinkedIn, YouTube &amp; TikTok</p>
          <p className="font-semibold text-[#0F1E36] mt-1">
            {meta?.socialStatus.webhookConfigured ? 'Connected' : 'Pending Setup'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-slate-500">
            {bn ? 'পুশ সাবস্ক্রাইবার ডিভাইস' : 'Push Notification Subscribers'}
          </p>
          <p className="font-semibold text-[#0F1E36] mt-1">
            <span className="font-mono">{meta?.subscriberCount ?? 0}</span> active devices
          </p>
        </div>
      </div>

      {/* Instant Push Notification Broadcast */}
      {canBroadcastPush && (
        <form
          onSubmit={handleBroadcastPush}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#0F1E36] flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#D49B2A]" aria-hidden="true" />
              {bn
                ? 'ইনস্ট্যান্ট পুশ নোটিফিকেশন ব্রডকাস্ট'
                : 'Instant Push Notification Broadcast'}
            </h3>
            <span className="text-[11px] text-slate-500">
              {bn
                ? 'নতুন নোটিশ বা ব্লগ পাবলিশ করলেও স্বয়ংক্রিয়ভাবে পাঠানো যায়'
                : 'Also fires automatically on new Notice / Blog publish'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              value={pushTitle}
              onChange={(e) => setPushTitle(e.target.value)}
              placeholder="Alert Headline (e.g., Germany Intake Open!)"
              className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
            />
            <input
              required
              value={pushBody}
              onChange={(e) => setPushBody(e.target.value)}
              placeholder="Short notification message..."
              className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
            />
            <input
              value={pushUrl}
              onChange={(e) => setPushUrl(e.target.value)}
              placeholder="Target link (e.g., /notices)"
              className="h-10 px-3 font-mono bg-[#F8FAFC] border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-[#091324] bg-[#D49B2A] hover:bg-[#BC8720] rounded-md cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              {bn ? 'পুশ ব্রডকাস্ট পাঠান' : 'Send Push Broadcast Now'}
            </button>
          </div>
        </form>
      )}

      {/* Create / Edit Social Post */}
      {canDraft && (
        <form
          onSubmit={handleSavePost}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <h3 className="text-sm font-semibold text-[#0F1E36]">
            {form.post_id
              ? `Edit Social Post (${form.post_id})`
              : bn
              ? 'সোশ্যাল মিডিয়া পোস্ট ড্রাফট'
              : 'Draft Social Media Post'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              aria-label="Social platform"
              value={form.platform || 'Facebook'}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  platform: e.target.value as MarketingPost['platform'],
                }))
              }
              className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
            >
              <option value="Facebook">Facebook</option>
              <option value="Instagram">Instagram</option>
              <option value="LinkedIn">LinkedIn</option>
              <option value="YouTube">YouTube</option>
              <option value="TikTok">TikTok</option>
            </select>
            <input
              type="date"
              value={form.scheduled_date || ''}
              onChange={(e) => setForm((f) => ({ ...f, scheduled_date: e.target.value }))}
              className="h-10 px-3 font-mono bg-[#F8FAFC] border border-slate-300 rounded-md"
            />
            <input
              required
              value={form.title || ''}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Campaign Title *"
              className="sm:col-span-2 h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
            />
            <textarea
              rows={2}
              required
              value={form.caption_brief || ''}
              onChange={(e) => setForm((f) => ({ ...f, caption_brief: e.target.value }))}
              placeholder="Post caption text *"
              className="sm:col-span-4 p-2.5 bg-[#F8FAFC] border border-slate-300 rounded-md"
            />
            <div className="sm:col-span-4">
              <MediaUploader
                token={token}
                bucket="marketing"
                aspect="wide"
                label={bn ? 'ক্যাম্পেইন ক্রিয়েটিভ ইমেজ' : 'Campaign Creative Image'}
                hint={
                  bn
                    ? 'Google Drive-এ আপলোড করুন অথবা পাবলিক ছবির লিংক দিন।'
                    : 'Upload directly to Google Drive or paste a public image link.'
                }
                value={form.asset_drive_url || ''}
                onChange={(url) => setForm((f) => ({ ...f, asset_drive_url: url }))}
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="min-h-[40px] px-4 py-2 font-semibold text-[#091324] bg-[#D49B2A] hover:bg-[#BC8720] rounded-md cursor-pointer"
            >
              {bn ? 'ক্যালেন্ডারে সেভ করুন' : 'Save to Calendar'}
            </button>
          </div>
        </form>
      )}

      {/* Social Posts List */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
        {posts.map((post) => {
          const isMeta = post.platform === 'Facebook' || post.platform === 'Instagram';
          const canPublishThis = isMeta ? canPublishMeta : canTriggerWebhook;
          const pubHref = sanitizeExternalUrl(post.published_link);
          return (
            <div
              key={post.post_id}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] font-semibold text-[#9A6D14]">
                    {post.platform}
                  </span>
                  <span className="font-semibold text-[#0F1E36]">{post.title}</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    ({post.scheduled_date} · {post.status})
                  </span>
                </div>
                <p className="text-slate-600 line-clamp-2">{post.caption_brief}</p>
                {post.publish_log && (
                  <p className="text-[11px] text-slate-500 font-mono">{post.publish_log}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {pubHref && (
                  <a
                    href={pubHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#16A34A] hover:underline font-medium"
                  >
                    Live <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                )}
                {canPublishThis && (
                  <button
                    type="button"
                    onClick={() => void handleDirectPublish(post)}
                    className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-[#091324] bg-[#D49B2A] hover:bg-[#BC8720] rounded cursor-pointer"
                  >
                    <Send className="w-3 h-3" aria-hidden="true" />
                    Publish to {post.platform}
                  </button>
                )}
                {canDraft && (
                  <>
                    <button
                      type="button"
                      onClick={() => setForm(post)}
                      aria-label={`Edit post ${post.title}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-[#0F1E36] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePost(post)}
                      aria-label={`Delete post ${post.title}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
// 7. TEAM, ULTRA-GRANULAR RBAC & ATTENDANCE TAB
// ============================================================
export function TeamTab({
  employees,
  attendance,
  currentUserEmail,
  permissions,
  lang = 'en',
  onAction,
  onRequestConfirm,
  onOpenPermissions,
}: {
  employees: Employee[];
  attendance: AttendanceLog[];
  currentUserEmail: string;
  permissions: PermissionKey[];
  lang?: 'en' | 'bn';
  onAction: ActionHandler;
  onRequestConfirm: ConfirmHandler;
  onOpenPermissions: (emp: Employee) => void;
}) {
  const bn = lang === 'bn';
  const [empForm, setEmpForm] = useState<Partial<Employee> & { new_pin?: string }>({
    full_name: '',
    email: '',
    phone: '',
    role: 'Junior Counsellor',
    department: 'Counselling',
    status: 'Active',
    new_pin: '',
  });

  const canManageStaff = hasPermission(permissions, 'team.manage_staff');
  const canManagePerms = hasPermission(permissions, 'team.manage_permissions');
  const canSelfCheckin = hasPermission(permissions, 'attendance.self_checkin');
  const canViewAllAttendance = hasPermission(permissions, 'attendance.view_all');

  const handleSaveEmployee = async (e: FormEvent) => {
    e.preventDefault();
    const confirmed = await onRequestConfirm({
      variant: 'confirm',
      title: empForm.employee_id
        ? bn
          ? 'স্টাফ অ্যাকাউন্ট আপডেট করবেন?'
          : 'Update Staff Account?'
        : bn
        ? 'নতুন স্টাফ অ্যাকাউন্ট তৈরি করবেন?'
        : 'Create New Staff Account?',
      description: bn
        ? `"${empForm.full_name}" (${empForm.role}) টিম ডিরেক্টরিতে সেভ করা হবে।`
        : `Save "${empForm.full_name}" (${empForm.role}) in the team directory?`,
      confirmLabel: bn ? 'হ্যাঁ, সেভ করুন' : 'Save Staff',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;

    const ok = await onAction(
      'upsert_employee',
      empForm as Record<string, unknown>,
      'Staff account saved.'
    );
    if (ok) {
      setEmpForm({
        full_name: '',
        email: '',
        phone: '',
        role: 'Junior Counsellor',
        department: 'Counselling',
        status: 'Active',
        new_pin: '',
      });
    }
  };

  const handleDeleteEmployee = async (emp: Employee) => {
    const confirmed = await onRequestConfirm({
      variant: 'danger',
      title: bn ? 'স্টাফ অ্যাকাউন্ট মুছে ফেলবেন?' : 'Remove Staff Account?',
      description: bn
        ? `"${emp.full_name}" (${emp.email}) আর ড্যাশবোর্ডে লগইন করতে পারবেন না।`
        : `Remove "${emp.full_name}" (${emp.email})? They will immediately lose dashboard access.`,
      confirmLabel: bn ? 'হ্যাঁ, মুছে ফেলুন' : 'Remove Staff',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;
    await onAction(
      'delete_employee',
      { employee_id: emp.employee_id },
      `Removed staff ${emp.full_name}.`
    );
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Attendance Action Strip */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#0F1E36] flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#D49B2A]" aria-hidden="true" />
            {bn
              ? 'দৈনিক স্টাফ অ্যাটেনডেন্স ও সকাল ১০:৩০ এলার্ট'
              : 'Daily Staff Attendance & 10:30 AM Alert Desk'}
          </h3>
          <p className="text-slate-500 mt-0.5">
            Signed in as <span className="font-mono text-[#0F1E36]">{currentUserEmail}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canSelfCheckin && (
            <button
              type="button"
              onClick={() =>
                onAction(
                  'log_attendance',
                  { email: currentUserEmail, status: 'Present', note: 'Checked in via portal' },
                  'Attendance recorded for today.'
                )
              }
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 font-medium text-white bg-[#16A34A] hover:bg-[#15803D] rounded-md cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              {bn ? 'আজকের চেক-ইন' : 'Check In Today'}
            </button>
          )}
          {canViewAllAttendance && (
            <button
              type="button"
              onClick={() =>
                onAction(
                  'check_morning_attendance',
                  {},
                  'Morning attendance audit completed & alerts dispatched.'
                )
              }
              className="min-h-[40px] px-3.5 py-2 font-medium text-[#0F1E36] bg-white border border-slate-300 hover:border-[#0F1E36] rounded-md cursor-pointer"
            >
              {bn ? '১০:৩০ মিসিং এলার্ট চালান' : 'Run 10:30 AM Missing Alert'}
            </button>
          )}
        </div>
      </div>

      {/* Add / Edit Staff Form */}
      {canManageStaff && (
        <form
          onSubmit={handleSaveEmployee}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
        >
          <h3 className="text-sm font-semibold text-[#0F1E36]">
            {empForm.employee_id
              ? `Edit Staff (${empForm.employee_id})`
              : bn
              ? 'নতুন স্টাফ অ্যাকাউন্ট যোগ করুন'
              : 'Add New Staff Account'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              value={empForm.full_name || ''}
              onChange={(e) => setEmpForm((f) => ({ ...f, full_name: e.target.value }))}
              placeholder="Staff Full Name *"
              className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
            />
            <input
              required
              type="email"
              value={empForm.email || ''}
              onChange={(e) => setEmpForm((f) => ({ ...f, email: e.target.value }))}
              placeholder="Staff Login Email *"
              className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
            />
            <input
              value={empForm.phone || ''}
              onChange={(e) => setEmpForm((f) => ({ ...f, phone: e.target.value }))}
              placeholder="Phone"
              className="h-10 px-3 font-mono bg-[#F8FAFC] border border-slate-300 rounded-md"
            />
            <select
              aria-label="Staff role"
              value={empForm.role || 'Junior Counsellor'}
              onChange={(e) =>
                setEmpForm((f) => ({ ...f, role: e.target.value as EmployeeRole }))
              }
              className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
            >
              {EMPLOYEE_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <input
              value={empForm.department || ''}
              onChange={(e) => setEmpForm((f) => ({ ...f, department: e.target.value }))}
              placeholder="Department"
              className="h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md"
            />
            <input
              type="password"
              value={empForm.new_pin || ''}
              onChange={(e) => setEmpForm((f) => ({ ...f, new_pin: e.target.value }))}
              placeholder={
                empForm.employee_id ? 'New PIN (leave blank to keep)' : 'Set 4–16 char PIN *'
              }
              className="h-10 px-3 font-mono bg-[#F8FAFC] border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2">
            {empForm.employee_id && (
              <button
                type="button"
                onClick={() =>
                  setEmpForm({
                    full_name: '',
                    email: '',
                    phone: '',
                    role: 'Junior Counsellor',
                    department: 'Counselling',
                    status: 'Active',
                    new_pin: '',
                  })
                }
                className="min-h-[38px] px-3 py-1.5 border border-slate-300 rounded-md cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
            )}
            <button
              type="submit"
              className="min-h-[40px] px-4 py-2 font-semibold text-[#091324] bg-[#D49B2A] hover:bg-[#BC8720] rounded-md cursor-pointer"
            >
              {bn ? 'স্টাফ সেভ করুন' : 'Save Staff Account'}
            </button>
          </div>
        </form>
      )}

      {/* Mobile Staff Cards (md:hidden) */}
      {employees.length > 0 && (
        <div className="space-y-3 md:hidden">
          {employees.map((emp) => (
            <div
              key={emp.employee_id}
              className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-sm text-[#0F1E36]">{emp.full_name}</p>
                  <p className="font-mono text-[11px] text-slate-500">{emp.email}</p>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {emp.role} · {emp.department}
                  </p>
                </div>
                <span
                  className={
                    emp.status === 'Active' ? 'text-[#16A34A] font-medium' : 'text-slate-400'
                  }
                >
                  {emp.status}
                </span>
              </div>
              <div className="flex items-center gap-2 pt-1">
                {canManagePerms && (
                  <button
                    type="button"
                    onClick={() => onOpenPermissions(emp)}
                    className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 font-semibold text-[#0F1E36] bg-[#F3E5C2]/30 border border-[#D49B2A]/50 hover:bg-[#F3E5C2]/55 rounded cursor-pointer"
                  >
                    <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                    Permissions
                  </button>
                )}
                {canManageStaff && (
                  <>
                    <button
                      type="button"
                      onClick={() => setEmpForm({ ...emp, new_pin: '' })}
                      aria-label={`Edit staff ${emp.full_name}`}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center border border-slate-200 rounded text-slate-600 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {emp.role !== 'Super Admin' && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteEmployee(emp)}
                        aria-label={`Delete staff ${emp.full_name}`}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center border border-red-200 rounded text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Desktop Staff Directory (hidden md:block) */}
      {employees.length > 0 && (
        <div className="hidden md:block bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#F8FAFC] border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Staff Member</th>
                  <th className="px-4 py-3 font-medium">Role &amp; Department</th>
                  <th className="px-4 py-3 font-medium">PIN &amp; Status</th>
                  <th className="px-4 py-3 font-medium text-right">Granular Access &amp; Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {employees.map((emp) => (
                  <tr key={emp.employee_id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#0F1E36]">{emp.full_name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{emp.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#0F1E36]">{emp.role}</p>
                      <p className="text-[11px] text-slate-500">{emp.department}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p
                        className={
                          emp.status === 'Active' ? 'text-[#16A34A] font-medium' : 'text-slate-400'
                        }
                      >
                        {emp.status}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {emp.pin_hash ? 'PIN Set' : 'No PIN'} ·{' '}
                        {emp.permissions?.length || 0} custom perms
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {canManagePerms && (
                          <button
                            type="button"
                            onClick={() => onOpenPermissions(emp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-[#0F1E36] bg-[#F3E5C2]/30 border border-[#D49B2A]/50 hover:bg-[#F3E5C2]/55 rounded cursor-pointer"
                          >
                            <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                            Permissions (51)
                          </button>
                        )}
                        {canManageStaff && (
                          <>
                            <button
                              type="button"
                              onClick={() => setEmpForm({ ...emp, new_pin: '' })}
                              aria-label={`Edit staff ${emp.full_name}`}
                              className="p-1.5 text-slate-500 hover:text-[#0F1E36] cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {emp.role !== 'Super Admin' && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteEmployee(emp)}
                                aria-label={`Delete staff ${emp.full_name}`}
                                className="p-1.5 text-slate-500 hover:text-red-700 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Attendance Log */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-slate-200 font-semibold text-[#0F1E36]">
          {bn ? 'সাম্প্রতিক অ্যাটেনডেন্স লগ' : 'Recent Attendance Logs'} ({attendance.length})
        </div>
        <div className="divide-y divide-slate-100">
          {attendance.slice(0, 12).map((a) => (
            <div key={a.log_id} className="px-4 py-2.5 flex items-center justify-between gap-2">
              <div>
                <span className="font-medium text-[#0F1E36]">{a.employee_name}</span>{' '}
                <span className="text-slate-500">({a.date})</span>
              </div>
              <div className="font-mono text-[11px] text-slate-600">
                In: {a.check_in_time} · {a.status}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================
// 8. ORGANIZATION SETTINGS (WITH MEDIA UPLOADERS) & AUDIT LOGS
// ============================================================
export function SettingsTab({
  token,
  settings,
  auditLogs,
  permissions,
  lang = 'en',
  saving = false,
  onAction,
  onRequestConfirm,
}: {
  token: string;
  settings: SiteSettings;
  auditLogs: AuditLogEntry[];
  permissions: PermissionKey[];
  lang?: 'en' | 'bn';
  saving?: boolean;
  onAction: ActionHandler;
  onRequestConfirm: ConfirmHandler;
}) {
  const bn = lang === 'bn';
  const [form, setForm] = useState<SiteSettings>(settings);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const canEditSettings = hasPermission(permissions, 'settings.view_edit');
  const canViewAudit = hasPermission(permissions, 'audit.view');

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const confirmed = await onRequestConfirm({
      variant: 'confirm',
      title: bn ? 'ওয়েবসাইট সেটিংস আপডেট করবেন?' : 'Save Website & Brand Settings?',
      description: bn
        ? 'প্রতিষ্ঠানের নাম, লোগো, হিরো ব্যানার ও যোগাযোগের তথ্য সাথে সাথে লাইভ ওয়েবসাইটে আপডেট হবে।'
        : 'Your branding, logo, hero banner, and contact details will immediately go live on the public website.',
      confirmLabel: bn ? 'হ্যাঁ, সেভ করুন' : 'Save Settings Live',
      cancelLabel: bn ? 'বাতিল' : 'Cancel',
    });
    if (!confirmed) return;

    await onAction(
      'save_settings',
      form as unknown as Record<string, unknown>,
      bn ? 'সেটিংস সফলভাবে সেভ ও লাইভ হয়েছে।' : 'Settings saved successfully.'
    );
  };

  const field = (id: string, label: string, key: keyof SiteSettings, mono = false) => (
    <div key={key}>
      <label htmlFor={id} className="block font-medium text-[#0F1E36] mb-1">
        {label}
      </label>
      <input
        id={id}
        disabled={!canEditSettings}
        value={form[key] || ''}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        className={`w-full h-10 px-3 bg-[#F8FAFC] border border-slate-300 rounded-md focus:bg-white focus:border-[#D49B2A] focus:outline-none disabled:opacity-60 ${
          mono ? 'font-mono' : ''
        }`}
      />
    </div>
  );

  return (
    <div className="space-y-6 text-xs">
      {canEditSettings && (
        <form
          onSubmit={handleSave}
          className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-[#0F1E36]">
                {bn
                  ? 'প্রতিষ্ঠানের প্রোফাইল, ব্র্যান্ডিং ও ওয়েবসাইট সেটিংস'
                  : 'Organization Profile & Website Settings'}
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {bn
                  ? 'লোগো, হিরো ব্যানার, যোগাযোগের তথ্য, সোশ্যাল লিংক এবং হোমপেজ হাইলাইটস পরিবর্তন করুন।'
                  : 'Update organization branding, logo, hero banner, contact information, and homepage highlights.'}
              </p>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] px-5 py-2 font-semibold text-[#091324] bg-[#D49B2A] hover:bg-[#BC8720] rounded-md cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {saving
                ? bn
                  ? 'সেভ হচ্ছে...'
                  : 'Saving...'
                : bn
                ? 'সেটিংস সেভ করুন'
                : 'Save Settings'}
            </button>
          </div>

          {/* Brand Visual Assets: Logo & Hero Banner Uploaders */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pb-4 border-b border-slate-200">
            <MediaUploader
              token={token}
              bucket="logos"
              aspect="logo"
              preservePng
              label={bn ? 'প্রতিষ্ঠানের লোগো' : 'Organization Logo'}
              hint={
                bn
                  ? 'ফাঁকা রাখলে ডিফল্ট মেটালিক নেভি PNG লোগো ব্যবহৃত হবে; চাইলে নতুন PNG/WebP আপলোড করুন।'
                  : 'Defaults to the transparent metallic Navy brand PNG if blank; upload PNG/WebP to override.'
              }
              value={form.logo_url || ''}
              onChange={(url) => setForm((f) => ({ ...f, logo_url: url }))}
            />
            <MediaUploader
              token={token}
              bucket="logos"
              aspect="wide"
              label={bn ? 'হোমপেজ হিরো ব্যানার ফটো' : 'Homepage Hero Banner Photo'}
              hint={
                bn
                  ? 'ছবি না দিলে ডিপ নেভি (#091324) ও সোনালী বর্ডারের ব্র্যান্ড কার্ড দেখাবে।'
                  : 'Leave empty to display the Deep Satin Navy & Gold institutional brand card on the homepage.'
              }
              value={form.hero_image_url || ''}
              onChange={(url) => setForm((f) => ({ ...f, hero_image_url: url }))}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {field('set-cname', 'Company Name (English)', 'company_name')}
            {field('set-cname-bn', 'প্রতিষ্ঠানের নাম (বাংলা)', 'company_name_bn')}
            {field('set-tag', 'Tagline (English)', 'tagline')}
            {field('set-tag-bn', 'ট্যাগলাইন (বাংলা)', 'tagline_bn')}
            {field('set-phone', 'Phone Number (English)', 'phone', true)}
            {field('set-phone-bn', 'ফোন নম্বর (বাংলা)', 'phone_bn', true)}
            {field('set-wa', 'WhatsApp Number (digits with country code)', 'whatsapp_number', true)}
            {field('set-email', 'Official Email', 'email', true)}
            {field('set-addr', 'Office Address (English)', 'address')}
            {field('set-addr-bn', 'অফিসের ঠিকানা (বাংলা)', 'address_bn')}
            {field('set-hrs', 'Office Hours (English)', 'office_hours')}
            {field('set-hrs-bn', 'অফিস সময় (বাংলা)', 'office_hours_bn')}
            {field('set-fb', 'Facebook Page URL', 'facebook_url')}
            {field('set-ig', 'Instagram Profile URL', 'instagram_url')}
            {field('set-yt', 'YouTube Channel URL', 'youtube_url')}
            {field('set-li', 'LinkedIn Page URL', 'linkedin_url')}
            {field('set-htitle', 'Hero Headline (English)', 'hero_title')}
            {field('set-htitle-bn', 'হিরো শিরোনাম (বাংলা)', 'hero_title_bn')}
            {field('set-hsub', 'Hero Subtitle (English)', 'hero_subtitle')}
            {field('set-hsub-bn', 'হিরো সাবটাইটেল (বাংলা)', 'hero_subtitle_bn')}
            {field('set-waintro', 'WhatsApp Menu Intro (English)', 'whatsapp_menu_intro')}
            {field('set-waintro-bn', 'WhatsApp মেনু ইন্ট্রো (বাংলা)', 'whatsapp_menu_intro_bn')}
            {field('set-disc', 'Footer Legal Disclaimer (English)', 'footer_disclaimer')}
            {field('set-disc-bn', 'ফুটার ডিসক্লেইমার (বাংলা)', 'footer_disclaimer_bn')}
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <h4 className="font-semibold text-[#0F1E36]">
              {bn ? 'হোমপেজ মূল পরিসংখ্যান' : 'Homepage Key Highlights'}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {field('set-s1v', 'Highlight 1 Value', 'stat_1_value', true)}
              {field('set-s1e', 'Highlight 1 Label (EN)', 'stat_1_label_en')}
              {field('set-s1b', 'Highlight 1 Label (BN)', 'stat_1_label_bn')}

              {field('set-s2v', 'Highlight 2 Value', 'stat_2_value', true)}
              {field('set-s2e', 'Highlight 2 Label (EN)', 'stat_2_label_en')}
              {field('set-s2b', 'Highlight 2 Label (BN)', 'stat_2_label_bn')}

              {field('set-s3v', 'Highlight 3 Value', 'stat_3_value', true)}
              {field('set-s3e', 'Highlight 3 Label (EN)', 'stat_3_label_en')}
              {field('set-s3b', 'Highlight 3 Label (BN)', 'stat_3_label_bn')}

              {field('set-s4v', 'Highlight 4 Value', 'stat_4_value', true)}
              {field('set-s4e', 'Highlight 4 Label (EN)', 'stat_4_label_en')}
              {field('set-s4b', 'Highlight 4 Label (BN)', 'stat_4_label_bn')}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 font-semibold text-[#091324] bg-[#D49B2A] hover:bg-[#BC8720] rounded-md cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {saving
                ? bn
                  ? 'সেভ হচ্ছে...'
                  : 'Saving...'
                : bn
                ? 'সেটিংস সেভ করুন'
                : 'Save Settings'}
            </button>
          </div>
        </form>
      )}

      {/* Supabase Primary & Google Sheet/Drive Auto-Backup Sync Controls */}
      {canEditSettings && (
        <SupabaseSyncPanel
          token={token}
          lang={lang}
          onRequestConfirm={onRequestConfirm}
        />
      )}

      {/* Live Database, Schema & Google Drive Storage Health Check */}
      {canEditSettings && (
        <BackendHealthPanel
          token={token}
          lang={lang}
          onRequestConfirm={onRequestConfirm}
        />
      )}

      {/* System Audit Logs */}
      {canViewAudit && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 bg-[#F8FAFC] border-b border-slate-200 font-semibold text-[#0F1E36]">
            {bn ? 'সিকিউরিটি ও অ্যাকশন অডিট লগ' : 'Security & Action Audit Trail'} ({auditLogs.length})
          </div>
          {auditLogs.length === 0 ? (
            <p className="p-5 text-center text-slate-500">
              {bn ? 'এখনো কোনো অডিট লগ নেই।' : 'No audit entries recorded yet.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {auditLogs.slice(0, 30).map((log) => (
                <div
                  key={log.audit_id}
                  className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-semibold text-[#0F1E36]">{log.actor_name}</span>{' '}
                    <span className="font-mono text-[11px] font-semibold text-[#9A6D14]">{log.action}</span>{' '}
                    <span className="text-slate-600">— {log.summary}</span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-400">
                    {new Date(log.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
