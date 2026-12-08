import { NextResponse } from 'next/server';
import { formatGeminiErrorBn } from '@/lib/ai-team/geminiClient';
import { runDailyAutoSocialPipeline } from '@/lib/ai-team/pipelines';
import { verifyAppsScriptCronSecret } from '@/lib/ai-team/socialAutomation';
import { sanitizeUserFacingError } from '@/lib/security';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function extractCronSecret(request: Request): string {
  const headerSecret = request.headers.get('x-apps-script-secret');
  if (headerSecret && headerSecret.trim()) {
    return headerSecret.trim();
  }
  const authHeader = request.headers.get('authorization') || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

/**
 * Secured Daily Automated Social Content Trigger Endpoint
 * Invoked by Google Apps Script Time-Driven Trigger (`triggerDailySocialContent`).
 * Verified exclusively with server-side APPS_SCRIPT_SECRET (timing-safe).
 */
export async function POST(request: Request) {
  if (!process.env.APPS_SCRIPT_SECRET?.trim()) {
    return NextResponse.json(
      {
        ok: false,
        error: 'APPS_SCRIPT_SECRET is not configured on the server.',
      },
      { status: 503 }
    );
  }

  const providedSecret = extractCronSecret(request);
  if (!verifyAppsScriptCronSecret(providedSecret)) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Unauthorized: invalid APPS_SCRIPT_SECRET.',
      },
      { status: 401 }
    );
  }

  try {
    const result = await runDailyAutoSocialPipeline({
      actor: {
        email: 'cron@wasiaworld.system',
        name: 'Apps Script Daily Social Trigger',
      },
    });

    return NextResponse.json(
      {
        ok: result.ok,
        skipped: result.skipped,
        reason: result.reason,
        dateBdt: result.dateBdt,
        dailyLimit: result.dailyLimit,
        generatedTodayBefore: result.generatedTodayBefore,
        generatedNow: result.generatedNow,
        totalGeneratedToday: result.generatedTodayBefore + result.generatedNow,
        taskIds: result.tasks.map((t) => t.id),
      },
      {
        status: result.ok ? 200 : 503,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch (err) {
    console.error('[Daily Social Cron] Execution error:', err);
    const rawMsg = err instanceof Error ? err.message : String(err);
    const message =
      /gemini|404|429|quota|api_key|not_found/i.test(rawMsg)
        ? formatGeminiErrorBn(err)
        : sanitizeUserFacingError(err, 'ডেইলি অটো-কনটেন্ট জেনারেট করতে সমস্যা হয়েছে।');
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
