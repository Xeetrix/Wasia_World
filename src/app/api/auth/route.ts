import { NextResponse } from 'next/server';
import {
  claimFirstRunAdmin,
  getClaimedAdmin,
  hasEnvBootstrapAdmin,
  signSessionToken,
  verifyEnvBootstrapAdmin,
  verifyPin,
} from '@/lib/auth';
import { getAllEmployeesForAuth, isPersistentBackendConnected, upsertEmployeeRecord } from '@/lib/dataStore';
import { resolvePermissionsForEmployee } from '@/lib/permissions';
import { sanitizeUserFacingError } from '@/lib/security';
import { PERMISSION_KEYS } from '@/lib/types';

export async function GET() {
  const employees = await getAllEmployeesForAuth();
  const hasEmployeePins = employees.some((e) => Boolean(e.pin_hash));
  const needsClaim = !hasEnvBootstrapAdmin() && !getClaimedAdmin() && !hasEmployeePins;

  return NextResponse.json(
    {
      ok: true,
      needsClaim,
      connected: isPersistentBackendConnected(),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const mode = String(body.mode || 'login');
    const email = String(body.email || '').trim().toLowerCase();
    const pin = String(body.pin || '').trim();
    const fullName = String(body.fullName || '').trim();

    if (!email || !email.includes('@')) {
      return NextResponse.json({ ok: false, error: 'Please enter a valid staff email address.' }, { status: 400 });
    }
    if (pin.length < 4 || pin.length > 24) {
      return NextResponse.json({ ok: false, error: 'PIN must be between 4 and 24 characters.' }, { status: 400 });
    }

    if (mode === 'claim') {
      const employees = await getAllEmployeesForAuth();
      const hasEmployeePins = employees.some((e) => Boolean(e.pin_hash));
      if (hasEnvBootstrapAdmin() || getClaimedAdmin() || hasEmployeePins) {
        return NextResponse.json(
          { ok: false, error: 'Admin access is already configured. Please sign in instead.' },
          { status: 409 }
        );
      }

      const claimed = claimFirstRunAdmin(email, fullName || 'Managing Partner', pin);
      const allPerms = [...PERMISSION_KEYS];
      await upsertEmployeeRecord({
        employee_id: 'EMP-ADMIN',
        full_name: claimed.fullName,
        email: claimed.email,
        phone: '',
        role: 'Super Admin',
        pin_hash: claimed.pinHash,
        department: 'Executive Management',
        permissions: allPerms,
        assigned_tasks: [],
        doc_folder_url: 'https://drive.google.com',
        status: 'Active',
        joined_at: new Date().toISOString().slice(0, 10),
      });

      const token = signSessionToken({
        email: claimed.email,
        fullName: claimed.fullName,
        role: 'Super Admin',
        permissions: allPerms,
      });

      return NextResponse.json({
        ok: true,
        token,
        user: {
          email: claimed.email,
          fullName: claimed.fullName,
          role: 'Super Admin',
          permissions: allPerms,
        },
      });
    }

    // 1. Check server-side env bootstrap PIN
    const envMatch = verifyEnvBootstrapAdmin(email, pin);
    if (envMatch) {
      const token = signSessionToken({
        email: envMatch.email,
        fullName: envMatch.fullName,
        role: 'Super Admin',
        permissions: envMatch.permissions,
      });
      return NextResponse.json({
        ok: true,
        token,
        user: {
          email: envMatch.email,
          fullName: envMatch.fullName,
          role: 'Super Admin',
          permissions: envMatch.permissions,
        },
      });
    }

    // 2. Check claimed preview admin
    const claimed = getClaimedAdmin();
    if (claimed && claimed.email === email && verifyPin(pin, claimed.pinHash)) {
      const allPerms = [...PERMISSION_KEYS];
      const token = signSessionToken({
        email: claimed.email,
        fullName: claimed.fullName,
        role: 'Super Admin',
        permissions: allPerms,
      });
      return NextResponse.json({
        ok: true,
        token,
        user: {
          email: claimed.email,
          fullName: claimed.fullName,
          role: 'Super Admin',
          permissions: allPerms,
        },
      });
    }

    // 3. Check Employees sheet/store with granular atomic permissions
    const employees = await getAllEmployeesForAuth();
    const matchedEmployee = employees.find(
      (e) => e.email.toLowerCase() === email && e.status === 'Active' && verifyPin(pin, e.pin_hash)
    );

    if (matchedEmployee) {
      const permissions = resolvePermissionsForEmployee(matchedEmployee);
      const token = signSessionToken({
        email: matchedEmployee.email,
        fullName: matchedEmployee.full_name,
        role: matchedEmployee.role,
        permissions,
      });
      return NextResponse.json({
        ok: true,
        token,
        user: {
          email: matchedEmployee.email,
          fullName: matchedEmployee.full_name,
          role: matchedEmployee.role,
          permissions,
        },
      });
    }

    return NextResponse.json(
      { ok: false, error: 'Invalid staff email or PIN. Please try again.' },
      { status: 401 }
    );
  } catch (err) {
    console.error('[api/auth] Sign-in error:', err);
    return NextResponse.json(
      {
        ok: false,
        error: sanitizeUserFacingError(
          err,
          'Unable to complete sign-in right now. Please try again.'
        ),
      },
      { status: 500 }
    );
  }
}
