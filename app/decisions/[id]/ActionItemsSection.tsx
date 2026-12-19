'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { createActionItemAction } from '@/app/actions/action-items';
import ActionItemCard from '@/app/components/ActionItemCard';
import ActionItemsProgressBar from '@/app/components/ActionItemsProgressBar';
import { Badge } from '@/app/components/Badge';
import Button from '@/app/components/Button';
import {
  ACTION_ITEM_PRIORITIES,
  ACTION_ITEM_STATUSES,
  computeActionItemsProgress,
  PRIORITY_CONFIG,
  STATUS_CONFIG,
  validateActionItemInputs,
} from '@/app/lib/action-items';
import type {
  ActionItem,
  ActionItemAssigneeOption,
  ActionItemPriority,
  ActionItemStatus,
} from '@/app/lib/types';

interface ActionItemsSectionProps {
  decisionId: number;
  currentUserId: string;
  isWorkspaceAdmin: boolean;
  actionItems: ActionItem[];
  loadError: string | null;
  assignees: ActionItemAssigneeOption[];
}

export default function ActionItemsSection({
  decisionId,
  currentUserId,
  isWorkspaceAdmin,
  actionItems,
  loadError,
  assignees,
}: ActionItemsSectionProps) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<ActionItemPriority>('medium');
  const [status, setStatus] = useState<ActionItemStatus>('todo');
  const [dueDate, setDueDate] = useState('');
  const [assignedTo, setAssignedTo] = useState('');

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [createPending, startCreateTransition] = useTransition();

  const progress = computeActionItemsProgress(actionItems);
  const completedCount = progress.completed;

  function resetCreateForm() {
    setTitle('');
    setDescription('');
    setPriority('medium');
    setStatus('todo');
    setDueDate('');
    setAssignedTo('');
  }

  function handleCreateSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (createPending) return;

    const validated = validateActionItemInputs({
      titleRaw: title,
      descriptionRaw: description,
      priorityRaw: priority,
      statusRaw: status,
      dueDateRaw: dueDate,
      assignedToRaw: assignedTo,
    });

    if ('error' in validated) {
      setFeedback({ type: 'error', text: validated.error });
      return;
    }

    setFeedback(null);
    const formData = new FormData();
    formData.set('decisionId', String(decisionId));
    formData.set('title', validated.title);
    formData.set('description', validated.description);
    formData.set('priority', validated.priority);
    formData.set('status', validated.status);
    formData.set('dueDate', dueDate);
    formData.set('assignedTo', assignedTo);

    startCreateTransition(async () => {
      const result = await createActionItemAction(undefined, formData);
      if (result.error) {
        setFeedback({ type: 'error', text: result.error });
      } else {
        resetCreateForm();
        setShowCreateForm(false);
        setFeedback({
          type: 'success',
          text: result.success ?? 'Action item added.',
        });
      }
    });
  }

  return (
    <section
      aria-labelledby="decision-action-items-heading"
      className="bg-white border border-gray-200 rounded-xl p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="decision-action-items-heading" className="font-semibold text-gray-900">
            Action Items ({actionItems.length})
          </h2>
          {actionItems.length > 0 && (
            <Badge
              label={`${completedCount}/${actionItems.length} completed`}
              color={completedCount === actionItems.length ? 'green' : 'gray'}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/tasks"
            className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
          >
            Task Dashboard →
          </Link>
          {isWorkspaceAdmin && (
            <Button
              type="button"
              variant={showCreateForm ? 'outline' : 'secondary'}
              size="sm"
              onClick={() => {
                setFeedback(null);
                setShowCreateForm((prev) => !prev);
              }}
            >
              {showCreateForm ? 'Close Form' : '+ Add Action Item'}
            </Button>
          )}
        </div>
      </div>

      {!isWorkspaceAdmin && (
        <p className="text-xs text-gray-500">
          Workspace owners and admins create and assign action items. If a task is assigned
          to you, you can update its status directly below.
        </p>
      )}

      {loadError && (
        <div
          role="alert"
          className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800"
        >
          {loadError}
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-lg border px-3.5 py-2.5 text-xs ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-green-200 bg-green-50 text-green-700'
          }`}
        >
          {feedback.type === 'success' ? `✅ ${feedback.text}` : feedback.text}
        </div>
      )}

      {isWorkspaceAdmin && showCreateForm && (
        <form
          onSubmit={handleCreateSubmit}
          noValidate
          className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3.5"
        >
          <h3 className="text-xs font-semibold text-indigo-950 uppercase tracking-wide">
            New Action Item for This Decision
          </h3>

          <div>
            <label
              htmlFor="decision-task-title"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Title <span className="text-red-500">*</span>
            </label>
            <input
              id="decision-task-title"
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={createPending}
              placeholder="e.g. Confirm vendor pricing quote before Friday"
              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label
              htmlFor="decision-task-desc"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Description (optional)
            </label>
            <textarea
              id="decision-task-desc"
              rows={2}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={createPending}
              placeholder="Add follow-up context or acceptance details..."
              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="decision-task-assignee"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Assign to
              </label>
              <select
                id="decision-task-assignee"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                disabled={createPending}
                className="w-full px-2.5 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">Unassigned</option>
                {assignees.map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {member.full_name}
                    {member.user_id === currentUserId ? ' (You)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="decision-task-priority"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Priority
              </label>
              <select
                id="decision-task-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as ActionItemPriority)}
                disabled={createPending}
                className="w-full px-2.5 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                htmlFor="decision-task-status"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Initial Status
              </label>
              <select
                id="decision-task-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ActionItemStatus)}
                disabled={createPending}
                className="w-full px-2.5 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                htmlFor="decision-task-due"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Due date (optional)
              </label>
              <input
                id="decision-task-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                disabled={createPending}
                className="w-full px-2.5 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
              onClick={() => {
                resetCreateForm();
                setShowCreateForm(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      {actionItems.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="bg-white border border-gray-200 rounded-lg px-3 py-2">
              <p className="text-[11px] text-gray-500">Total Tasks</p>
              <p className="text-sm font-bold text-gray-900">{progress.total}</p>
            </div>
            <div className="bg-white border border-gray-200 rounded-lg px-3 py-2">
              <p className="text-[11px] text-gray-500">Completed</p>
              <p className="text-sm font-bold text-emerald-700">{progress.completed}</p>
            </div>
            <div className="bg-white border border-gray-200 rounded-lg px-3 py-2">
              <p className="text-[11px] text-gray-500">Pending</p>
              <p className="text-sm font-bold text-indigo-700">{progress.remaining}</p>
            </div>
            <div className="bg-white border border-gray-200 rounded-lg px-3 py-2">
              <p className="text-[11px] text-gray-500">Overdue</p>
              <p
                className={`text-sm font-bold ${
                  progress.overdue > 0 ? 'text-red-600' : 'text-gray-900'
                }`}
              >
                {progress.overdue}
              </p>
            </div>
          </div>

          <ActionItemsProgressBar
            progress={progress}
            label="Decision Task Progress"
          />
        </div>
      )}

      {actionItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-200 p-6 text-center text-xs text-gray-500">
          No action items linked to this decision yet.
        </div>
      ) : (
        <div className="space-y-3">
          {actionItems.map((item) => (
            <ActionItemCard
              key={item.id}
              item={item}
              assignees={assignees}
              currentUserId={currentUserId}
              showDecisionContext={false}
              onFeedback={setFeedback}
            />
          ))}
        </div>
      )}
    </section>
  );
}
