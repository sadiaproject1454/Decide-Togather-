import { createClient } from '@/app/lib/supabase/server';
import { hashInvitationToken, parseRawInvitationToken } from '@/app/lib/invitations';
import { computeActionItemsProgress } from '@/app/lib/action-items';
import {
  ACTIVITY_TYPE_META,
  normalizeDecisionActivityType,
} from '@/app/lib/decision-history';
import {
  computeWorkspaceAnalytics,
  type WorkspaceAnalyticsSummary,
} from '@/app/lib/workspace-analytics';
import {
  buildDefaultNotificationPreferences,
  normalizeNotificationType,
  normalizeReminderLeadHours,
  sanitizeNotificationTargetPath,
} from '@/app/lib/notifications';
import type {
  ActionItem,
  ActionItemAssigneeOption,
  ActionItemPriority,
  ActionItemStatus,
  ActionItemsProgressSummary,
  DecisionActivityItem,
  DecisionFinalizationItem,
  DecisionItem,
  DecisionOptionPointItem,
  DecisionStatus,
  EvidenceItem,
  InvitationPreviewState,
  NotificationItem,
  NotificationPreferences,
  OptionPointType,
  WorkspaceInvitationItem,
  WorkspaceInvitationPreview,
  WorkspaceInvitationStatus,
  WorkspaceMemberItem,
  WorkspaceRole,
  WorkspaceSummary,
} from '@/app/lib/types';

function normalizeDecisionOptions(
  rawOptions:
    | {
        id: number;
        decision_id: number;
        label: string;
        votes: number;
        created_at: string;
        legacy_votes?: number;
      }[]
    | null
    | undefined
) {
  return (rawOptions ?? [])
    .map((opt) => ({
      ...opt,
      legacy_votes:
        typeof opt.legacy_votes === 'number' ? opt.legacy_votes : 0,
    }))
    .sort((a, b) => a.id - b.id);
}

function isMissingRelationError(
  error: { code?: string | null; message?: string | null } | null | undefined,
  tableName: string
): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  const msg = error.message ?? '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes(`relation "public.${tableName}" does not exist`) ||
    msg.includes(`Could not find the table 'public.${tableName}'`)
  );
}

async function fetchDecisionFinalizationsMap(
  supabase: Awaited<ReturnType<typeof createClient>>,
  decisionIds: number[],
  {
    activeOnly,
    canSeeEmailsByWorkspace,
  }: {
    activeOnly: boolean;
    canSeeEmailsByWorkspace?: Map<number, boolean>;
  }
): Promise<{
  byDecisionId: Map<number, DecisionFinalizationItem[]>;
  error: string | null;
}> {
  const byDecisionId = new Map<number, DecisionFinalizationItem[]>();
  if (decisionIds.length === 0) {
    return { byDecisionId, error: null };
  }

  let query = supabase
    .from('decision_finalizations')
    .select('*')
    .in('decision_id', decisionIds)
    .order('finalized_at', { ascending: false });

  if (activeOnly) {
    query = query.eq('is_active', true);
  }

  const { data: rows, error } = await query;

  if (error) {
    if (isMissingRelationError(error, 'decision_finalizations')) {
      return { byDecisionId, error: null };
    }
    return {
      byDecisionId,
      error: 'Unable to verify finalization details right now.',
    };
  }

  const finRows = rows ?? [];
  if (finRows.length === 0) {
    return { byDecisionId, error: null };
  }

  const userIds = Array.from(
    new Set(
      finRows
        .flatMap((row) => [row.finalized_by, row.reopened_by])
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    )
  );

  const usersById = new Map<string, { full_name: string; email: string }>();
  if (userIds.length > 0) {
    const { data: userRows } = await supabase
      .from('users')
      .select('id, full_name, email')
      .in('id', userIds);

    for (const u of userRows ?? []) {
      usersById.set(u.id, { full_name: u.full_name, email: u.email });
    }
  }

  const formatActorName = (userId: string | null, workspaceId: number): string => {
    if (!userId) return 'Former Admin';
    const profile = usersById.get(userId);
    const fullName = profile?.full_name?.trim();
    if (fullName) return fullName;
    if (canSeeEmailsByWorkspace?.get(workspaceId) && profile?.email) {
      return profile.email;
    }
    return 'Workspace Admin';
  };

  for (const row of finRows) {
    const item: DecisionFinalizationItem = {
      id: row.id,
      workspace_id: row.workspace_id,
      decision_id: row.decision_id,
      selected_option_id: row.selected_option_id,
      selected_option_label: row.selected_option_label,
      explanation: row.explanation,
      finalized_by: row.finalized_by,
      finalizedByName: formatActorName(row.finalized_by, row.workspace_id),
      finalized_at: row.finalized_at,
      is_active: row.is_active,
      reopened_at: row.reopened_at,
      reopened_by: row.reopened_by,
      reopenedByName: row.reopened_by
        ? formatActorName(row.reopened_by, row.workspace_id)
        : null,
      reopen_reason: row.reopen_reason,
    };

    const existing = byDecisionId.get(row.decision_id);
    if (existing) {
      existing.push(item);
    } else {
      byDecisionId.set(row.decision_id, [item]);
    }
  }

  return { byDecisionId, error: null };
}

interface RawDecisionActivityRow {
  id: number;
  workspace_id: number;
  decision_id: number;
  actor_id: string | null;
  activity_type: string;
  summary: string;
  metadata: unknown;
  created_at: string;
}

async function mapDecisionActivityRows({
  supabase,
  rawActivities,
  knownMembers,
  canSeeEmails,
  decisionTitleById,
}: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  rawActivities: RawDecisionActivityRow[];
  knownMembers: { user_id: string; full_name: string }[];
  canSeeEmails: boolean;
  decisionTitleById?: Map<number, string>;
}): Promise<DecisionActivityItem[]> {
  if (rawActivities.length === 0) return [];

  const memberNameMap = new Map(
    knownMembers.map((m) => [m.user_id, m.full_name])
  );
  const extraUserIds = Array.from(
    new Set(
      rawActivities
        .flatMap((row) => {
          const meta =
            row.metadata &&
            typeof row.metadata === 'object' &&
            !Array.isArray(row.metadata)
              ? (row.metadata as Record<string, unknown>)
              : {};
          const assignedTo =
            typeof meta.assigned_to === 'string' ? meta.assigned_to : null;
          return [row.actor_id, assignedTo];
        })
        .filter(
          (id): id is string =>
            typeof id === 'string' &&
            id.length > 0 &&
            !memberNameMap.has(id)
        )
    )
  );

  const extraUsers = new Map<string, { full_name: string; email: string }>();
  if (extraUserIds.length > 0) {
    const { data: extraRows } = await supabase
      .from('users')
      .select('id, full_name, email')
      .in('id', extraUserIds);
    for (const u of extraRows ?? []) {
      extraUsers.set(u.id, { full_name: u.full_name, email: u.email });
    }
  }

  const resolveUserName = (userId: string | null, fallback: string): string => {
    if (!userId) return fallback;
    const memberName = memberNameMap.get(userId);
    if (memberName) return memberName;
    const extra = extraUsers.get(userId);
    const trimmed = extra?.full_name?.trim();
    if (trimmed) return trimmed;
    if (canSeeEmails && extra?.email) return extra.email;
    return fallback;
  };

  return rawActivities.map((row) => {
    const activityType = normalizeDecisionActivityType(row.activity_type);
    const meta =
      row.metadata &&
      typeof row.metadata === 'object' &&
      !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {};
    const assignedTo =
      typeof meta.assigned_to === 'string' ? meta.assigned_to : null;

    return {
      id: row.id,
      workspace_id: row.workspace_id,
      decision_id: row.decision_id,
      decisionTitle: decisionTitleById?.get(row.decision_id),
      actor_id: row.actor_id,
      actorName: resolveUserName(row.actor_id, 'Former Member'),
      activity_type: activityType,
      category: ACTIVITY_TYPE_META[activityType].category,
      summary: row.summary,
      metadata: meta,
      assignedMemberName: assignedTo
        ? resolveUserName(assignedTo, 'Former Member')
        : null,
      created_at: row.created_at,
    };
  });
}

export async function getUserWorkspaces(currentUserId?: string): Promise<WorkspaceSummary[]> {
  const supabase = await createClient();

  const { data: workspaces, error } = await supabase
    .from('workspaces')
    .select('*')
    .order('created_at', { ascending: true });

  if (error || !workspaces) return [];

  const workspaceIds = workspaces.map((w) => w.id);
  if (workspaceIds.length === 0) return [];

  const [{ data: members }, { data: decisions }] = await Promise.all([
    supabase
      .from('workspace_members')
      .select('workspace_id, user_id, role')
      .in('workspace_id', workspaceIds),
    supabase
      .from('decisions')
      .select('workspace_id')
      .in('workspace_id', workspaceIds),
  ]);

  return workspaces.map((w) => {
    const wsMembers = members?.filter((m) => m.workspace_id === w.id) ?? [];
    const isOwner = currentUserId ? w.owner_id === currentUserId : false;
    const myMembership = currentUserId
      ? wsMembers.find((m) => m.user_id === currentUserId)
      : undefined;
    const currentUserRole: WorkspaceRole | undefined = currentUserId
      ? isOwner || myMembership?.role === 'admin'
        ? 'admin'
        : 'member'
      : undefined;

    return {
      ...w,
      memberCount: wsMembers.length || 1,
      decisionCount: decisions?.filter((d) => d.workspace_id === w.id).length ?? 0,
      isOwner,
      currentUserRole,
    };
  });
}

export async function getWorkspaceDetails(
  workspaceId: number,
  currentUserId?: string
): Promise<{
  workspace: WorkspaceSummary;
  decisions: DecisionItem[];
  members: WorkspaceMemberItem[];
  actionItemsProgress: ActionItemsProgressSummary;
  actionItemsLoadError: string | null;
  analytics: WorkspaceAnalyticsSummary;
} | null> {
  const supabase = await createClient();

  const { data: ws, error } = await supabase
    .from('workspaces')
    .select('*')
    .eq('id', workspaceId)
    .maybeSingle();

  if (error || !ws) return null;

  const [decisionsRes, membersRes, actionItemsRes, activitiesRes] =
    await Promise.all([
      supabase
        .from('decisions')
        .select('*, decision_options(*)')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: false }),
      supabase
        .from('workspace_members')
        .select(
          'id, workspace_id, user_id, role, joined_at, users(id, email, full_name, avatar_url)'
        )
        .eq('workspace_id', workspaceId)
        .order('joined_at', { ascending: true }),
      supabase
        .from('action_items')
        .select('status, due_date')
        .eq('workspace_id', workspaceId),
      supabase
        .from('decision_activities')
        .select('*')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(12),
    ]);

  const decisionsLoadError = decisionsRes.error
    ? 'Unable to load workspace decisions right now.'
    : null;
  const membersLoadError = membersRes.error
    ? 'Unable to load workspace member roster right now.'
    : null;
  const decisionsData = decisionsRes.data ?? [];
  const membersData = membersRes.data ?? [];

  let actionItemsLoadError: string | null = null;
  let normalizedWorkspaceTaskRows: { status: ActionItemStatus; due_date: string | null }[] = [];

  if (actionItemsRes.error) {
    if (!isMissingRelationError(actionItemsRes.error, 'action_items')) {
      actionItemsLoadError = 'Unable to load workspace action item progress right now.';
    }
  } else {
    normalizedWorkspaceTaskRows = (actionItemsRes.data ?? []).map((row) => ({
      status: (row.status === 'in_progress' || row.status === 'completed'
        ? row.status
        : 'todo') as ActionItemStatus,
      due_date: row.due_date,
    }));
  }

  const actionItemsProgress = computeActionItemsProgress(normalizedWorkspaceTaskRows);

  const isCurrentOwner = currentUserId ? ws.owner_id === currentUserId : false;
  const canViewMemberEmails =
    isCurrentOwner ||
    Boolean(
      currentUserId &&
        membersData.some(
          (row) => row.user_id === currentUserId && row.role === 'admin'
        )
    );

  const decisionIds = decisionsData.map((d) => d.id);
  const { byDecisionId: activeFinalizationsByDecision, error: finalizationsLoadError } =
    await fetchDecisionFinalizationsMap(supabase, decisionIds, {
      activeOnly: true,
      canSeeEmailsByWorkspace: new Map([[workspaceId, canViewMemberEmails]]),
    });

  const decisions: DecisionItem[] = decisionsData.map((d) => ({
    id: d.id,
    workspace_id: d.workspace_id,
    created_by: d.created_by,
    title: d.title,
    description: d.description,
    status: d.status as DecisionStatus,
    deadline: d.deadline,
    created_at: d.created_at,
    options: normalizeDecisionOptions(d.decision_options),
    activeFinalization: activeFinalizationsByDecision.get(d.id)?.[0] ?? null,
  }));

  const members: WorkspaceMemberItem[] = membersData
    .map((m) => {
      const joinedUser = Array.isArray(m.users) ? m.users[0] : m.users;
      const isMemberOwner = m.user_id === ws.owner_id;
      const normalizedRole: WorkspaceRole =
        isMemberOwner || m.role === 'admin' ? 'admin' : 'member';
      const canSeeEmail = Boolean(
        currentUserId && (canViewMemberEmails || m.user_id === currentUserId)
      );

      return {
        id: m.id,
        workspace_id: m.workspace_id,
        user_id: m.user_id,
        role: normalizedRole,
        joined_at: m.joined_at,
        isOwner: isMemberOwner,
        user: joinedUser
          ? {
              ...joinedUser,
              email: canSeeEmail ? joinedUser.email : '',
            }
          : {
              id: m.user_id,
              email: '',
              full_name: 'Member',
              avatar_url: null,
            },
      };
    })
    .sort((a, b) => {
      if (a.isOwner !== b.isOwner) return a.isOwner ? -1 : 1;
      if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
      return a.joined_at.localeCompare(b.joined_at);
    });

  let activitiesLoadError: string | null = null;
  let recentActivities: DecisionActivityItem[] = [];

  if (activitiesRes.error) {
    activitiesLoadError = isMissingRelationError(
      activitiesRes.error,
      'decision_activities'
    )
      ? 'Workspace activity timeline requires migration 20261219000003_decision_activities.sql to be applied in Supabase.'
      : 'Unable to load recent workspace activity right now.';
  } else {
    const decisionTitleById = new Map(decisions.map((d) => [d.id, d.title]));
    const knownMemberNames = members.map((m) => ({
      user_id: m.user_id,
      full_name: m.user.full_name?.trim() || (canViewMemberEmails ? m.user.email : '') || 'Member',
    }));
    recentActivities = await mapDecisionActivityRows({
      supabase,
      rawActivities: activitiesRes.data ?? [],
      knownMembers: knownMemberNames,
      canSeeEmails: canViewMemberEmails,
      decisionTitleById,
    });
  }

  const eligibleMemberCount = membersRes.error ? null : members.length;
  const analytics = computeWorkspaceAnalytics({
    decisions,
    eligibleMemberCount,
    actionItemsProgress,
    recentActivities,
    dataStatus: {
      decisionsLoadError,
      membersLoadError,
      actionItemsLoadError,
      finalizationsLoadError,
      activitiesLoadError,
    },
  });

  const currentMembership = currentUserId
    ? members.find((m) => m.user_id === currentUserId)
    : undefined;
  const currentUserRole: WorkspaceRole | undefined = currentUserId
    ? isCurrentOwner || currentMembership?.role === 'admin'
      ? 'admin'
      : 'member'
    : undefined;

  return {
    workspace: {
      ...ws,
      memberCount: members.length || 1,
      decisionCount: decisions.length,
      isOwner: isCurrentOwner,
      currentUserRole,
    },
    decisions,
    members,
    actionItemsProgress,
    actionItemsLoadError,
    analytics,
  };
}

export async function getAllUserDecisions(): Promise<DecisionItem[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('decisions')
    .select('*, decision_options(*)')
    .order('created_at', { ascending: false });

  if (error || !data) return [];

  const decisionIds = data.map((d) => d.id);
  const { byDecisionId: activeFinalizationsByDecision } =
    await fetchDecisionFinalizationsMap(supabase, decisionIds, {
      activeOnly: true,
    });

  return data.map((d) => ({
    id: d.id,
    workspace_id: d.workspace_id,
    created_by: d.created_by,
    title: d.title,
    description: d.description,
    status: d.status as DecisionStatus,
    deadline: d.deadline,
    created_at: d.created_at,
    options: normalizeDecisionOptions(d.decision_options),
    activeFinalization: activeFinalizationsByDecision.get(d.id)?.[0] ?? null,
  }));
}

export async function getDecisionDetails(
  decisionId: number,
  currentUserId?: string,
  options: { activityLimit?: number | null } = { activityLimit: 6 }
): Promise<{
  decision: DecisionItem;
  workspaceName: string;
  creatorName: string;
  canManage: boolean;
  isWorkspaceAdmin: boolean;
  userVotedOptionId: number | null;
  userVoteLoadError: string | null;
  activeFinalization: DecisionFinalizationItem | null;
  finalizationHistory: DecisionFinalizationItem[];
  finalizationLoadError: string | null;
  evidence: EvidenceItem[];
  optionPoints: DecisionOptionPointItem[];
  actionItems: ActionItem[];
  actionItemsLoadError: string | null;
  workspaceAssignees: ActionItemAssigneeOption[];
  eligibleMemberCount: number | null;
  activities: DecisionActivityItem[];
  activitiesLoadError: string | null;
} | null> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('decisions')
    .select(
      '*, decision_options(*), workspaces(name, owner_id), users!decisions_created_by_fkey(full_name, email)'
    )
    .eq('id', decisionId)
    .maybeSingle();

  if (error || !data) return null;

  const wsObj = Array.isArray(data.workspaces) ? data.workspaces[0] : data.workspaces;
  const creatorObj = Array.isArray(data.users) ? data.users[0] : data.users;

  let isWorkspaceAdmin = false;
  let canManage = false;
  if (currentUserId) {
    if (wsObj?.owner_id === currentUserId) {
      isWorkspaceAdmin = true;
      canManage = true;
    } else {
      const { data: membership } = await supabase
        .from('workspace_members')
        .select('role')
        .eq('workspace_id', data.workspace_id)
        .eq('user_id', currentUserId)
        .maybeSingle();
      isWorkspaceAdmin = membership?.role === 'admin';
      canManage = data.created_by === currentUserId || isWorkspaceAdmin;
    }
  }

  const formatScopedCreatorName = (
    userId: string | null | undefined,
    profile: { full_name?: string | null; email?: string | null } | null | undefined
  ): string => {
    const trimmed = profile?.full_name?.trim();
    if (trimmed) return trimmed;
    const canSeeEmail = Boolean(
      currentUserId && (isWorkspaceAdmin || (userId && userId === currentUserId))
    );
    if (canSeeEmail && profile?.email) {
      return profile.email;
    }
    return 'Team Member';
  };

  const creatorName = formatScopedCreatorName(data.created_by, creatorObj);

  const activityLimit =
    options.activityLimit === null
      ? 500
      : typeof options.activityLimit === 'number' && options.activityLimit > 0
        ? options.activityLimit
        : 6;

  const [
    { data: evidenceRows },
    { data: pointRows },
    userVoteRes,
    finalizationsRes,
    actionItemsRes,
    workspaceMembersRes,
    activitiesRes,
  ] = await Promise.all([
    supabase
      .from('evidence')
      .select('*, users!evidence_created_by_fkey(full_name, email)')
      .eq('decision_id', decisionId)
      .eq('workspace_id', data.workspace_id)
      .order('created_at', { ascending: false }),
    supabase
      .from('decision_option_points')
      .select('*, users!decision_option_points_created_by_fkey(full_name, email)')
      .eq('decision_id', decisionId)
      .eq('workspace_id', data.workspace_id)
      .order('created_at', { ascending: true }),
    currentUserId
      ? supabase
          .from('decision_votes')
          .select('option_id')
          .eq('decision_id', decisionId)
          .eq('user_id', currentUserId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    fetchDecisionFinalizationsMap(supabase, [decisionId], {
      activeOnly: false,
      canSeeEmailsByWorkspace: new Map([[data.workspace_id, isWorkspaceAdmin]]),
    }),
    supabase
      .from('action_items')
      .select('*')
      .eq('decision_id', decisionId)
      .eq('workspace_id', data.workspace_id)
      .order('created_at', { ascending: false }),
    supabase
      .from('workspace_members')
      .select('user_id, role, users(id, full_name, email)')
      .eq('workspace_id', data.workspace_id)
      .order('joined_at', { ascending: true }),
    supabase
      .from('decision_activities')
      .select('*')
      .eq('decision_id', decisionId)
      .eq('workspace_id', data.workspace_id)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(activityLimit),
  ]);

  let userVotedOptionId: number | null = null;
  let userVoteLoadError: string | null = null;

  if (userVoteRes.error) {
    if (!isMissingRelationError(userVoteRes.error, 'decision_votes')) {
      userVoteLoadError =
        'Unable to verify your existing ballot right now. Aggregate results are shown below.';
    }
  } else if (typeof userVoteRes.data?.option_id === 'number') {
    userVotedOptionId = userVoteRes.data.option_id;
  }

  const finalizationHistory = finalizationsRes.byDecisionId.get(decisionId) ?? [];
  const activeFinalization =
    finalizationHistory.find((item) => item.is_active) ?? null;

  const evidence: EvidenceItem[] = (evidenceRows ?? []).map((row) => {
    const evCreator = Array.isArray(row.users) ? row.users[0] : row.users;
    const evCreatorName = formatScopedCreatorName(row.created_by, evCreator);
    const rowWithUrls = row as typeof row & {
      source_urls?: string[] | null;
      source_url?: string | null;
    };
    const sourceUrls = Array.isArray(rowWithUrls.source_urls)
      ? rowWithUrls.source_urls
      : rowWithUrls.source_url
        ? [rowWithUrls.source_url]
        : [];
    return {
      id: row.id,
      decision_id: row.decision_id,
      workspace_id: row.workspace_id,
      title: row.title,
      description: row.description,
      source_urls: sourceUrls,
      created_by: row.created_by,
      created_at: row.created_at,
      updated_at: row.updated_at,
      creatorName: evCreatorName,
      canManage: Boolean(
        currentUserId && (row.created_by === currentUserId || isWorkspaceAdmin)
      ),
    };
  });

  const optionPoints: DecisionOptionPointItem[] = (pointRows ?? []).map((row) => {
    const ptCreator = Array.isArray(row.users) ? row.users[0] : row.users;
    const ptCreatorName = formatScopedCreatorName(row.created_by, ptCreator);
    return {
      id: row.id,
      decision_id: row.decision_id,
      decision_option_id: row.decision_option_id,
      workspace_id: row.workspace_id,
      type: (row.type === 'con' ? 'con' : 'pro') as OptionPointType,
      content: row.content,
      created_by: row.created_by,
      created_at: row.created_at,
      updated_at: row.updated_at,
      creatorName: ptCreatorName,
      canManage: Boolean(
        currentUserId && (row.created_by === currentUserId || isWorkspaceAdmin)
      ),
    };
  });

  const workspaceAssignees: ActionItemAssigneeOption[] = (workspaceMembersRes.data ?? [])
    .map((m) => {
      const joinedUser = Array.isArray(m.users) ? m.users[0] : m.users;
      const isMemberOwner = wsObj?.owner_id === m.user_id;
      const role: WorkspaceRole =
        isMemberOwner || m.role === 'admin' ? 'admin' : 'member';
      const canSeeEmail = Boolean(
        currentUserId && (isWorkspaceAdmin || m.user_id === currentUserId)
      );
      const rawName = joinedUser?.full_name?.trim() || '';
      const displayName =
        rawName || (canSeeEmail ? joinedUser?.email || 'Team Member' : 'Team Member');

      return {
        user_id: m.user_id,
        workspace_id: data.workspace_id,
        full_name: displayName,
        email: canSeeEmail ? joinedUser?.email ?? '' : '',
        role,
        isOwner: isMemberOwner,
      };
    })
    .sort((a, b) => {
      if (a.isOwner !== b.isOwner) return a.isOwner ? -1 : 1;
      if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
      return a.full_name.localeCompare(b.full_name);
    });

  const eligibleMemberCount = workspaceMembersRes.error
    ? null
    : workspaceAssignees.length;

  let actionItemsLoadError: string | null = null;
  let actionItems: ActionItem[] = [];

  if (actionItemsRes.error) {
    actionItemsLoadError = isMissingRelationError(actionItemsRes.error, 'action_items')
      ? 'Action items require migration 20261219000002_action_items.sql to be applied in Supabase.'
      : 'Unable to load action items right now.';
  } else {
    const rawItems = actionItemsRes.data ?? [];
    const extraUserIds = Array.from(
      new Set(
        rawItems
          .flatMap((item) => [item.assigned_to, item.created_by])
          .filter(
            (id): id is string =>
              typeof id === 'string' &&
              id.length > 0 &&
              !workspaceAssignees.some((member) => member.user_id === id)
          )
      )
    );

    const extraUsersById = new Map<string, { full_name: string; email: string }>();
    if (extraUserIds.length > 0) {
      const { data: extraUsers } = await supabase
        .from('users')
        .select('id, full_name, email')
        .in('id', extraUserIds);
      for (const u of extraUsers ?? []) {
        extraUsersById.set(u.id, { full_name: u.full_name, email: u.email });
      }
    }

    const memberMap = new Map(workspaceAssignees.map((m) => [m.user_id, m]));
    const resolveMemberName = (userId: string | null, fallback: string): string => {
      if (!userId) return fallback;
      const member = memberMap.get(userId);
      if (member) return member.full_name;
      const extra = extraUsersById.get(userId);
      const trimmed = extra?.full_name?.trim();
      if (trimmed) return trimmed;
      if (isWorkspaceAdmin && extra?.email) return extra.email;
      return fallback;
    };

    actionItems = rawItems.map((row) => {
      const priority: ActionItemPriority =
        row.priority === 'low' || row.priority === 'high' ? row.priority : 'medium';
      const status: ActionItemStatus =
        row.status === 'in_progress' || row.status === 'completed'
          ? row.status
          : 'todo';
      const isAssignee = Boolean(currentUserId && row.assigned_to === currentUserId);

      return {
        id: row.id,
        workspace_id: row.workspace_id,
        workspaceName: wsObj?.name ?? 'Workspace',
        decision_id: row.decision_id,
        decisionTitle: data.title,
        decisionStatus: data.status as DecisionStatus,
        title: row.title,
        description: row.description,
        assigned_to: row.assigned_to,
        assigneeName: row.assigned_to
          ? resolveMemberName(row.assigned_to, 'Former Member')
          : null,
        priority,
        status,
        due_date: row.due_date,
        created_by: row.created_by,
        creatorName: resolveMemberName(row.created_by, 'Former Member'),
        created_at: row.created_at,
        updated_at: row.updated_at,
        canEditDetails: isWorkspaceAdmin,
        canUpdateStatus: isWorkspaceAdmin || isAssignee,
        canDelete: isWorkspaceAdmin,
      };
    });
  }

  let activitiesLoadError: string | null = null;
  let activities: DecisionActivityItem[] = [];

  if (activitiesRes.error) {
    activitiesLoadError = isMissingRelationError(
      activitiesRes.error,
      'decision_activities'
    )
      ? 'Activity timeline requires migration 20261219000003_decision_activities.sql to be applied in Supabase.'
      : 'Unable to load decision activity history right now.';
  } else {
    activities = await mapDecisionActivityRows({
      supabase,
      rawActivities: activitiesRes.data ?? [],
      knownMembers: workspaceAssignees,
      canSeeEmails: isWorkspaceAdmin,
    });
  }

  return {
    decision: {
      id: data.id,
      workspace_id: data.workspace_id,
      created_by: data.created_by,
      title: data.title,
      description: data.description,
      status: data.status as DecisionStatus,
      deadline: data.deadline,
      created_at: data.created_at,
      options: normalizeDecisionOptions(data.decision_options),
      activeFinalization,
    },
    workspaceName: wsObj?.name ?? 'Workspace',
    creatorName,
    canManage,
    isWorkspaceAdmin,
    userVotedOptionId,
    userVoteLoadError,
    activeFinalization,
    finalizationHistory,
    finalizationLoadError: finalizationsRes.error,
    evidence,
    optionPoints,
    actionItems,
    actionItemsLoadError,
    workspaceAssignees,
    eligibleMemberCount,
    activities,
    activitiesLoadError,
  };
}

const SAFE_INVITATION_SELECT_COLUMNS =
  'id, workspace_id, invited_email, role, status, invited_by, accepted_by, revoked_by, expires_at, accepted_at, revoked_at, created_at';

/**
 * Loads safe invitation fields for a workspace using the authenticated Supabase
 * server client (enforcing RLS). Never selects or exposes token_hash.
 */
export async function getWorkspaceInvitations(workspaceId: number): Promise<{
  invitations: WorkspaceInvitationItem[];
  error: string | null;
}> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('workspace_invitations')
    .select(SAFE_INVITATION_SELECT_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });

  if (error) {
    const code = error.code ?? '';
    const msg = error.message ?? '';
    if (
      code === '42P01' ||
      code === 'PGRST205' ||
      msg.includes('relation "public.workspace_invitations" does not exist')
    ) {
      return {
        invitations: [],
        error:
          'Workspace invitations require migration 20261130000001_workspace_invitations.sql to be applied in Supabase.',
      };
    }
    return {
      invitations: [],
      error: 'Unable to load workspace invitations right now.',
    };
  }

  const nowMs = Date.now();
  const invitations: WorkspaceInvitationItem[] = (data ?? []).map((row) => {
    const role: WorkspaceRole = row.role === 'admin' ? 'admin' : 'member';
    const rawStatus: WorkspaceInvitationStatus =
      row.status === 'accepted' ||
      row.status === 'revoked' ||
      row.status === 'expired'
        ? row.status
        : 'pending';

    const expiresAtMs = new Date(row.expires_at).getTime();
    const status: WorkspaceInvitationStatus =
      rawStatus === 'pending' && Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs
        ? 'expired'
        : rawStatus;

    return {
      id: row.id,
      workspace_id: row.workspace_id,
      invited_email: row.invited_email,
      role,
      status,
      invited_by: row.invited_by,
      accepted_by: row.accepted_by,
      revoked_by: row.revoked_by,
      expires_at: row.expires_at,
      accepted_at: row.accepted_at,
      revoked_at: row.revoked_at,
      created_at: row.created_at,
    };
  });

  invitations.sort((a, b) => {
    const aPending = a.status === 'pending' ? 0 : 1;
    const bPending = b.status === 'pending' ? 0 : 1;
    if (aPending !== bPending) return aPending - bPending;
    return b.created_at.localeCompare(a.created_at);
  });

  return { invitations, error: null };
}

/**
 * Fetches an authenticated user's invitation summary via the SECURITY DEFINER
 * get_workspace_invitation_summary RPC. Never queries workspace_invitations directly
 * and never exposes token_hash or private details on mismatch.
 */
export async function getWorkspaceInvitationSummary(
  rawToken: string
): Promise<WorkspaceInvitationPreview> {
  const unavailablePreview: WorkspaceInvitationPreview = {
    state: 'unavailable',
    workspaceName: null,
    role: null,
    expiresAt: null,
    alreadyMember: false,
    error: null,
  };

  const validToken = parseRawInvitationToken(rawToken);
  if (!validToken) {
    return unavailablePreview;
  }

  const tokenHash = hashInvitationToken(validToken);
  const supabase = await createClient();

  const { data, error } = await supabase.rpc('get_workspace_invitation_summary', {
    p_token_hash: tokenHash,
  });

  if (error) {
    const code = error.code ?? '';
    const msg = error.message ?? '';
    if (code === '42501' || msg.includes('Authentication required')) {
      return unavailablePreview;
    }
    return {
      ...unavailablePreview,
      error: 'Unable to load invitation details right now. Please try again.',
    };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return unavailablePreview;
  }

  const normalizedState: InvitationPreviewState =
    row.invitation_state === 'pending' ||
    row.invitation_state === 'accepted' ||
    row.invitation_state === 'revoked' ||
    row.invitation_state === 'expired' ||
    row.invitation_state === 'unverified_email'
      ? row.invitation_state
      : 'unavailable';

  if (normalizedState === 'unavailable' || normalizedState === 'unverified_email') {
    return {
      state: normalizedState,
      workspaceName: null,
      role: null,
      expiresAt: null,
      alreadyMember: false,
      error: null,
    };
  }

  const normalizedRole: WorkspaceRole | null =
    row.role === 'admin' || row.role === 'member' ? row.role : null;

  return {
    state: normalizedState,
    workspaceName: row.workspace_name ?? null,
    role: normalizedRole,
    expiresAt: row.expires_at ?? null,
    alreadyMember: Boolean(row.already_member),
    error: null,
  };
}

export async function getTasksDashboardData(currentUserId: string): Promise<{
  actionItems: ActionItem[];
  loadError: string | null;
  workspaces: { id: number; name: string; isAdmin: boolean }[];
  decisionsForCreation: {
    id: number;
    title: string;
    workspace_id: number;
    workspaceName: string;
    status: DecisionStatus;
  }[];
  assigneesByWorkspace: Record<number, ActionItemAssigneeOption[]>;
}> {
  const supabase = await createClient();

  const [wsRes, membersRes, decisionsRes, itemsRes] = await Promise.all([
    supabase.from('workspaces').select('id, name, owner_id').order('name', { ascending: true }),
    supabase
      .from('workspace_members')
      .select('workspace_id, user_id, role, users(id, full_name, email)')
      .order('joined_at', { ascending: true }),
    supabase
      .from('decisions')
      .select('id, title, workspace_id, status')
      .order('created_at', { ascending: false }),
    supabase
      .from('action_items')
      .select('*')
      .order('due_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false }),
  ]);

  const wsRows = wsRes.data ?? [];
  const memberRows = membersRes.data ?? [];
  const decisionRows = decisionsRes.data ?? [];
  const contextQueryError =
    wsRes.error ?? membersRes.error ?? decisionsRes.error ?? null;

  const adminWorkspaceIds = new Set<number>();
  const wsMap = new Map<number, { id: number; name: string; owner_id: string }>();

  for (const w of wsRows) {
    wsMap.set(w.id, w);
    if (w.owner_id === currentUserId) {
      adminWorkspaceIds.add(w.id);
    }
  }
  for (const m of memberRows) {
    if (m.user_id === currentUserId && m.role === 'admin') {
      adminWorkspaceIds.add(m.workspace_id);
    }
  }

  const workspaces = wsRows.map((w) => ({
    id: w.id,
    name: w.name,
    isAdmin: adminWorkspaceIds.has(w.id),
  }));

  const assigneesByWorkspace: Record<number, ActionItemAssigneeOption[]> = {};
  const memberNameMap = new Map<string, string>();

  for (const m of memberRows) {
    const ws = wsMap.get(m.workspace_id);
    const joinedUser = Array.isArray(m.users) ? m.users[0] : m.users;
    const isAdminInWs = adminWorkspaceIds.has(m.workspace_id);
    const canSeeEmail = isAdminInWs || m.user_id === currentUserId;
    const isOwner = ws?.owner_id === m.user_id;
    const role: WorkspaceRole = isOwner || m.role === 'admin' ? 'admin' : 'member';

    const rawName = joinedUser?.full_name?.trim() || '';
    const displayName =
      rawName || (canSeeEmail ? joinedUser?.email || 'Team Member' : 'Team Member');

    memberNameMap.set(`${m.workspace_id}:${m.user_id}`, displayName);

    const list = assigneesByWorkspace[m.workspace_id] ?? [];
    list.push({
      user_id: m.user_id,
      workspace_id: m.workspace_id,
      full_name: displayName,
      email: canSeeEmail ? joinedUser?.email ?? '' : '',
      role,
      isOwner,
    });
    assigneesByWorkspace[m.workspace_id] = list;
  }

  for (const wsIdKey of Object.keys(assigneesByWorkspace)) {
    const numericId = Number(wsIdKey);
    assigneesByWorkspace[numericId].sort((a, b) => {
      if (a.isOwner !== b.isOwner) return a.isOwner ? -1 : 1;
      if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
      return a.full_name.localeCompare(b.full_name);
    });
  }

  const decisionsMap = new Map<number, { id: number; title: string; workspace_id: number; status: DecisionStatus }>();
  const decisionsForCreation: {
    id: number;
    title: string;
    workspace_id: number;
    workspaceName: string;
    status: DecisionStatus;
  }[] = [];

  for (const d of decisionRows) {
    const status = d.status as DecisionStatus;
    decisionsMap.set(d.id, {
      id: d.id,
      title: d.title,
      workspace_id: d.workspace_id,
      status,
    });
    if (adminWorkspaceIds.has(d.workspace_id)) {
      decisionsForCreation.push({
        id: d.id,
        title: d.title,
        workspace_id: d.workspace_id,
        workspaceName: wsMap.get(d.workspace_id)?.name ?? 'Workspace',
        status,
      });
    }
  }

  if (contextQueryError) {
    const itemsMissing = isMissingRelationError(itemsRes.error, 'action_items');
    return {
      actionItems: [],
      loadError: itemsMissing
        ? 'Action items require migration 20261219000002_action_items.sql to be applied in Supabase.'
        : 'Unable to load action items and workspace context right now.',
      workspaces: [],
      decisionsForCreation: [],
      assigneesByWorkspace: {},
    };
  }

  if (itemsRes.error) {
    const loadError = isMissingRelationError(itemsRes.error, 'action_items')
      ? 'Action items require migration 20261219000002_action_items.sql to be applied in Supabase.'
      : 'Unable to load action items right now.';
    return {
      actionItems: [],
      loadError,
      workspaces,
      decisionsForCreation,
      assigneesByWorkspace,
    };
  }

  const rawItems = itemsRes.data ?? [];
  const missingUserIds = Array.from(
    new Set(
      rawItems
        .flatMap((row) => [
          row.assigned_to && !memberNameMap.has(`${row.workspace_id}:${row.assigned_to}`)
            ? row.assigned_to
            : null,
          row.created_by && !memberNameMap.has(`${row.workspace_id}:${row.created_by}`)
            ? row.created_by
            : null,
        ])
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    )
  );

  const extraUsersById = new Map<string, { full_name: string; email: string }>();
  if (missingUserIds.length > 0) {
    const { data: extraUsers } = await supabase
      .from('users')
      .select('id, full_name, email')
      .in('id', missingUserIds);
    for (const u of extraUsers ?? []) {
      extraUsersById.set(u.id, { full_name: u.full_name, email: u.email });
    }
  }

  const resolveActor = (
    workspaceId: number,
    userId: string | null,
    fallback: string
  ): string => {
    if (!userId) return fallback;
    const memberName = memberNameMap.get(`${workspaceId}:${userId}`);
    if (memberName) return memberName;
    const extra = extraUsersById.get(userId);
    const trimmed = extra?.full_name?.trim();
    if (trimmed) return trimmed;
    if (adminWorkspaceIds.has(workspaceId) && extra?.email) {
      return extra.email;
    }
    return fallback;
  };

  const actionItems: ActionItem[] = rawItems.map((row) => {
    const isAdmin = adminWorkspaceIds.has(row.workspace_id);
    const isAssignee = row.assigned_to === currentUserId;
    const decision = decisionsMap.get(row.decision_id);
    const priority: ActionItemPriority =
      row.priority === 'low' || row.priority === 'high' ? row.priority : 'medium';
    const status: ActionItemStatus =
      row.status === 'in_progress' || row.status === 'completed'
        ? row.status
        : 'todo';

    return {
      id: row.id,
      workspace_id: row.workspace_id,
      workspaceName: wsMap.get(row.workspace_id)?.name ?? 'Workspace',
      decision_id: row.decision_id,
      decisionTitle: decision?.title ?? `Decision #${row.decision_id}`,
      decisionStatus: decision?.status ?? 'open',
      title: row.title,
      description: row.description,
      assigned_to: row.assigned_to,
      assigneeName: row.assigned_to
        ? resolveActor(row.workspace_id, row.assigned_to, 'Former Member')
        : null,
      priority,
      status,
      due_date: row.due_date,
      created_by: row.created_by,
      creatorName: resolveActor(row.workspace_id, row.created_by, 'Former Member'),
      created_at: row.created_at,
      updated_at: row.updated_at,
      canEditDetails: isAdmin,
      canUpdateStatus: isAdmin || isAssignee,
      canDelete: isAdmin,
    };
  });

  return {
    actionItems,
    loadError: null,
    workspaces,
    decisionsForCreation,
    assigneesByWorkspace,
  };
}

function isMissingNotificationObjectError(
  error: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!error) return false;
  return (
    isMissingRelationError(error, 'notifications') ||
    isMissingRelationError(error, 'notification_preferences') ||
    error.code === 'PGRST202' ||
    error.code === '42883'
  );
}

function mapNotificationRow(row: {
  id: number;
  recipient_id: string;
  workspace_id: number | null;
  decision_id: number | null;
  action_item_id: number | null;
  invitation_id: number | null;
  actor_id: string | null;
  notification_type: string;
  title: string;
  body: string;
  target_path: string;
  metadata: unknown;
  read_at: string | null;
  created_at: string;
}): NotificationItem {
  const meta =
    row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
      ? (row.metadata as Record<string, unknown>)
      : {};

  return {
    id: row.id,
    recipient_id: row.recipient_id,
    workspace_id: row.workspace_id,
    decision_id: row.decision_id,
    action_item_id: row.action_item_id,
    invitation_id: row.invitation_id,
    actor_id: row.actor_id,
    notification_type: normalizeNotificationType(row.notification_type),
    title: row.title,
    body: row.body,
    target_path: sanitizeNotificationTargetPath(row.target_path, '/notifications'),
    metadata: meta,
    read_at: row.read_at,
    created_at: row.created_at,
  };
}

function mapNotificationPreferencesRow(
  userId: string,
  row: {
    user_id: string;
    in_app_invitations: boolean;
    in_app_new_decisions: boolean;
    in_app_voting_reminders: boolean;
    in_app_task_assignments: boolean;
    in_app_task_reminders: boolean;
    in_app_decision_finalizations: boolean;
    reminder_lead_hours: number;
    created_at: string;
    updated_at: string;
  } | null
): NotificationPreferences {
  if (!row) {
    return buildDefaultNotificationPreferences(userId);
  }
  return {
    user_id: row.user_id,
    in_app_invitations: Boolean(row.in_app_invitations),
    in_app_new_decisions: Boolean(row.in_app_new_decisions),
    in_app_voting_reminders: Boolean(row.in_app_voting_reminders),
    in_app_task_assignments: Boolean(row.in_app_task_assignments),
    in_app_task_reminders: Boolean(row.in_app_task_reminders),
    in_app_decision_finalizations: Boolean(row.in_app_decision_finalizations),
    reminder_lead_hours: normalizeReminderLeadHours(row.reminder_lead_hours),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function getUnreadNotificationCount(
  currentUserId: string
): Promise<number> {
  const supabase = await createClient();

  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('recipient_id', currentUserId)
    .is('read_at', null);

  if (error) {
    if (!isMissingNotificationObjectError(error)) {
      console.error('[getUnreadNotificationCount] Failed to count unread notifications', {
        code: error.code || 'UNKNOWN',
      });
    }
    return 0;
  }

  return typeof count === 'number' && count > 0 ? count : 0;
}

export async function getNotificationPreferences(
  currentUserId: string
): Promise<{
  preferences: NotificationPreferences;
  loadError: string | null;
}> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('notification_preferences')
    .select('*')
    .eq('user_id', currentUserId)
    .maybeSingle();

  if (error) {
    const loadError = isMissingNotificationObjectError(error)
      ? 'Notification preferences require migration 20261223000001_notifications_and_reminders.sql to be applied in Supabase.'
      : 'Unable to load notification preferences right now.';
    return {
      preferences: buildDefaultNotificationPreferences(currentUserId),
      loadError,
    };
  }

  return {
    preferences: mapNotificationPreferencesRow(currentUserId, data),
    loadError: null,
  };
}

export async function getNotificationCenterData(
  currentUserId: string
): Promise<{
  notifications: NotificationItem[];
  unreadCount: number;
  preferences: NotificationPreferences;
  loadError: string | null;
  preferencesError: string | null;
}> {
  const supabase = await createClient();

  // Best-effort idempotent sync of caller's due/overdue/voting reminders
  const { error: syncError } = await supabase.rpc('sync_my_deadline_reminders');
  if (syncError && !isMissingNotificationObjectError(syncError)) {
    console.error('[getNotificationCenterData] Reminder sync RPC error', {
      code: syncError.code || 'UNKNOWN',
    });
  }

  const [notificationsRes, unreadRes, prefsRes] = await Promise.all([
    supabase
      .from('notifications')
      .select(
        'id, recipient_id, workspace_id, decision_id, action_item_id, invitation_id, actor_id, notification_type, title, body, target_path, metadata, read_at, created_at'
      )
      .eq('recipient_id', currentUserId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(100),
    supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_id', currentUserId)
      .is('read_at', null),
    supabase
      .from('notification_preferences')
      .select('*')
      .eq('user_id', currentUserId)
      .maybeSingle(),
  ]);

  let loadError: string | null = null;
  if (notificationsRes.error) {
    loadError = isMissingNotificationObjectError(notificationsRes.error)
      ? 'Notifications require migration 20261223000001_notifications_and_reminders.sql to be applied in Supabase.'
      : 'Unable to load notifications right now.';
  }

  let preferencesError: string | null = null;
  if (prefsRes.error) {
    preferencesError = isMissingNotificationObjectError(prefsRes.error)
      ? 'Notification preferences require migration 20261223000001_notifications_and_reminders.sql to be applied in Supabase.'
      : 'Unable to load notification preferences right now.';
  }

  const notifications = (notificationsRes.data ?? []).map(mapNotificationRow);
  const unreadCount =
    unreadRes.error || typeof unreadRes.count !== 'number'
      ? notifications.filter((n) => n.read_at === null).length
      : Math.max(0, unreadRes.count);

  return {
    notifications,
    unreadCount,
    preferences: mapNotificationPreferencesRow(
      currentUserId,
      prefsRes.error ? null : prefsRes.data
    ),
    loadError,
    preferencesError,
  };
}
