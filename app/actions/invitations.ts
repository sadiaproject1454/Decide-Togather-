'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { requireUser, verifyCallerIsWorkspaceAdmin } from '@/app/lib/auth';
import {
  buildInvitationUrl,
  buildSafeInvitationReturnPath,
  generateInvitationToken,
  hashInvitationToken,
  parseInvitationEmail,
  parseInvitationRole,
  parseRawInvitationToken,
  resolveValidatedAppOrigin,
} from '@/app/lib/invitations';
import type {
  WorkspaceInvitationItem,
  WorkspaceInvitationStatus,
  WorkspaceRole,
} from '@/app/lib/types';

export interface InvitationActionState {
  error?: string;
  success?: string;
  actionId?: number;
  invitationUrl?: string;
  invitation?: WorkspaceInvitationItem;
  revokedInvitationId?: number;
}

export interface AcceptInvitationActionState {
  error?: string;
}

const INVITATION_SELECT_COLUMNS =
  'id, workspace_id, invited_email, role, status, invited_by, accepted_by, revoked_by, expires_at, accepted_at, revoked_at, created_at';

function mapInvitationDbError(
  error: { code?: string; message?: string } | null,
  fallback: string
): string {
  const code = error?.code ?? '';
  const msg = error?.message ?? '';

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    msg.includes('relation "public.workspace_invitations" does not exist')
  ) {
    return 'Database migration 20261130000001_workspace_invitations.sql must be applied in Supabase before managing invitations.';
  }
  if (msg.includes('already a member of the workspace')) {
    return 'This user is already a member of the workspace.';
  }
  if (
    msg.includes('active pending invitation already exists') ||
    msg.includes('workspace_invitations_active_pending_uidx')
  ) {
    return 'An active pending invitation already exists for this email address.';
  }
  if (msg.includes('workspace_invitations_token_hash_uidx')) {
    return 'Could not generate a unique invitation link. Please try again.';
  }
  if (code === '23505') {
    return 'An active pending invitation or membership already exists for this email address.';
  }
  if (code === '42501') {
    return 'Only workspace admins can manage invitations.';
  }
  if (code === '23514') {
    return 'Invalid invitation details. Please check the email address and role.';
  }
  if (msg.includes('cannot be modified')) {
    return 'Only pending invitations can be revoked.';
  }

  return fallback;
}

function toSafeInvitationItem(row: {
  id: number;
  workspace_id: number;
  invited_email: string;
  role: string;
  status: string;
  invited_by: string | null;
  accepted_by: string | null;
  revoked_by: string | null;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
}): WorkspaceInvitationItem {
  const normalizedRole: WorkspaceRole = row.role === 'admin' ? 'admin' : 'member';
  const normalizedStatus: WorkspaceInvitationStatus =
    row.status === 'accepted' ||
    row.status === 'revoked' ||
    row.status === 'expired'
      ? row.status
      : 'pending';

  return {
    id: row.id,
    workspace_id: row.workspace_id,
    invited_email: row.invited_email,
    role: normalizedRole,
    status: normalizedStatus,
    invited_by: row.invited_by,
    accepted_by: row.accepted_by,
    revoked_by: row.revoked_by,
    expires_at: row.expires_at,
    accepted_at: row.accepted_at,
    revoked_at: row.revoked_at,
    created_at: row.created_at,
  };
}

/**
 * Creates a secure, single-recipient invitation link for a workspace.
 * Restricted strictly to verified workspace admins; stores only SHA-256(token)
 * via RLS-enforced Supabase client and returns the raw invitation URL once.
 */
export async function createWorkspaceInvitationAction(
  _prevState: InvitationActionState | undefined,
  formData: FormData
): Promise<InvitationActionState> {
  const user = await requireUser();

  const workspaceId = Number(formData.get('workspaceId'));
  if (!Number.isSafeInteger(workspaceId) || workspaceId <= 0) {
    return { error: 'Invalid workspace ID.' };
  }

  const emailResult = parseInvitationEmail(formData.get('email'));
  if ('error' in emailResult) {
    return { error: emailResult.error };
  }

  const role = parseInvitationRole(formData.get('role') ?? 'member');
  if (!role) {
    return { error: 'Role must be either admin or member.' };
  }

  if (user.email.trim().toLowerCase() === emailResult.email) {
    return { error: 'You are already a member of this workspace.' };
  }

  const supabase = await createClient();
  const authz = await verifyCallerIsWorkspaceAdmin(supabase, workspaceId, user.id);
  if (!authz.ownerId || !authz.isAdmin) {
    return { error: 'Only workspace admins can create invitations.' };
  }

  const originResult = await resolveValidatedAppOrigin();
  if ('error' in originResult) {
    return { error: originResult.error };
  }

  const { rawToken, tokenHash } = generateInvitationToken();

  // Insert only allowed columns; PostgreSQL trigger normalizes timestamps/status
  // and safely expires any stale pending invitation for the same workspace + email.
  const { data: inserted, error: insertError } = await supabase
    .from('workspace_invitations')
    .insert({
      workspace_id: workspaceId,
      invited_email: emailResult.email,
      role,
      token_hash: tokenHash,
      invited_by: user.id,
    })
    .select(INVITATION_SELECT_COLUMNS)
    .single();

  if (insertError || !inserted) {
    return {
      error: mapInvitationDbError(insertError, 'Could not create workspace invitation.'),
    };
  }

  const invitationUrl = buildInvitationUrl(originResult.origin, rawToken);
  const invitation = toSafeInvitationItem(inserted);

  revalidatePath('/dashboard');
  revalidatePath('/workspaces');
  revalidatePath(`/workspaces/${workspaceId}`);

  return {
    success: `Invitation created for ${invitation.invited_email} as ${invitation.role === 'admin' ? 'an admin' : 'a member'}.`,
    actionId: invitation.id,
    invitationUrl,
    invitation,
  };
}

/**
 * Revokes an existing pending workspace invitation.
 * Derives workspace ownership from PostgreSQL rather than client input and relies
 * on RLS + trigger protection so only status = 'revoked' is written directly.
 */
export async function revokeWorkspaceInvitationAction(
  _prevState: InvitationActionState | undefined,
  formData: FormData
): Promise<InvitationActionState> {
  const user = await requireUser();

  const invitationId = Number(formData.get('invitationId'));
  if (!Number.isSafeInteger(invitationId) || invitationId <= 0) {
    return { error: 'Invalid invitation ID.' };
  }

  const supabase = await createClient();

  const { data: existing, error: fetchError } = await supabase
    .from('workspace_invitations')
    .select('id, workspace_id, status')
    .eq('id', invitationId)
    .maybeSingle();

  if (fetchError) {
    return {
      error: mapInvitationDbError(fetchError, 'Could not load invitation details.'),
    };
  }

  if (!existing) {
    return { error: 'Invitation not found or you do not have permission to revoke it.' };
  }

  const authz = await verifyCallerIsWorkspaceAdmin(
    supabase,
    existing.workspace_id,
    user.id
  );
  if (!authz.ownerId || !authz.isAdmin) {
    return { error: 'Only workspace admins can revoke invitations.' };
  }

  if (existing.status === 'accepted') {
    return { error: 'This invitation has already been accepted and cannot be revoked.' };
  }
  if (existing.status === 'revoked') {
    return { error: 'This invitation has already been revoked.' };
  }
  if (existing.status === 'expired') {
    return { error: 'This invitation has expired and cannot be revoked.' };
  }
  if (existing.status !== 'pending') {
    return { error: 'Only pending invitations can be revoked.' };
  }

  const { data: updated, error: updateError } = await supabase
    .from('workspace_invitations')
    .update({ status: 'revoked' })
    .eq('id', existing.id)
    .eq('workspace_id', existing.workspace_id)
    .eq('status', 'pending')
    .select('id, workspace_id, status')
    .maybeSingle();

  if (updateError) {
    return {
      error: mapInvitationDbError(updateError, 'Could not revoke invitation.'),
    };
  }

  if (!updated) {
    return {
      error:
        'Could not revoke invitation. It may have already been accepted, revoked, or expired.',
    };
  }

  revalidatePath('/dashboard');
  revalidatePath('/workspaces');
  revalidatePath(`/workspaces/${updated.workspace_id}`);

  return {
    success: 'Invitation revoked successfully.',
    actionId: updated.id,
    revokedInvitationId: updated.id,
  };
}

function mapAcceptInvitationError(
  error: { code?: string; message?: string } | null
): string {
  const code = error?.code ?? '';
  const msg = error?.message ?? '';

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    msg.includes('accept_workspace_invitation')
  ) {
    return 'Workspace invitations are unavailable until database migration 20261130000001_workspace_invitations.sql is applied.';
  }
  if (msg.includes('verify your email address')) {
    return 'Please verify your email address before accepting an invitation.';
  }
  if (msg.includes('restricted to the invited email address')) {
    return 'This invitation is restricted to a different email address. Sign in with the invited email address to accept it.';
  }
  if (msg.includes('already been accepted')) {
    return 'This invitation has already been accepted.';
  }
  if (msg.includes('has been revoked')) {
    return 'This invitation has been revoked by a workspace admin.';
  }
  if (msg.includes('has expired')) {
    return 'This invitation has expired. Please ask a workspace admin for a new invitation link.';
  }
  if (msg.includes('no longer exists')) {
    return 'The workspace for this invitation no longer exists.';
  }
  if (
    code === 'P0002' ||
    code === '22023' ||
    msg.includes('invalid or unavailable') ||
    msg.includes('Invalid invitation link')
  ) {
    return 'This invitation link is invalid or unavailable.';
  }
  if (code === '42501') {
    return 'You are not authorized to accept this invitation with the current account.';
  }

  return 'Could not accept this invitation right now. Please try again.';
}

/**
 * Accepts a pending workspace invitation atomically via the authenticated
 * accept_workspace_invitation(p_token_hash) RPC. Preserves existing member roles
 * and redirects to the workspace on success.
 */
export async function acceptWorkspaceInvitationAction(
  _prevState: AcceptInvitationActionState | undefined,
  formData: FormData
): Promise<AcceptInvitationActionState> {
  const validToken = parseRawInvitationToken(formData.get('token'));
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    const safeReturnPath = buildSafeInvitationReturnPath(validToken);
    redirect(`/login?next=${encodeURIComponent(safeReturnPath)}`);
  }

  if (!user.email || !user.email_confirmed_at) {
    return {
      error: 'Please verify your email address before accepting an invitation.',
    };
  }

  if (!validToken) {
    return { error: 'This invitation link is invalid or unavailable.' };
  }

  const tokenHash = hashInvitationToken(validToken);

  const { data, error } = await supabase.rpc('accept_workspace_invitation', {
    p_token_hash: tokenHash,
  });

  if (error) {
    return { error: mapAcceptInvitationError(error) };
  }

  const accepted = Array.isArray(data) ? data[0] : data;
  if (
    !accepted ||
    !Number.isSafeInteger(accepted.workspace_id) ||
    accepted.workspace_id <= 0
  ) {
    return { error: 'Could not accept this invitation. Please try again.' };
  }

  revalidatePath('/', 'layout');
  revalidatePath('/dashboard');
  revalidatePath('/workspaces');
  revalidatePath(`/workspaces/${accepted.workspace_id}`);
  revalidatePath('/decisions', 'layout');
  revalidatePath('/notifications');

  redirect(`/workspaces/${accepted.workspace_id}`);
}
