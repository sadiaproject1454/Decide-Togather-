'use client';

import { useMemo, useState, useTransition } from 'react';
import { createActionItemAction } from '@/app/actions/action-items';
import ActionItemCard from '@/app/components/ActionItemCard';
import Button from '@/app/components/Button';
import {
  ACTION_ITEM_PRIORITIES,
  ACTION_ITEM_STATUSES,
  isActionItemOverdue,
  PRIORITY_CONFIG,
  STATUS_CONFIG,
  validateActionItemInputs,
} from '@/app/lib/action-items';
import type {
  ActionItem,
  ActionItemAssigneeOption,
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
}

export default function TasksDashboardClient({
  currentUserId,
  actionItems,
  loadError,
  workspaces,
  decisionsForCreation,
  assigneesByWorkspace,
}: TasksDashboardClientProps) {
  const [viewTab, setViewTab] = useState<'all' | 'mine'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ActionItemStatus>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | ActionItemPriority>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [workspaceFilter, setWorkspaceFilter] = useState<string>('all');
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

  // Unique assignee filter options across user's workspaces (deduped by user_id)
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

  const summary = useMemo(() => {
    let myCount = 0;
    let inProgressCount = 0;
    let completedCount = 0;
    let overdueCount = 0;

    for (const item of actionItems) {
      if (item.assigned_to === currentUserId) myCount += 1;
      if (item.status === 'in_progress') inProgressCount += 1;
      if (item.status === 'completed') completedCount += 1;
      if (isActionItemOverdue(item.due_date, item.status)) overdueCount += 1;
    }

    return {
      total: actionItems.length,
      myCount,
      inProgressCount,
      completedCount,
      overdueCount,
    };
  }, [actionItems, currentUserId]);

  const filteredItems = useMemo(() => {
    const normalizedSearch = searchQuery.trim().toLowerCase();

    return actionItems.filter((item) => {
      if (viewTab === 'mine' && item.assigned_to !== currentUserId) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && item.priority !== priorityFilter) return false;
      if (workspaceFilter !== 'all' && String(item.workspace_id) !== workspaceFilter) {
        return false;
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
        const hay = `${item.title} ${item.description} ${item.decisionTitle} ${item.workspaceName}`.toLowerCase();
        if (!hay.includes(normalizedSearch)) return false;
      }
      return true;
    });
  }, [
    actionItems,
    assigneeFilter,
    currentUserId,
    priorityFilter,
    searchQuery,
    statusFilter,
    viewTab,
    workspaceFilter,
  ]);

  const hasActiveFilters =
    statusFilter !== 'all' ||
    priorityFilter !== 'all' ||
    assigneeFilter !== 'all' ||
    workspaceFilter !== 'all' ||
    searchQuery.trim().length > 0;

  function resetFilters() {
    setStatusFilter('all');
    setPriorityFilter('all');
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
          <h1 className="text-2xl font-bold text-gray-900">Action Items &amp; Tasks</h1>
          <p className="text-sm text-gray-500 mt-1">
            Track follow-up tasks linked to decisions across your workspaces.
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

      {/* Summary Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <p className="text-xs text-gray-500">Total Tasks</p>
          <p className="text-xl font-bold text-gray-900 mt-1">{summary.total}</p>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <p className="text-xs text-gray-500">My Tasks</p>
          <p className="text-xl font-bold text-indigo-700 mt-1">{summary.myCount}</p>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <p className="text-xs text-gray-500">In Progress</p>
          <p className="text-xl font-bold text-gray-900 mt-1">{summary.inProgressCount}</p>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <p className="text-xs text-gray-500">Completed</p>
          <p className="text-xl font-bold text-green-700 mt-1">{summary.completedCount}</p>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-4 col-span-2 sm:col-span-1">
          <p className="text-xs text-gray-500">Overdue</p>
          <p
            className={`text-xl font-bold mt-1 ${
              summary.overdueCount > 0 ? 'text-red-600' : 'text-gray-900'
            }`}
          >
            {summary.overdueCount}
          </p>
        </div>
      </div>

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
              All Action Items ({summary.total})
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
              My Tasks ({summary.myCount})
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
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
