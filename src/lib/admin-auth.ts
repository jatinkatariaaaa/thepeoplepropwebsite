import { cache } from 'react';
import { createServerClient } from '@supabase/ssr';
import type { User } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { supabaseAdmin } from '@/lib/supabase';
import type { AdminRole } from '@/lib/admin-context';

/**
 * The one admin rule for the site. The admin panel, its API routes and the dashboard's "Admin panel"
 * button all ask this, so whoever can open /admin also gets the button.
 *
 * Access lives in admin_roles. profiles.is_admin mirrors it: database triggers keep the two in step
 * (supabase/migrations/20261123130916_unify_admin_access.sql), so there is one kind of admin and a bare
 * is_admin counts as super_admin. Returns null for everyone else. Throws when the lookup itself fails,
 * so a database error never reads as "not an admin" or the other way round.
 */
export async function getAdminRole(userId: string): Promise<AdminRole | null> {
  const [role, profile] = await Promise.all([
    supabaseAdmin.from('admin_roles').select('role').eq('user_id', userId).maybeSingle(),
    supabaseAdmin.from('profiles').select('is_admin').eq('id', userId).maybeSingle(),
  ]);
  if (role.error || profile.error) throw new Error('Unable to verify admin role');
  if (role.data?.role) return role.data.role as AdminRole;
  return profile.data?.is_admin === true ? 'super_admin' : null;
}

/**
 * When this account's read-only demo access ends, or null when it has none (admin_demo_access: not
 * revoked and not yet expired). Demo viewers are never in admin_roles, so the database and every
 * admin check that does not come through here keeps treating them as an ordinary user.
 */
export async function getDemoAccessUntil(userId: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from('admin_demo_access')
    .select('expires_at')
    .eq('user_id', userId)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) throw new Error('Unable to verify admin role');
  return data?.expires_at ?? null;
}

export interface AdminSession {
  user: User;
  role: AdminRole;
  email: string;
  /** A demo viewer: sees what a super admin sees, changes nothing. */
  readOnly: boolean;
  /** When a demo viewer's access ends. */
  demoUntil: string | null;
}

const READ_METHODS = new Set(['GET', 'HEAD']);

async function resolveAdmin(allowDemoViewer: boolean): Promise<AdminSession> {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll() { return cookieStore.getAll(); } } }
  );

  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    throw new Error('Unauthorized');
  }

  const email = user.email || '';
  const role = await getAdminRole(user.id);
  if (role) return { user, role, email, readOnly: false, demoUntil: null };

  if (allowDemoViewer) {
    const demoUntil = await getDemoAccessUntil(user.id);
    // A demo viewer may look at everything a super admin can, so the existing page and route role
    // checks let it read. It can never write: see getAdminUser.
    if (demoUntil) return { user, role: 'super_admin', email, readOnly: true, demoUntil };
  }
  throw new Error('Forbidden');
}

/**
 * The signed-in admin for an API route. A demo viewer gets through only for GET and HEAD requests;
 * every other method, and every call without a request (Server Functions), refuses it with 'Forbidden'.
 */
export async function getAdminUser(request?: Request): Promise<AdminSession> {
  return resolveAdmin(!!request && READ_METHODS.has(request.method.toUpperCase()));
}

/**
 * The signed-in admin for rendering an admin page or for a Server Function that only reads. Lets a demo
 * viewer in (readOnly: true). Never use it where something is written. Deduplicated per request.
 */
export const getAdminReader = cache(async (): Promise<AdminSession> => resolveAdmin(true));

export async function requireRole(request: Request, allowedRoles: string[]) {
  const admin = await getAdminUser(request);
  if (!allowedRoles.includes(admin.role) && admin.role !== 'super_admin') {
    throw new Error('Forbidden');
  }
  return admin;
}

export async function logAudit(params: {
  adminId: string;
  adminEmail: string;
  action: string;
  entityType: string;
  entityId?: string;
  oldValue?: any;
  newValue?: any;
  request?: Request;
}) {
  let ipAddress = '';
  let userAgent = '';

  if (params.request) {
    ipAddress = params.request.headers.get('x-forwarded-for') || '';
    userAgent = params.request.headers.get('user-agent') || '';
  }

  await supabaseAdmin.from('audit_logs').insert({
    admin_id: params.adminId,
    admin_email: params.adminEmail,
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId,
    old_value: params.oldValue ? JSON.parse(JSON.stringify(params.oldValue)) : null,
    new_value: params.newValue ? JSON.parse(JSON.stringify(params.newValue)) : null,
    ip_address: ipAddress,
    user_agent: userAgent
  });
}
