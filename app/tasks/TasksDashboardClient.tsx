'use client';

import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { createActionItemAction } from '@/app/actions/action-items';
import ActionItemCard from '@/app/components/ActionItemCard';
import ActionItemsProgressBar from '@/app/components/ActionItemsProgressBar';
import { Badge } from '@/app/components/Badge';
import Button from '@/app/components/Button';
import {
  ACTION_ITEM_DEADLINE_FILTERS,
  ACTION_ITEM_PRIORITIES,
  ACTION_ITEM_STATUSES,
  computeActionItemsProgress,
  computeWorkspaceActionItemsProgress,
  formatActionItemDueDate,
  getActionItemDeadlineInfo,
  PRIORITY_CONFIG,
  splitActionItemDeadlines,
  STATUS_CONFIG,
  validateActionItemInputs,
} from '@/app/lib/action-items';
import type {
  ActionItem,
  ActionItemAssigneeOption,
  ActionItemDeadlineFilter,
  ActionItemPriority,
  ActionItemStatus,
  DecisionStatus,
} from '@/app/lib/types';

interface DecisionCreationOption {
  id: number;
  title: string;
  workspace_id: number;
  workspaceName: string;
  status: DecisionStatus;
}

interface TasksDashboardClientProps {
  currentUserId: string;
  actionItems: ActionItem[];
  loadError: string | null;
  workspaces: { id: number; name: string; isAdmin: boolean }[];
  decisionsForCreation: DecisionCreationOption[];
  assigneesByWorkspace: Record<number, ActionItemAssigneeOption[]>;
  initialWorkspaceFilter?: string;
  initialDeadlineFilter?: ActionItemDeadlineFilter;
}

export default function TasksDashboardClient({
  currentUserId,
  actionItems,
  loadError,
  workspaces,
  decisionsForCreation,
  assigneesByWorkspace,
  initialWorkspaceFilter = 'all',
  initialDeadlineFilter = 'all',
}: TasksDashboardClientProps) {
  const [viewTab, setViewTab] = useState<'all' | 'mine'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ActionItemStatus>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | ActionItemPriority>('all');
  const [deadlineFilter, setDeadlineFilter] =
    useState<ActionItemDeadlineFilter>(initialDeadlineFilter);
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [workspaceFilter, setWorkspaceFilter] = useState<string>(initialWorkspaceFilter);
  const [searchQuery, setSearchQuery] = useState('');

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedDecisionId, setSelectedDecisionId] = useState<string>(
    decisionsForCreation[0] ? String(decisionsForCreation[0].id) : ''
  );
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPriority, setNewPriority] = useState<ActionItemPriority>('medium');
  const [newStatus, setNewStatus] = useState<ActionItemStatus>('todo');
  const [newDueDate, setNewDueDate] = useState('');
  const [newAssignedTo, setNewAssignedTo] = useState('');

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [createPending, startCreateTransition] = useTransition();

  const canCreateAnyTask = decisionsForCreation.length > 0;

  const selectedDecision = useMemo(
    () =>
      decisionsForCreation.find((d) => String(d.id) === selectedDecisionId) ??
      decisionsForCreation[0] ??
      null,
    [decisionsForCreation, selectedDecisionId]
  );

  const creationAssignees = useMemo(() => {
    if (!selectedDecision) return [];
    return assigneesByWorkspace[selectedDecision.workspace_id] ?? [];
  }, [assigneesByWorkspace, selectedDecision]);

  const filterAssigneeOptions = useMemo(() => {
    const map = new Map<string, string>();
    const scopedWorkspaces =
      workspaceFilter === 'all'
        ? Object.keys(assigneesByWorkspace).map(Number)
        : [Number(workspaceFilter)];

    for (const wsId of scopedWorkspaces) {
      for (const member of assigneesByWorkspace[wsId] ?? []) {
        if (!map.has(member.user_id)) {
          map.set(member.user_id, member.full_name);
        }
      }
    }
    return Array.from(map.entries())
      .map(([user_id, full_name]) => ({ user_id, full_name }))
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [assigneesByWorkspace, workspaceFilter]);

  const myTasks = useMemo(
    () => actionItems.filter((item) => item.assigned_to === currentUserId),
    [actionItems, currentUserId]
  );

  const activeScopeItems = useMemo(
    () => (viewTab === 'mine' ? myTasks : actionItems),
    [actionItems, myTasks, viewTab]
  );

  const allProgress = useMemo(
    () => computeActionItemsProgress(actionItems),
    [actionItems]
  );

  const activeProgress = useMemo(
    () => computeActionItemsProgress(activeScopeItems),
    [activeScopeItems]
  );

  const workspaceProgressList = useMemo(
    () => computeWorkspaceActionItemsProgress(workspaces, activeScopeItems),
    [activeScopeItems, workspaces]
  );

  const deadlineGroups = useMemo(
    () => splitActionItemDeadlines(activeScopeItems),
    [activeScopeItems]
  );

  const urgentDeadlineItems = useMemo(
    () => [...deadlineGroups.overdueItems, ...deadlineGroups.dueTodayItems],
    [deadlineGroups.dueTodayItems, deadlineGroups.overdueItems]
  );

  const filteredItems = useMemo(() => {
    const normalizedSearch = searchQuery.trim().toLowerCase();

    return activeScopeItems.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && item.priority !== priorityFilter) return false;
      if (workspaceFilter !== 'all' && String(item.workspace_id) !== workspaceFilter) {
        return false;
      }
      if (deadlineFilter !== 'all') {
        const deadlineState = getActionItemDeadlineInfo(item.due_date, item.status).state;
        if (deadlineState !== deadlineFilter) return false;
      }
      if (assigneeFilter === 'unassigned' && item.assigned_to !== null) {
        return false;
      }
      if (
        assigneeFilter !== 'all' &&
        assigneeFilter !== 'unassigned' &&
        item.assigned_to !== assigneeFilter
      ) {
        return false;
      }
      if (normalizedSearch) {
        const hay =
          `${item.title} ${item.description} ${item.decisionTitle} ${item.workspaceName}`.toLowerCase();
        if (!hay.includes(normalizedSearch)) return false;
      }
      return true;
    });
  }, [
    activeScopeItems,
    assigneeFilter,
    deadlineFilter,
    priorityFilter,
    searchQuery,
    statusFilter,
    workspaceFilter,
  ]);

  const hasActiveFilters =
    statusFilter !== 'all' ||
    priorityFilter !== 'all' ||
    deadlineFilter !== 'all' ||
    assigneeFilter !== 'all' ||
    workspaceFilter !== 'all' ||
    searchQuery.trim().length > 0;

  function resetFilters() {
    setStatusFilter('all');
    setPriorityFilter('all');
    setDeadlineFilter('all');
    setAssigneeFilter('all');
    setWorkspaceFilter('all');
    setSearchQuery('');
  }

  function handleDecisionSelectionChange(nextDecisionId: string) {
    setSelectedDecisionId(nextDecisionId);
    const nextDecision = decisionsForCreation.find(
      (d) => String(d.id) === nextDecisionId
    );
    if (nextDecision) {
      const validMembers = assigneesByWorkspace[nextDecision.workspace_id] ?? [];
      if (!validMembers.some((m) => m.user_id === newAssignedTo)) {
        setNewAssignedTo('');
      }
    }
  }

  function handleCreateTask(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (createPending) return;

    if (!selectedDecision) {
      setFeedback({ type: 'error', text: 'Please select a decision for this action item.' });
      return;
    }

    const validated = validateActionItemInputs({
      titleRaw: newTitle,
      descriptionRaw: newDescription,
      priorityRaw: newPriority,
      statusRaw: newStatus,
      dueDateRaw: newDueDate,
      assignedToRaw: newAssignedTo,
    });

    if ('error' in validated) {
      setFeedback({ type: 'error', text: validated.error });
      return;
    }

    setFeedback(null);
    const formData = new FormData();
    formData.set('decisionId', String(selectedDecision.id));
    formData.set('title', validated.title);
    formData.set('description', validated.description);
    formData.set('priority', validated.priority);
    formData.set('status', validated.status);
    formData.set('dueDate', newDueDate);
    formData.set('assignedTo', newAssignedTo);

    startCreateTransition(async () => {
      const result = await createActionItemAction(undefined, formData);
      if (result.error) {
        setFeedback({ type: 'error', text: result.error });
      } else {
        setNewTitle('');
        setNewDescription('');
        setNewPriority('medium');
        setNewStatus('todo');
        setNewDueDate('');
        setNewAssignedTo('');
        setShowCreateForm(false);
        setFeedback({
          type: 'success',
          text: result.success ?? 'Action item created.',
        });
      }
    });
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Action Items &amp; Deadlines</h1>
          <p className="text-sm text-gray-500 mt-1">
            Track follow-up progress, upcoming deadlines, and overdue tasks across your workspaces.
          </p>
        </div>

        {canCreateAnyTask && (
          <Button
            type="button"
            variant={showCreateForm ? 'outline' : 'primary'}
            onClick={() => {
              setFeedback(null);
              setShowCreateForm((prev) => !prev);
            }}
          >
            {showCreateForm ? 'Close Form' : '+ New Action Item'}
          </Button>
        )}
      </div>

      {/* Progress Summary Cards & Visual Bar */}
      <section aria-labelledby="progress-overview-heading" className="space-y-4">
        <h2 id="progress-overview-heading" className="sr-only">
          Progress Overview
        </h2>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-500">Total Tasks</p>
            <p className="text-xl font-bold text-gray-900 mt-1">{activeProgress.total}</p>
          </div>
          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-500">Completed</p>
            <p className="text-xl font-bold text-emerald-700 mt-1">
              {activeProgress.completed}{' '}
              <span className="text-xs font-medium text-gray-500">
                ({activeProgress.completionPercentage}%)
              </span>
            </p>
          </div>
          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-500">In Progress</p>
            <p className="text-xl font-bold text-indigo-700 mt-1">
              {activeProgress.inProgress}
            </p>
          </div>
          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-500">Todo</p>
            <p className="text-xl font-bold text-gray-900 mt-1">{activeProgress.todo}</p>
          </div>
          <button
            type="button"
            onClick={() =>
              setDeadlineFilter((prev) => (prev === 'overdue' ? 'all' : 'overdue'))
            }
            className={`text-left bg-white border rounded-xl p-4 transition-colors cursor-pointer ${
              deadlineFilter === 'overdue'
                ? 'border-red-400 bg-red-50/40'
                : 'border-gray-200 hover:border-red-300'
            }`}
          >
            <p className="text-xs text-gray-500">Overdue</p>
            <p
              className={`text-xl font-bold mt-1 ${
                activeProgress.overdue > 0 ? 'text-red-600' : 'text-gray-900'
              }`}
            >
              {activeProgress.overdue}
            </p>
          </button>
          <button
            type="button"
            onClick={() =>
              setDeadlineFilter((prev) => (prev === 'due_today' ? 'all' : 'due_today'))
            }
            className={`text-left bg-white border rounded-xl p-4 transition-colors cursor-pointer ${
              deadlineFilter === 'due_today'
                ? 'border-amber-400 bg-amber-50/40'
                : 'border-gray-200 hover:border-amber-300'
            }`}
          >
            <p className="text-xs text-gray-500">Due Today</p>
            <p
              className={`text-xl font-bold mt-1 ${
                activeProgress.dueToday > 0 ? 'text-amber-600' : 'text-gray-900'
              }`}
            >
              {activeProgress.dueToday}
            </p>
          </button>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-5">
          <ActionItemsProgressBar
            progress={activeProgress}
            label={
              viewTab === 'mine'
                ? 'My Assigned Tasks Completion'
                : 'Overall Action Items Completion'
            }
          />
        </div>
      </section>

      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        >
          {loadError}
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-green-200 bg-green-50 text-green-700'
          }`}
        >
          {feedback.type === 'success' ? `✅ ${feedback.text}` : feedback.text}
        </div>
      )}

      {/* Admin Task Creation Form */}
      {canCreateAnyTask && showCreateForm && (
        <form
          onSubmit={handleCreateTask}
          noValidate
          className="bg-white border border-indigo-200 rounded-xl p-5 space-y-4 shadow-sm"
        >
          <div>
            <h2 className="text-base font-semibold text-gray-900">Create Action Item</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Assign a follow-up task to a member of the decision&apos;s workspace.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="new-task-decision"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Related decision <span className="text-red-500">*</span>
              </label>
              <select
                id="new-task-decision"
                value={selectedDecision ? String(selectedDecision.id) : ''}
                onChange={(e) => handleDecisionSelectionChange(e.target.value)}
                disabled={createPending}
                className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {decisionsForCreation.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title} ({d.workspaceName})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-task-title"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Task title <span className="text-red-500">*</span>
              </label>
              <input
                id="new-task-title"
                type="text"
                required
                maxLength={200}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                disabled={createPending}
                placeholder="e.g. Prepare implementation rollout checklist"
                className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="new-task-description"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Description (optional)
            </label>
            <textarea
              id="new-task-description"
              rows={2}
              maxLength={2000}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              disabled={createPending}
              placeholder="Include key details or expectations..."
              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="new-task-assignee"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Assign to
              </label>
              <select
                id="new-task-assignee"
                value={newAssignedTo}
                onChange={(e) => setNewAssignedTo(e.target.value)}
                disabled={createPending}
                className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">Unassigned</option>
                {creationAssignees.map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {member.full_name}
                    {member.user_id === currentUserId ? ' (You)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-task-priority"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Priority
              </label>
              <select
                id="new-task-priority"
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as ActionItemPriority)}
                disabled={createPending}
                className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {ACTION_ITEM_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_CONFIG[p].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-task-status"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Status
              </label>
              <select
                id="new-task-status"
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as ActionItemStatus)}
                disabled={createPending}
                className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {ACTION_ITEM_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_CONFIG[s].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-task-due"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Due date (optional)
              </label>
              <input
                id="new-task-due"
                type="date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                disabled={createPending}
                className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button type="submit" size="sm" disabled={createPending}>
              {createPending ? 'Creating…' : 'Create Action Item'}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={createPending}
              onClick={() => setShowCreateForm(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      {/* Deadline Watchlist: Overdue & Due Today + Upcoming Deadlines */}
      {activeScopeItems.length > 0 && (
        <section
          aria-labelledby="deadline-tracking-heading"
          className="grid grid-cols-1 lg:grid-cols-2 gap-4"
        >
          <h2 id="deadline-tracking-heading" className="sr-only">
            Deadline Tracking
          </h2>

          {/* Overdue & Due Today */}
          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-gray-900">
                  Overdue &amp; Due Today
                </h3>
                <Badge
                  label={`${urgentDeadlineItems.length}`}
                  color={deadlineGroups.overdueItems.length > 0 ? 'red' : 'yellow'}
                />
              </div>
              {deadlineGroups.overdueItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDeadlineFilter('overdue')}
                  className="text-xs font-medium text-red-700 hover:underline cursor-pointer"
                >
                  Filter overdue
                </button>
              )}
            </div>

            {urgentDeadlineItems.length === 0 ? (
              <p className="text-xs text-gray-500 border border-dashed border-gray-200 rounded-lg p-4 text-center">
                No overdue tasks or tasks due today.
              </p>
            ) : (
              <ul className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {urgentDeadlineItems.slice(0, 5).map((item) => {
                  const info = getActionItemDeadlineInfo(item.due_date, item.status);
                  return (
                    <li
                      key={item.id}
                      className="rounded-lg border border-gray-200 bg-gray-50/70 px-3 py-2.5 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/decisions/${item.decision_id}`}
                          className="text-xs font-semibold text-gray-900 hover:text-indigo-700 hover:underline block truncate"
                        >
                          {item.title}
                        </Link>
                        <p className="text-[11px] text-gray-500 truncate">
                          {item.workspaceName} · {item.assigneeName ?? 'Unassigned'} ·{' '}
                          {formatActionItemDueDate(item.due_date)}
                        </p>
                      </div>
                      {info.badgeLabel && (
                        <Badge label={info.badgeLabel} color={info.badgeColor} />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Upcoming Deadlines */}
          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-gray-900">
                  Upcoming Deadlines
                </h3>
                <Badge label={`${deadlineGroups.upcomingItems.length}`} color="indigo" />
              </div>
              {deadlineGroups.noDeadlineItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDeadlineFilter('no_deadline')}
                  className="text-xs text-gray-500 hover:text-indigo-700 hover:underline cursor-pointer"
                >
                  {deadlineGroups.noDeadlineItems.length} without deadline
                </button>
              )}
            </div>

            {deadlineGroups.upcomingItems.length === 0 ? (
              <p className="text-xs text-gray-500 border border-dashed border-gray-200 rounded-lg p-4 text-center">
                No upcoming scheduled deadlines.
              </p>
            ) : (
              <ul className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {deadlineGroups.upcomingItems.slice(0, 5).map((item) => {
                  const info = getActionItemDeadlineInfo(item.due_date, item.status);
                  return (
                    <li
                      key={item.id}
                      className="rounded-lg border border-gray-200 bg-gray-50/70 px-3 py-2.5 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/decisions/${item.decision_id}`}
                          className="text-xs font-semibold text-gray-900 hover:text-indigo-700 hover:underline block truncate"
                        >
                          {item.title}
                        </Link>
                        <p className="text-[11px] text-gray-500 truncate">
                          {item.workspaceName} · {item.assigneeName ?? 'Unassigned'} ·{' '}
                          {formatActionItemDueDate(item.due_date)}
                        </p>
                      </div>
                      {info.badgeLabel && (
                        <Badge label={info.badgeLabel} color={info.badgeColor} />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* Workspace Progress Overview */}
      {workspaceProgressList.length > 0 && (
        <section
          aria-labelledby="workspace-progress-overview-heading"
          className="bg-white border border-gray-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="workspace-progress-overview-heading"
                className="text-sm font-semibold text-gray-900"
              >
                Workspace Progress Overview
              </h2>
              <p className="text-xs text-gray-500">
                Action item completion across workspaces you belong to.
              </p>
            </div>
            {workspaceFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setWorkspaceFilter('all')}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
              >
                Show all workspaces
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {workspaceProgressList.map((ws) => {
              const isSelected = workspaceFilter === String(ws.workspaceId);
              return (
                <div
                  key={ws.workspaceId}
                  className={`rounded-xl border p-4 space-y-3 transition-colors ${
                    isSelected
                      ? 'border-indigo-400 bg-indigo-50/30'
                      : 'border-gray-200 bg-gray-50/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      href={`/workspaces/${ws.workspaceId}`}
                      className="text-sm font-semibold text-gray-900 hover:text-indigo-700 hover:underline truncate"
                    >
                      {ws.workspaceName}
                    </Link>
                    {ws.progress.overdue > 0 && (
                      <Badge label={`${ws.progress.overdue} overdue`} color="red" />
                    )}
                  </div>

                  <ActionItemsProgressBar
                    progress={ws.progress}
                    label="Progress"
                    compact
                  />

                  <div className="flex items-center justify-between gap-2 text-[11px] text-gray-500 pt-1">
                    <span>
                      {ws.progress.total} total · {ws.progress.remaining} remaining
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setWorkspaceFilter(isSelected ? 'all' : String(ws.workspaceId))
                      }
                      className="font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
                    >
                      {isSelected ? 'Clear filter' : 'Filter tasks →'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Tabs & Filters */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg bg-gray-100 p-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={viewTab === 'all'}
              onClick={() => setViewTab('all')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                viewTab === 'all'
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              All Action Items ({allProgress.total})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewTab === 'mine'}
              onClick={() => setViewTab('mine')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                viewTab === 'mine'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              My Tasks ({myTasks.length})
            </button>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2">
            <label htmlFor="filter-search" className="sr-only">
              Search tasks
            </label>
            <input
              id="filter-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks or decisions..."
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label htmlFor="filter-status" className="sr-only">
              Filter by status
            </label>
            <select
              id="filter-status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | ActionItemStatus)
              }
              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All statuses</option>
              {ACTION_ITEM_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_CONFIG[s].label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-deadline" className="sr-only">
              Filter by deadline
            </label>
            <select
              id="filter-deadline"
              value={deadlineFilter}
              onChange={(e) =>
                setDeadlineFilter(e.target.value as ActionItemDeadlineFilter)
              }
              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {ACTION_ITEM_DEADLINE_FILTERS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-priority" className="sr-only">
              Filter by priority
            </label>
            <select
              id="filter-priority"
              value={priorityFilter}
              onChange={(e) =>
                setPriorityFilter(e.target.value as 'all' | ActionItemPriority)
              }
              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All priorities</option>
              {ACTION_ITEM_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_CONFIG[p].label} Priority
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-assignee" className="sr-only">
              Filter by assignee
            </label>
            <select
              id="filter-assignee"
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All assignees</option>
              <option value="unassigned">Unassigned</option>
              {filterAssigneeOptions.map((member) => (
                <option key={member.user_id} value={member.user_id}>
                  {member.full_name}
                  {member.user_id === currentUserId ? ' (You)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        {workspaces.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <label
              htmlFor="filter-workspace"
              className="text-xs font-medium text-gray-500"
            >
              Workspace:
            </label>
            <select
              id="filter-workspace"
              value={workspaceFilter}
              onChange={(e) => setWorkspaceFilter(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All workspaces ({workspaces.length})</option>
              {workspaces.map((ws) => (
                <option key={ws.id} value={String(ws.id)}>
                  {ws.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Task List */}
      {filteredItems.length === 0 ? (
        <div className="bg-white border border-dashed border-gray-200 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-gray-500">
            {actionItems.length === 0
              ? 'No action items have been created yet.'
              : viewTab === 'mine' && !hasActiveFilters
                ? 'You do not have any assigned action items yet.'
                : 'No action items match your current filters.'}
          </p>
          {hasActiveFilters && (
            <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
              Clear Filters
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => (
            <ActionItemCard
              key={item.id}
              item={item}
              assignees={assigneesByWorkspace[item.workspace_id] ?? []}
              currentUserId={currentUserId}
              showDecisionContext={true}
              onFeedback={setFeedback}
            />
          ))}
        </div>
      )}
    </div>
  );
}
