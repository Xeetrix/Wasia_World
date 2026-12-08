import { NextResponse } from 'next/server';
import { authenticateAdminRequest } from '@/lib/adminAuth';
import {
  getHybridBackendStatus,
  migrateGoogleSheetsToSupabase,
  recordAuditLog,
  retryPendingBackupSyncQueue,
} from '@/lib/dataStore';
import { sanitizeUserFacingError } from '@/lib/security';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  const auth = await authenticateAdminRequest(request, {
    requiredAnyPermission: ['settings.view_edit', 'dashboard.view'],
    forbiddenMessage: 'You do not have permission to view Supabase sync status.',
  });
  if (!auth.ok) return auth.response;

  try {
    const status = await getHybridBackendStatus();
    return NextResponse.json(
      { ok: true, data: status },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[api/admin/supabase-sync GET] Error:', err);
    return NextResponse.json(
      {
        ok: false,
        error: sanitizeUserFacingError(err, 'Could not load Supabase hybrid sync status.'),
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await authenticateAdminRequest(request, {
    requiredAnyPermission: 'settings.view_edit',
    forbiddenMessage: 'Only administrators with Settings permission can run migration or sync retry.',
  });
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json()) as { action?: string };
    const action = String(body?.action || '').trim();

    if (action === 'migrate_from_sheets') {
      const result = await migrateGoogleSheetsToSupabase();
      await recordAuditLog({
        actor_email: auth.session.email,
        actor_name: auth.session.fullName,
        action: 'supabase.migrate_from_sheets',
        target: 'All 18 Tabs',
        summary: `Migrated ${result.totalRows} rows from Google Sheets into Supabase PostgreSQL.`,
      });
      const status = await getHybridBackendStatus();
      return NextResponse.json(
        { ok: true, data: { result, status } },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (action === 'retry_sync_queue') {
      const result = await retryPendingBackupSyncQueue();
      await recordAuditLog({
        actor_email: auth.session.email,
        actor_name: auth.session.fullName,
        action: 'supabase.retry_sync_queue',
        target: 'sync_queue',
        summary: `Retried ${result.processed} backup jobs (${result.synced} synced, ${result.failed} failed, ${result.remaining} remaining).`,
      });
      const status = await getHybridBackendStatus();
      return NextResponse.json(
        { ok: true, data: { result, status } },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      { ok: false, error: 'Unknown action. Expected migrate_from_sheets or retry_sync_queue.' },
      { status: 400 }
    );
  } catch (err) {
    console.error('[api/admin/supabase-sync POST] Error:', err);
    return NextResponse.json(
      {
        ok: false,
        error: sanitizeUserFacingError(
          err,
          'Hybrid database sync operation failed. Verify environment variables and try again.'
        ),
      },
      { status: 400 }
    );
  }
}
