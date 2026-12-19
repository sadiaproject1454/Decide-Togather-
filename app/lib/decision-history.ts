import type {
  DecisionActivityCategory,
  DecisionActivityItem,
  DecisionActivityMemberSummary,
  DecisionActivityType,
} from './types';

export const ACTIVITY_CATEGORY_FILTERS: readonly {
  value: 'all' | DecisionActivityCategory;
  label: string;
}[] = [
  { value: 'all', label: 'All activity types' },
  { value: 'decision', label: 'Decision & Status' },
  { value: 'options', label: 'Options' },
  { value: 'evidence', label: 'Evidence' },
  { value: 'points', label: 'Pros & Cons' },
  { value: 'finalization', label: 'Finalization & Reopen' },
  { value: 'tasks', label: 'Action Items' },
];

export const ACTIVITY_TYPE_META: Record<
  DecisionActivityType,
  {
    category: DecisionActivityCategory;
    label: string;
    icon: string;
    color: 'gray' | 'indigo' | 'green' | 'yellow' | 'red' | 'purple';
  }
> = {
  decision_created: {
    category: 'decision',
    label: 'Created',
    icon: '✨',
    color: 'indigo',
  },
  decision_updated: {
    category: 'decision',
    label: 'Details Updated',
    icon: '✏️',
    color: 'gray',
  },
  status_changed: {
    category: 'decision',
    label: 'Status Changed',
    icon: '🔄',
    color: 'yellow',
  },
  option_added: {
    category: 'options',
    label: 'Option Added',
    icon: '➕',
    color: 'indigo',
  },
  option_updated: {
    category: 'options',
    label: 'Option Renamed',
    icon: '📝',
    color: 'gray',
  },
  option_removed: {
    category: 'options',
    label: 'Option Removed',
    icon: '🗑️',
    color: 'red',
  },
  evidence_added: {
    category: 'evidence',
    label: 'Evidence Added',
    icon: '📎',
    color: 'indigo',
  },
  evidence_updated: {
    category: 'evidence',
    label: 'Evidence Updated',
    icon: '📎',
    color: 'gray',
  },
  evidence_removed: {
    category: 'evidence',
    label: 'Evidence Removed',
    icon: '🗑️',
    color: 'red',
  },
  option_point_added: {
    category: 'points',
    label: 'Pro/Con Added',
    icon: '⚖️',
    color: 'indigo',
  },
  option_point_updated: {
    category: 'points',
    label: 'Pro/Con Updated',
    icon: '⚖️',
    color: 'gray',
  },
  option_point_removed: {
    category: 'points',
    label: 'Pro/Con Removed',
    icon: '🗑️',
    color: 'red',
  },
  decision_finalized: {
    category: 'finalization',
    label: 'Finalized',
    icon: '🏁',
    color: 'purple',
  },
  decision_reopened: {
    category: 'finalization',
    label: 'Reopened',
    icon: '🔓',
    color: 'yellow',
  },
  action_item_created: {
    category: 'tasks',
    label: 'Task Created',
    icon: '✅',
    color: 'indigo',
  },
  action_item_updated: {
    category: 'tasks',
    label: 'Task Updated',
    icon: '🛠️',
    color: 'gray',
  },
  action_item_completed: {
    category: 'tasks',
    label: 'Task Completed',
    icon: '🎉',
    color: 'green',
  },
  action_item_removed: {
    category: 'tasks',
    label: 'Task Removed',
    icon: '🗑️',
    color: 'red',
  },
};

export function normalizeDecisionActivityType(raw: string): DecisionActivityType {
  if (raw in ACTIVITY_TYPE_META) {
    return raw as DecisionActivityType;
  }
  return 'decision_updated';
}

export function filterAndSortDecisionActivities(
  activities: ReadonlyArray<DecisionActivityItem>,
  {
    category = 'all',
    memberKey = 'all',
    fromDate = '',
    toDate = '',
    sortOrder = 'desc',
  }: {
    category?: 'all' | DecisionActivityCategory;
    memberKey?: string;
    fromDate?: string;
    toDate?: string;
    sortOrder?: 'desc' | 'asc';
  }
): DecisionActivityItem[] {
  const fromClean = fromDate.trim();
  const toClean = toDate.trim();

  const filtered = activities.filter((item) => {
    if (category !== 'all' && item.category !== category) {
      return false;
    }

    const itemMemberKey = item.actor_id ?? '__former__';
    if (memberKey !== 'all' && itemMemberKey !== memberKey) {
      return false;
    }

    const itemDay = item.created_at.slice(0, 10);
    if (fromClean && itemDay < fromClean) {
      return false;
    }
    if (toClean && itemDay > toClean) {
      return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    const timeCmp = a.created_at.localeCompare(b.created_at);
    const idCmp = a.id - b.id;
    const diff = timeCmp !== 0 ? timeCmp : idCmp;
    return sortOrder === 'asc' ? diff : -diff;
  });
}

export function computeMemberActivitySummaries(
  activities: ReadonlyArray<DecisionActivityItem>
): DecisionActivityMemberSummary[] {
  const byActor = new Map<string, DecisionActivityMemberSummary>();

  for (const item of activities) {
    const key = item.actor_id ?? '__former__';
    const existing = byActor.get(key);
    if (!existing) {
      byActor.set(key, {
        actorKey: key,
        actorId: item.actor_id,
        actorName: item.actorName,
        eventCount: 1,
        latestAt: item.created_at,
      });
    } else {
      existing.eventCount += 1;
      if (item.created_at > existing.latestAt) {
        existing.latestAt = item.created_at;
      }
    }
  }

  return Array.from(byActor.values()).sort(
    (a, b) => b.eventCount - a.eventCount || b.latestAt.localeCompare(a.latestAt)
  );
}

export function formatActivityTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
