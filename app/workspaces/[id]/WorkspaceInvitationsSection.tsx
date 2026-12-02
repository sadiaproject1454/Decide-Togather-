import { connection } from 'next/server';
import { getWorkspaceInvitations } from '@/app/lib/db';
import WorkspaceInvitationsPanel from './WorkspaceInvitationsPanel';

interface WorkspaceInvitationsSectionProps {
  workspaceId: number;
  workspaceName: string;
}

/**
 * Server Component loader for workspace invitations.
 * Relies on PostgreSQL RLS policies via the authenticated server client
 * and never selects token_hash.
 */
export default async function WorkspaceInvitationsSection({
  workspaceId,
  workspaceName,
}: WorkspaceInvitationsSectionProps) {
  await connection();
  const { invitations, error } = await getWorkspaceInvitations(workspaceId);

  return (
    <WorkspaceInvitationsPanel
      workspaceId={workspaceId}
      workspaceName={workspaceName}
      invitations={invitations}
      loadError={error}
    />
  );
}
