import type {
  NotificationFilter,
  NotificationItem,
  NotificationPreferences,
  NotificationType,
  ReminderLeadHours,
} from './types';

export const NOTIFICATION_FILTER_TABS: readonly {
  value: NotificationFilter;
  label: string;
}[] = [
  { value: 'all', label: 'All' },
  { value: 'unread', label: 'Unread' },
  { value: 'read', label: 'Read' },
  { value: 'invitations', label: 'Invitations' },
  { value: 'decisions', label: 'Decisions' },
  { value: 'tasks', label: 'Tasks & Reminders' },
];

export const REMINDER_LEAD_HOUR_OPTIONS: readonly {
  value: ReminderLeadHours;
  label: string;
  description: string;
}[] = [
  {
    value: 12,
    label: '12 hours before',
    description: 'Notify within 12 hours of decision deadlines.',
  },
  {
    value: 24,
    label: '24 hours before',
    description: 'Notify within 24 hours of decision deadlines (recommended).',
  },
  {
    value: 48,
    label: '48 hours before',
    description: 'Notify within 48 hours of decision deadlines.',
  },
];

export const NOTIFICATION_TYPE_META: Record<
  NotificationType,
  {
    label: string;
    icon: string;
    color: 'gray' | 'indigo' | 'green' | 'yellow' | 'red' | 'purple';
    filterGroup: Exclude<NotificationFilter, 'all' | 'unread' | 'read'>;
  }
> = {
  workspace_invitation: {
    label: 'Invitation',
    icon: '✉️',
    color: 'indigo',
    filterGroup: 'invitations',
  },
  decision_created: {
    label: 'New Decision',
    icon: '🗳️',
    color: 'indigo',
    filterGroup: 'decisions',
  },
  voting_deadline_reminder: {
    label: 'Voting Deadline',
    icon: '⏰',
    color: 'yellow',
    filterGroup: 'decisions',
  },
  decision_finalized: {
    label: 'Finalized',
    icon: '🏁',
    color: 'purple',
    filterGroup: 'decisions',
  },
  action_item_assigned: {
    label: 'Task Assigned',
    icon: '📌',
    color: 'indigo',
    filterGroup: 'tasks',
  },
  task_due_reminder: {
    label: 'Due Today',
    icon: '📅',
    color: 'yellow',
    filterGroup: 'tasks',
  },
  task_overdue: {
    label: 'Overdue Task',
    icon: '⚠️',
    color: 'red',
    filterGroup: 'tasks',
  },
};

export interface NotificationPreferenceToggleMeta {
  key: keyof Pick<
    NotificationPreferences,
    | 'in_app_invitations'
    | 'in_app_new_decisions'
    | 'in_app_voting_reminders'
    | 'in_app_task_assignments'
    | 'in_app_task_reminders'
    | 'in_app_decision_finalizations'
  >;
  label: string;
  description: string;
}

export const NOTIFICATION_PREFERENCE_TOGGLES: readonly NotificationPreferenceToggleMeta[] = [
  {
    key: 'in_app_invitations',
    label: 'Workspace invitations',
    description: 'Notify me when an admin invites my verified email to a workspace.',
  },
  {
    key: 'in_app_new_decisions',
    label: 'New decisions',
    description: 'Notify me when teammates create new decisions in my workspaces.',
  },
  {
    key: 'in_app_voting_reminders',
    label: 'Voting deadline reminders',
    description: 'Remind me before open decision deadlines when I have not voted yet.',
  },
  {
    key: 'in_app_decision_finalizations',
    label: 'Decision finalizations',
    description: 'Notify me when an owner or admin records a final decision outcome.',
  },
  {
    key: 'in_app_task_assignments',
    label: 'Action item assignments',
    description: 'Notify me when an action item is assigned to me.',
  },
  {
    key: 'in_app_task_reminders',
    label: 'Task due-date & overdue reminders',
    description: 'Notify me when my assigned tasks are due today or overdue.',
  },
];

const SAFE_TARGET_PATH_REGEX = /^\/[a-zA-Z0-9/_?=&-]*$/;
const AUTH_LOOP_PREFIXES = ['/login', '/signup', '/auth/callback'];

export function normalizeNotificationType(raw: string): NotificationType {
  if (raw in NOTIFICATION_TYPE_META) {
    return raw as NotificationType;
  }
  return 'decision_created';
}

export function normalizeReminderLeadHours(raw: unknown): ReminderLeadHours {
  const num = Number(raw);
  if (num === 12 || num === 48) return num;
  return 24;
}

export function sanitizeNotificationTargetPath(
  rawPath: string | null | undefined,
  fallback = '/notifications'
): string {
  if (typeof rawPath !== 'string') return fallback;
  const trimmed = rawPath.trim();
  if (
    !trimmed ||
    trimmed.length > 300 ||
    !SAFE_TARGET_PATH_REGEX.test(trimmed) ||
    trimmed.includes('//') ||
    trimmed.includes('\\')
  ) {
    return fallback;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, 'https://app.internal');
  } catch {
    return fallback;
  }

  if (parsed.origin !== 'https://app.internal') {
    return fallback;
  }

  const isAuthLoop = AUTH_LOOP_PREFIXES.some(
    (prefix) =>
      parsed.pathname === prefix || parsed.pathname.startsWith(`${prefix}/`)
  );
  if (isAuthLoop) {
    return fallback;
  }

  return `${parsed.pathname}${parsed.search}`;
}

export function buildDefaultNotificationPreferences(
  userId: string,
  nowIso = new Date().toISOString()
): NotificationPreferences {
  return {
    user_id: userId,
    in_app_invitations: true,
    in_app_new_decisions: true,
    in_app_voting_reminders: true,
    in_app_task_assignments: true,
    in_app_task_reminders: true,
    in_app_decision_finalizations: true,
    reminder_lead_hours: 24,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

export function formatNotificationBadgeCount(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  const truncated = Math.trunc(count);
  return truncated > 99 ? '99+' : String(truncated);
}

export function filterNotifications(
  notifications: NotificationItem[],
  filter: NotificationFilter
): NotificationItem[] {
  if (filter === 'all') return notifications;
  if (filter === 'unread') {
    return notifications.filter((item) => item.read_at === null);
  }
  if (filter === 'read') {
    return notifications.filter((item) => item.read_at !== null);
  }
  return notifications.filter(
    (item) => NOTIFICATION_TYPE_META[item.notification_type].filterGroup === filter
  );
}

export function countUnreadNotifications(notifications: NotificationItem[]): number {
  return notifications.reduce(
    (count, item) => (item.read_at === null ? count + 1 : count),
    0
  );
}

export function formatNotificationTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return 'Unknown time';
  }
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
