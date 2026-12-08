import { publishOrScheduleMetaPost, type MetaPlatformPublishOutcome } from './metaHub';
import { isSafeWebhookUrl, sanitizeExternalUrl } from './security';
import type { MarketingPost } from './types';

export interface SocialPublishResult {
  ok: boolean;
  platform: MarketingPost['platform'];
  externalPostId?: string;
  publishedLink?: string;
  log: string;
}

export interface DirectMetaPublishRequest {
  platforms: ('Facebook' | 'Instagram')[];
  facebookCaption: string;
  instagramCaption?: string;
  imageUrl?: string;
  mode: 'publish_now' | 'schedule';
  scheduledAt?: string;
}

export function getSocialIntegrationStatus() {
  return {
    facebookConfigured: Boolean(process.env.META_PAGE_ID && process.env.META_PAGE_ACCESS_TOKEN),
    instagramConfigured: Boolean(
      process.env.META_IG_BUSINESS_ACCOUNT_ID && process.env.META_PAGE_ACCESS_TOKEN
    ),
    webhookConfigured: Boolean(process.env.SOCIAL_WEBHOOK_URL),
  };
}

/**
 * Unified direct Meta publishing & scheduling entrypoint used by AI Team HQ
 * (Social Media Studio & Approval Inbox) and Marketing automation.
 */
export async function publishOrScheduleSocialChannel(
  input: DirectMetaPublishRequest
): Promise<{
  ok: boolean;
  results: MetaPlatformPublishOutcome[];
}> {
  const safeImageUrl = sanitizeExternalUrl(input.imageUrl || '');
  const platforms = input.platforms.filter(
    (p): p is 'Facebook' | 'Instagram' => p === 'Facebook' || p === 'Instagram'
  );
  if (platforms.length === 0) {
    return {
      ok: false,
      results: [
        {
          platform: 'Facebook',
          ok: false,
          message: 'অন্তত একটি প্ল্যাটফর্ম (Facebook বা Instagram) নির্বাচন করুন।',
        },
      ],
    };
  }

  return publishOrScheduleMetaPost({
    platforms,
    facebookCaption: input.facebookCaption,
    instagramCaption: input.instagramCaption || input.facebookCaption,
    imageUrl: safeImageUrl || undefined,
    mode: input.mode,
    scheduledAt: input.mode === 'schedule' ? input.scheduledAt : undefined,
  });
}

export async function publishToSocialChannel(post: MarketingPost): Promise<SocialPublishResult> {
  const caption = [post.title, post.caption_brief].filter(Boolean).join('\n\n');
  const imageUrl = sanitizeExternalUrl(post.asset_drive_url);

  // 1 & 2. Direct Facebook / Instagram Publishing via unified auto-resolving Meta Hub engine
  if (post.platform === 'Facebook' || post.platform === 'Instagram') {
    const { results } = await publishOrScheduleSocialChannel({
      platforms: [post.platform],
      facebookCaption: caption,
      instagramCaption: caption,
      imageUrl,
      mode: 'publish_now',
    });
    const outcome = results[0];
    return {
      ok: Boolean(outcome?.ok),
      platform: post.platform,
      externalPostId: outcome?.externalPostId,
      publishedLink: outcome?.publishedLink,
      log:
        outcome?.message ||
        `Unable to publish to ${post.platform} right now. Please try again later.`,
    };
  }

  // 3. LinkedIn, YouTube, TikTok external publishing connector
  const webhookUrl = process.env.SOCIAL_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    console.warn(`[metaPublisher] ${post.platform} publishing skipped: SOCIAL_WEBHOOK_URL missing.`);
    return {
      ok: false,
      platform: post.platform,
      log: `${post.platform} publishing is not connected yet. Please contact your system administrator.`,
    };
  }
  if (!isSafeWebhookUrl(webhookUrl)) {
    console.error('[metaPublisher] SOCIAL_WEBHOOK_URL failed URL safety check.');
    return {
      ok: false,
      platform: post.platform,
      log: `${post.platform} publishing could not be completed. Please contact your system administrator.`,
    };
  }

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.AUTOMATION_WEBHOOK_SECRET
        ? { 'x-webhook-secret': process.env.AUTOMATION_WEBHOOK_SECRET }
        : {}),
    },
    body: JSON.stringify({
      event: 'social.publish',
      platform: post.platform,
      post_id: post.post_id,
      title: post.title,
      caption,
      asset_url: imageUrl,
      country_focus: post.country_focus,
      scheduled_date: post.scheduled_date,
    }),
    cache: 'no-store',
  });

  if (!res.ok) {
    console.error(
      `[metaPublisher] Social connector returned HTTP ${res.status} for ${post.platform}.`
    );
    return {
      ok: false,
      platform: post.platform,
      log: `Unable to publish to ${post.platform} right now. Please try again later.`,
    };
  }

  return {
    ok: true,
    platform: post.platform,
    externalPostId: `PUB-${Date.now().toString().slice(-6)}`,
    log: `Sent to ${post.platform} publishing channel.`,
  };
}
