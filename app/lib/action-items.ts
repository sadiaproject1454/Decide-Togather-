import type {
  ActionItem,
  ActionItemDeadlineFilter,
  ActionItemDeadlineState,
  ActionItemPriority,
  ActionItemStatus,
  ActionItemsProgressSummary,
  WorkspaceActionItemsProgress,
} from './types';

export const ACTION_ITEM_PRIORITIES: readonly ActionItemPriority[] = [
  'low',
  'medium',
  'high',
];

export const ACTION_ITEM_STATUSES: readonly ActionItemStatus[] = [
  'todo',
  'in_progress',
  'completed',
];

export const ACTION_ITEM_DEADLINE_FILTERS: readonly {
  value: ActionItemDeadlineFilter;
  label: string;
}[] = [
  { value: 'all', label: 'All deadlines' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'due_today', label: 'Due today' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'no_deadline', label: 'No deadline' },
];

export const PRIORITY_CONFIG: Record<
  ActionItemPriority,
  { label: string; color: 'gray' | 'yellow' | 'red' }
> = {
  low: { label: 'Low', color: 'gray' },
  medium: { label: 'Medium', color: 'yellow' },
  high: { label: 'High', color: 'red' },
};

export const STATUS_CONFIG: Record<
  ActionItemStatus,
  { label: string; color: 'gray' | 'indigo' | 'green' }
> = {
  todo: { label: 'Todo', color: 'gray' },
  in_progress: { label: 'In Progress', color: 'indigo' },
  completed: { label: 'Completed', color: 'green' },
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TIMESTAMP_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

function parseCalendarDueDate(dueDateText: string): string | null {
  const dateOnlyMatch = DATE_ONLY_REGEX.exec(dueDateText);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const utcDate = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    if (
      utcDate.getUTCFullYear() !== year ||
      utcDate.getUTCMonth() !== month - 1 ||
      utcDate.getUTCDate() !== day
    ) {
      return null;
    }
    return utcDate.toISOString();
  }

  const isoMatch = ISO_TIMESTAMP_REGEX.exec(dueDateText);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const parsed = new Date(dueDateText);
    if (Number.isNaN(parsed.getTime())) {
      return null;
    }
    // Preserve the UTC calendar date cleanly at UTC midnight
    const checkDate = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    if (
      checkDate.getUTCFullYear() !== year ||
      checkDate.getUTCMonth() !== month - 1 ||
      checkDate.getUTCDate() !== day
    ) {
      return null;
    }
    return new Date(
      Date.UTC(
        parsed.getUTCFullYear(),
        parsed.getUTCMonth(),
        parsed.getUTCDate(),
        0,
        0,
        0,
        0
      )
    ).toISOString();
  }

  return null;
}

export function normalizeActionItemPriority(
  raw: string | null | undefined
): ActionItemPriority | null {
  const cleaned = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (cleaned === 'low' || cleaned === 'medium' || cleaned === 'high') {
    return cleaned;
  }
  return null;
}

export function normalizeActionItemStatus(
  raw: string | null | undefined
): ActionItemStatus | null {
  const cleaned = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (cleaned === 'todo' || cleaned === 'in_progress' || cleaned === 'completed') {
    return cleaned;
  }
  return null;
}

export function validateActionItemInputs({
  titleRaw,
  descriptionRaw,
  priorityRaw,
  statusRaw,
  dueDateRaw,
  assignedToRaw,
}: {
  titleRaw: string;
  descriptionRaw: string;
  priorityRaw: string;
  statusRaw: string;
  dueDateRaw: string;
  assignedToRaw: string;
}):
  | {
      title: string;
      description: string;
      priority: ActionItemPriority;
      status: ActionItemStatus;
      dueDate: string | null;
      assignedTo: string | null;
    }
  | { error: string } {
  const title = titleRaw.trim();
  const description = descriptionRaw.trim();

  if (title.length < 2) {
    return { error: 'Action item title must be at least 2 characters.' };
  }
  if (title.length > 200) {
    return { error: 'Action item title must be 200 characters or fewer.' };
  }
  if (description.length > 2000) {
    return { error: 'Description must be 2000 characters or fewer.' };
  }

  const priority = normalizeActionItemPriority(priorityRaw);
  if (!priority) {
    return { error: 'Priority must be Low, Medium, or High.' };
  }

  const status = normalizeActionItemStatus(statusRaw);
  if (!status) {
    return { error: 'Status must be Todo, In Progress, or Completed.' };
  }

  const dueDateText = dueDateRaw.trim();
  let dueDate: string | null = null;
  if (dueDateText) {
    const parsedIsoDate = parseCalendarDueDate(dueDateText);
    if (!parsedIsoDate) {
      return { error: 'Please provide a valid due date in YYYY-MM-DD format.' };
    }
    dueDate = parsedIsoDate;
  }

  const assignedText = assignedToRaw.trim();
  let assignedTo: string | null = null;
  if (assignedText) {
    if (!UUID_REGEX.test(assignedText)) {
      return { error: 'Selected assignee is invalid.' };
    }
    assignedTo = assignedText;
  }

  return {
    title,
    description,
    priority,
    status,
    dueDate,
    assignedTo,
  };
}

export function formatActionItemDateInput(isoString: string | null): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

export function formatActionItemDueDate(isoString: string | null): string {
  if (!isoString) return 'No due date';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'No due date';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

const MS_PER_UTC_DAY = 86_400_000;

export function getUtcTodayDateKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function getUtcDateTimestamp(dateKey: string): number | null {
  const match = DATE_ONLY_REGEX.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ts = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const check = new Date(ts);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ts;
}

export interface ActionItemDeadlineInfo {
  state: ActionItemDeadlineState;
  dayDiff: number | null;
  badgeLabel: string | null;
  badgeColor: 'red' | 'yellow' | 'indigo' | 'gray' | 'green';
}

export function getActionItemDeadlineInfo(
  dueDate: string | null,
  status: ActionItemStatus,
  todayDateKey: string = getUtcTodayDateKey()
): ActionItemDeadlineInfo {
  if (status === 'completed') {
    return {
      state: 'completed',
      dayDiff: null,
      badgeLabel: null,
      badgeColor: 'green',
    };
  }

  if (!dueDate) {
    return {
      state: 'no_deadline',
      dayDiff: null,
      badgeLabel: 'No deadline',
      badgeColor: 'gray',
    };
  }

  const parsedDue = new Date(dueDate);
  if (Number.isNaN(parsedDue.getTime())) {
    return {
      state: 'no_deadline',
      dayDiff: null,
      badgeLabel: 'No deadline',
      badgeColor: 'gray',
    };
  }

  const dueKey = parsedDue.toISOString().slice(0, 10);
  const dueTs = getUtcDateTimestamp(dueKey);
  const todayTs = getUtcDateTimestamp(todayDateKey);

  if (dueTs === null || todayTs === null) {
    return {
      state: 'no_deadline',
      dayDiff: null,
      badgeLabel: 'No deadline',
      badgeColor: 'gray',
    };
  }

  const dayDiff = Math.round((dueTs - todayTs) / MS_PER_UTC_DAY);

  if (dayDiff < 0) {
    const daysOverdue = Math.abs(dayDiff);
    return {
      state: 'overdue',
      dayDiff,
      badgeLabel: daysOverdue === 1 ? 'Overdue by 1 day' : `Overdue by ${daysOverdue} days`,
      badgeColor: 'red',
    };
  }

  if (dayDiff === 0) {
    return {
      state: 'due_today',
      dayDiff: 0,
      badgeLabel: 'Due today',
      badgeColor: 'yellow',
    };
  }

  if (dayDiff === 1) {
    return {
      state: 'upcoming',
      dayDiff: 1,
      badgeLabel: 'Due tomorrow',
      badgeColor: 'indigo',
    };
  }

  if (dayDiff <= 7) {
    return {
      state: 'upcoming',
      dayDiff,
      badgeLabel: `Due in ${dayDiff} days`,
      badgeColor: 'indigo',
    };
  }

  return {
    state: 'upcoming',
    dayDiff,
    badgeLabel: 'Upcoming',
    badgeColor: 'gray',
  };
}

export function isActionItemOverdue(
  dueDate: string | null,
  status: ActionItemStatus,
  todayDateKey: string = getUtcTodayDateKey()
): boolean {
  return getActionItemDeadlineInfo(dueDate, status, todayDateKey).state === 'overdue';
}

export function computeActionItemsProgress(
  items: ReadonlyArray<{ status: ActionItemStatus; due_date: string | null }>,
  todayDateKey: string = getUtcTodayDateKey()
): ActionItemsProgressSummary {
  let completed = 0;
  let inProgress = 0;
  let todo = 0;
  let overdue = 0;
  let dueToday = 0;
  let upcoming = 0;
  let noDeadline = 0;

  for (const item of items) {
    if (item.status === 'completed') {
      completed += 1;
    } else if (item.status === 'in_progress') {
      inProgress += 1;
    } else {
      todo += 1;
    }

    const deadlineState = getActionItemDeadlineInfo(
      item.due_date,
      item.status,
      todayDateKey
    ).state;

    if (deadlineState === 'overdue') overdue += 1;
    else if (deadlineState === 'due_today') dueToday += 1;
    else if (deadlineState === 'upcoming') upcoming += 1;
    else if (deadlineState === 'no_deadline') noDeadline += 1;
  }

  const total = items.length;
  const remaining = inProgress + todo;
  const completionPercentage = total > 0 ? Math.round((completed / total) * 100) : 0;

  return {
    total,
    completed,
    inProgress,
    todo,
    remaining,
    overdue,
    dueToday,
    upcoming,
    noDeadline,
    completionPercentage,
  };
}

export function computeWorkspaceActionItemsProgress(
  workspaces: ReadonlyArray<{ id: number; name: string; isAdmin: boolean }>,
  items: ReadonlyArray<ActionItem>,
  todayDateKey: string = getUtcTodayDateKey()
): WorkspaceActionItemsProgress[] {
  const byWorkspace = new Map<number, ActionItem[]>();
  for (const item of items) {
    const existing = byWorkspace.get(item.workspace_id);
    if (existing) {
      existing.push(item);
    } else {
      byWorkspace.set(item.workspace_id, [item]);
    }
  }

  return workspaces.map((ws) => ({
    workspaceId: ws.id,
    workspaceName: ws.name,
    isAdmin: ws.isAdmin,
    progress: computeActionItemsProgress(byWorkspace.get(ws.id) ?? [], todayDateKey),
  }));
}

const PRIORITY_WEIGHT: Record<ActionItemPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

function compareByDueDateAndPriority(a: ActionItem, b: ActionItem): number {
  const aDue = a.due_date ?? '';
  const bDue = b.due_date ?? '';
  if (aDue !== bDue) {
    if (!aDue) return 1;
    if (!bDue) return -1;
    return aDue.localeCompare(bDue);
  }
  const priorityDiff = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
  if (priorityDiff !== 0) return priorityDiff;
  return a.id - b.id;
}

export function splitActionItemDeadlines(
  items: ReadonlyArray<ActionItem>,
  todayDateKey: string = getUtcTodayDateKey()
): {
  overdueItems: ActionItem[];
  dueTodayItems: ActionItem[];
  upcomingItems: ActionItem[];
  noDeadlineItems: ActionItem[];
} {
  const overdueItems: ActionItem[] = [];
  const dueTodayItems: ActionItem[] = [];
  const upcomingItems: ActionItem[] = [];
  const noDeadlineItems: ActionItem[] = [];

  for (const item of items) {
    const state = getActionItemDeadlineInfo(
      item.due_date,
      item.status,
      todayDateKey
    ).state;

    if (state === 'overdue') overdueItems.push(item);
    else if (state === 'due_today') dueTodayItems.push(item);
    else if (state === 'upcoming') upcomingItems.push(item);
    else if (state === 'no_deadline') noDeadlineItems.push(item);
  }

  overdueItems.sort(compareByDueDateAndPriority);
  dueTodayItems.sort(compareByDueDateAndPriority);
  upcomingItems.sort(compareByDueDateAndPriority);
  noDeadlineItems.sort(compareByDueDateAndPriority);

  return {
    overdueItems,
    dueTodayItems,
    upcomingItems,
    noDeadlineItems,
  };
}
