import type { ActionItemPriority, ActionItemStatus } from './types';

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

export function isActionItemOverdue(
  dueDate: string | null,
  status: ActionItemStatus
): boolean {
  if (!dueDate || status === 'completed') return false;
  const due = new Date(dueDate);
  if (Number.isNaN(due.getTime())) return false;
  const dueDay = due.toISOString().slice(0, 10);
  const todayDay = new Date().toISOString().slice(0, 10);
  return dueDay < todayDay;
}
