import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const PUBLIC_MEDIA_BUCKET = 'public-media';

export type PublicMediaCategory =
  | 'logos'
  | 'countries'
  | 'blogs'
  | 'stories'
  | 'notices'
  | 'marketing';

declare global {
  var _wasiaSupabaseAdmin: SupabaseClient | null | undefined;
}

export function getSupabaseUrl(env: Record<string, string | undefined> = process.env): string {
  return String(env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
}

export function getSupabaseServiceRoleKey(
  env: Record<string, string | undefined> = process.env
): string {
  return String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
}

export function isSupabaseConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  const url = getSupabaseUrl(env);
  const key = getSupabaseServiceRoleKey(env);
  return Boolean(url && /^https:\/\//i.test(url) && key.length > 20);
}

/**
 * Returns a server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * Never import or expose this module in client components.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;

  if (!global._wasiaSupabaseAdmin) {
    global._wasiaSupabaseAdmin = createClient(getSupabaseUrl(), getSupabaseServiceRoleKey(), {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }
  return global._wasiaSupabaseAdmin;
}

export function buildPublicMediaStoragePath(input: {
  bucket: PublicMediaCategory;
  subfolder?: string;
  fileName: string;
}): string {
  const safeSub = input.subfolder
    ? String(input.subfolder)
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 64)
    : '';
  const safeFile =
    String(input.fileName || 'asset')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 120) || 'asset';
  const uniqueName = `${Date.now()}-${safeFile}`;
  return safeSub ? `${input.bucket}/${safeSub}/${uniqueName}` : `${input.bucket}/${uniqueName}`;
}

/**
 * Uploads public media (logos, country banners, blog covers, success stories, notices, marketing)
 * directly to Supabase Storage 'public-media' CDN bucket for fast global delivery.
 */
export async function uploadPublicMediaToSupabase(input: {
  bucket: PublicMediaCategory;
  subfolder?: string;
  fileName: string;
  mimeType: string;
  base64Content: string;
}): Promise<{ path: string; publicUrl: string }> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    throw new Error('Supabase Storage is not configured.');
  }

  const storagePath = buildPublicMediaStoragePath({
    bucket: input.bucket,
    subfolder: input.subfolder,
    fileName: input.fileName,
  });

  const cleanBase64 = String(input.base64Content || '')
    .replace(/^data:[^;]+;base64,/, '')
    .trim();
  const buffer = Buffer.from(cleanBase64, 'base64');

  const { error } = await supabase.storage.from(PUBLIC_MEDIA_BUCKET).upload(storagePath, buffer, {
    contentType: input.mimeType,
    cacheControl: '31536000',
    upsert: false,
  });

  if (error) {
    throw new Error(`Supabase Storage upload failed: ${error.message}`);
  }

  const { data } = supabase.storage.from(PUBLIC_MEDIA_BUCKET).getPublicUrl(storagePath);
  if (!data?.publicUrl) {
    throw new Error('Supabase Storage did not return a public URL.');
  }

  return {
    path: storagePath,
    publicUrl: data.publicUrl,
  };
}
