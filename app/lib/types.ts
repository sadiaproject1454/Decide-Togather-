export type DecisionStatus = 'open' | 'voting' | 'closed';
export type WorkspaceRole = 'admin' | 'member';
export type WorkspaceInvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired';
export type InvitationPreviewState =
  | 'pending'
  | 'accepted'
  | 'revoked'
  | 'expired'
  | 'unavailable'
  | 'unverified_email';

export interface WorkspaceInvitationPreview {
  state: InvitationPreviewState;
  workspaceName: string | null;
  role: WorkspaceRole | null;
  expiresAt: string | null;
  alreadyMember: boolean;
  error: string | null;
}

export interface WorkspaceInvitationItem {
  id: number;
  workspace_id: number;
  invited_email: string;
  role: WorkspaceRole;
  status: WorkspaceInvitationStatus;
  invited_by: string | null;
  accepted_by: string | null;
  revoked_by: string | null;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  bio: string;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceSummary {
  id: number;
  name: string;
  description: string;
  owner_id: string;
  created_at: string;
  memberCount: number;
  decisionCount: number;
  currentUserRole?: WorkspaceRole;
  isOwner?: boolean;
}

export interface WorkspaceMemberItem {
  id: number;
  workspace_id: number;
  user_id: string;
  role: WorkspaceRole;
  joined_at: string;
  isOwner?: boolean;
  user: {
    id: string;
    email: string;
    full_name: string;
    avatar_url: string | null;
  };
}

export interface DecisionOptionItem {
  id: number;
  decision_id: number;
  label: string;
  votes: number;
  legacy_votes?: number;
  created_at: string;
}

export interface DecisionFinalizationItem {
  id: number;
  workspace_id: number;
  decision_id: number;
  selected_option_id: number | null;
  selected_option_label: string;
  explanation: string;
  finalized_by: string | null;
  finalizedByName: string;
  finalized_at: string;
  is_active: boolean;
  reopened_at: string | null;
  reopened_by: string | null;
  reopenedByName: string | null;
  reopen_reason: string | null;
}

export interface DecisionItem {
  id: number;
  workspace_id: number;
  created_by: string;
  title: string;
  description: string;
  status: DecisionStatus;
  deadline: string | null;
  created_at: string;
  options: DecisionOptionItem[];
  activeFinalization?: DecisionFinalizationItem | null;
}

export interface EvidenceItem {
  id: number;
  decision_id: number;
  workspace_id: number;
  title: string;
  description: string | null;
  source_urls: string[];
  created_by: string;
  created_at: string;
  updated_at: string;
  creatorName: string;
  canManage: boolean;
}

export type OptionPointType = 'pro' | 'con';

export type ActionItemPriority = 'low' | 'medium' | 'high';
export type ActionItemStatus = 'todo' | 'in_progress' | 'completed';
export type ActionItemDeadlineState =
  | 'completed'
  | 'overdue'
  | 'due_today'
  | 'upcoming'
  | 'no_deadline';
export type ActionItemDeadlineFilter =
  | 'all'
  | 'overdue'
  | 'due_today'
  | 'upcoming'
  | 'no_deadline';

export interface ActionItemsProgressSummary {
  total: number;
  completed: number;
  inProgress: number;
  todo: number;
  remaining: number;
  overdue: number;
  dueToday: number;
  upcoming: number;
  noDeadline: number;
  completionPercentage: number;
}

export interface WorkspaceActionItemsProgress {
  workspaceId: number;
  workspaceName: string;
  isAdmin: boolean;
  progress: ActionItemsProgressSummary;
}

export type DecisionActivityType =
  | 'decision_created'
  | 'decision_updated'
  | 'status_changed'
  | 'option_added'
  | 'option_updated'
  | 'option_removed'
  | 'evidence_added'
  | 'evidence_updated'
  | 'evidence_removed'
  | 'option_point_added'
  | 'option_point_updated'
  | 'option_point_removed'
  | 'decision_finalized'
  | 'decision_reopened'
  | 'action_item_created'
  | 'action_item_updated'
  | 'action_item_completed'
  | 'action_item_removed';

export type DecisionActivityCategory =
  | 'decision'
  | 'options'
  | 'evidence'
  | 'points'
  | 'finalization'
  | 'tasks';

export interface DecisionActivityItem {
  id: number;
  workspace_id: number;
  decision_id: number;
  decisionTitle?: string;
  actor_id: string | null;
  actorName: string;
  activity_type: DecisionActivityType;
  category: DecisionActivityCategory;
  summary: string;
  metadata: Record<string, unknown>;
  assignedMemberName?: string | null;
  created_at: string;
}

export interface DecisionActivityMemberSummary {
  actorKey: string;
  actorId: string | null;
  actorName: string;
  eventCount: number;
  latestAt: string;
}

export interface ActionItemAssigneeOption {
  user_id: string;
  workspace_id: number;
  full_name: string;
  email: string;
  role: WorkspaceRole;
  isOwner: boolean;
}

export interface ActionItem {
  id: number;
  workspace_id: number;
  workspaceName: string;
  decision_id: number;
  decisionTitle: string;
  decisionStatus: DecisionStatus;
  title: string;
  description: string;
  assigned_to: string | null;
  assigneeName: string | null;
  priority: ActionItemPriority;
  status: ActionItemStatus;
  due_date: string | null;
  created_by: string | null;
  creatorName: string;
  created_at: string;
  updated_at: string;
  canEditDetails: boolean;
  canUpdateStatus: boolean;
  canDelete: boolean;
}

export interface DecisionOptionPointItem {
  id: number;
  decision_id: number;
  decision_option_id: number;
  workspace_id: number;
  type: OptionPointType;
  content: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  creatorName: string;
  canManage: boolean;
}

export function getInitials(nameOrEmail: string): string {
  const cleaned = nameOrEmail.trim();
  if (!cleaned) return 'U';
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export type NotificationType =
  | 'workspace_invitation'
  | 'decision_created'
  | 'voting_deadline_reminder'
  | 'action_item_assigned'
  | 'task_due_reminder'
  | 'task_overdue'
  | 'decision_finalized';

export type NotificationFilter =
  | 'all'
  | 'unread'
  | 'read'
  | 'invitations'
  | 'decisions'
  | 'tasks';

export type ReminderLeadHours = 12 | 24 | 48;

export interface NotificationItem {
  id: number;
  recipient_id: string;
  workspace_id: number | null;
  decision_id: number | null;
  action_item_id: number | null;
  invitation_id: number | null;
  actor_id: string | null;
  notification_type: NotificationType;
  title: string;
  body: string;
  target_path: string;
  metadata: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}

export interface NotificationPreferences {
  user_id: string;
  in_app_invitations: boolean;
  in_app_new_decisions: boolean;
  in_app_voting_reminders: boolean;
  in_app_task_assignments: boolean;
  in_app_task_reminders: boolean;
  in_app_decision_finalizations: boolean;
  reminder_lead_hours: ReminderLeadHours;
  created_at: string;
  updated_at: string;
}
