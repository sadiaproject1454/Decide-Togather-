'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import {
  deleteActionItemAction,
  updateActionItemAction,
  updateActionItemStatusAction,
} from '@/app/actions/action-items';
import { Badge } from '@/app/components/Badge';
import Button from '@/app/components/Button';
import {
  ACTION_ITEM_PRIORITIES,
  ACTION_ITEM_STATUSES,
  formatActionItemDateInput,
  formatActionItemDueDate,
  getActionItemDeadlineInfo,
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

interface ActionItemCardProps {
  item: ActionItem;
  assignees: ActionItemAssigneeOption[];
  currentUserId: string;
  showDecisionContext?: boolean;
  onFeedback?: (feedback: { type: 'success' | 'error'; text: string }) => void;
}

export default function ActionItemCard({
  item,
  assignees,
  currentUserId,
  showDecisionContext = false,
  onFeedback,
}: ActionItemCardProps) {
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [localError, setLocalError] = useState('');

  const [editTitle, setEditTitle] = useState(item.title);
  const [editDescription, setEditDescription] = useState(item.description);
  const [editPriority, setEditPriority] = useState<ActionItemPriority>(item.priority);
  const [editStatus, setEditStatus] = useState<ActionItemStatus>(item.status);
  const [editDueDate, setEditDueDate] = useState(formatActionItemDateInput(item.due_date));
  const [editAssignedTo, setEditAssignedTo] = useState(item.assigned_to ?? '');

  const [statusPending, startStatusTransition] = useTransition();
  const [editPending, startEditTransition] = useTransition();
  const [deletePending, startDeleteTransition] = useTransition();

  const priorityMeta = PRIORITY_CONFIG[item.priority];
  const statusMeta = STATUS_CONFIG[item.status];
  const deadlineInfo = getActionItemDeadlineInfo(item.due_date, item.status);
  const overdue = deadlineInfo.state === 'overdue';
  const isDueToday = deadlineInfo.state === 'due_today';
  const isAssignedToMe = item.assigned_to === currentUserId;

  function openEditForm() {
    setLocalError('');
    setConfirmingDelete(false);
    setEditTitle(item.title);
    setEditDescription(item.description);
    setEditPriority(item.priority);
    setEditStatus(item.status);
    setEditDueDate(formatActionItemDateInput(item.due_date));
    setEditAssignedTo(item.assigned_to ?? '');
    setEditing(true);
  }

  function handleQuickStatusChange(nextStatus: ActionItemStatus) {
    if (nextStatus === item.status || statusPending) return;
    setLocalError('');
    const formData = new FormData();
    formData.set('actionItemId', String(item.id));
    formData.set('status', nextStatus);

    startStatusTransition(async () => {
      const result = await updateActionItemStatusAction(undefined, formData);
      if (result.error) {
        setLocalError(result.error);
        onFeedback?.({ type: 'error', text: result.error });
      } else if (result.success) {
        onFeedback?.({ type: 'success', text: result.success });
      }
    });
  }

  function handleSaveEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (editPending) return;

    const validated = validateActionItemInputs({
      titleRaw: editTitle,
      descriptionRaw: editDescription,
      priorityRaw: editPriority,
      statusRaw: editStatus,
      dueDateRaw: editDueDate,
      assignedToRaw: editAssignedTo,
    });

    if ('error' in validated) {
      setLocalError(validated.error);
      return;
    }

    setLocalError('');
    const formData = new FormData();
    formData.set('actionItemId', String(item.id));
    formData.set('title', validated.title);
    formData.set('description', validated.description);
    formData.set('priority', validated.priority);
    formData.set('status', validated.status);
    formData.set('dueDate', editDueDate);
    formData.set('assignedTo', editAssignedTo);

    startEditTransition(async () => {
      const result = await updateActionItemAction(undefined, formData);
      if (result.error) {
        setLocalError(result.error);
        onFeedback?.({ type: 'error', text: result.error });
      } else {
        setEditing(false);
        if (result.success) {
          onFeedback?.({ type: 'success', text: result.success });
        }
      }
    });
  }

  function handleConfirmDelete() {
    if (deletePending) return;
    setLocalError('');
    const formData = new FormData();
    formData.set('actionItemId', String(item.id));

    startDeleteTransition(async () => {
      const result = await deleteActionItemAction(undefined, formData);
      if (result.error) {
        setLocalError(result.error);
        onFeedback?.({ type: 'error', text: result.error });
      } else if (result.success) {
        setConfirmingDelete(false);
        onFeedback?.({ type: 'success', text: result.success });
      }
    });
  }

  // Keep a former member selectable as current value if they left the workspace
  const assigneeNotInList =
    editAssignedTo.length > 0 && !assignees.some((a) => a.user_id === editAssignedTo);

  if (editing && item.canEditDetails) {
    return (
      <form
        onSubmit={handleSaveEdit}
        noValidate
        className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-indigo-950 uppercase tracking-wide">
            Edit Action Item
          </h4>
          <button
            type="button"
            disabled={editPending}
            onClick={() => {
              setEditing(false);
              setLocalError('');
            }}
            className="text-xs text-gray-500 hover:text-gray-700 cursor-pointer"
          >
            Cancel
          </button>
        </div>

        {localError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {localError}
          </div>
        )}

        <div>
          <label
            htmlFor={`edit-task-title-${item.id}`}
            className="block text-xs font-medium text-gray-700 mb-1"
          >
            Title <span className="text-red-500">*</span>
          </label>
          <input
            id={`edit-task-title-${item.id}`}
            type="text"
            required
            maxLength={200}
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            disabled={editPending}
            className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div>
          <label
            htmlFor={`edit-task-desc-${item.id}`}
            className="block text-xs font-medium text-gray-700 mb-1"
          >
            Description
          </label>
          <textarea
            id={`edit-task-desc-${item.id}`}
            rows={2}
            maxLength={2000}
            value={editDescription}
            onChange={(e) => setEditDescription(e.target.value)}
            disabled={editPending}
            className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label
              htmlFor={`edit-task-assignee-${item.id}`}
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Assignee
            </label>
            <select
              id={`edit-task-assignee-${item.id}`}
              value={editAssignedTo}
              onChange={(e) => setEditAssignedTo(e.target.value)}
              disabled={editPending}
              className="w-full px-2.5 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">Unassigned</option>
              {assigneeNotInList && (
                <option value={editAssignedTo}>
                  {item.assigneeName ?? 'Current Assignee'}
                </option>
              )}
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
              htmlFor={`edit-task-priority-${item.id}`}
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Priority
            </label>
            <select
              id={`edit-task-priority-${item.id}`}
              value={editPriority}
              onChange={(e) => setEditPriority(e.target.value as ActionItemPriority)}
              disabled={editPending}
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
              htmlFor={`edit-task-status-${item.id}`}
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Status
            </label>
            <select
              id={`edit-task-status-${item.id}`}
              value={editStatus}
              onChange={(e) => setEditStatus(e.target.value as ActionItemStatus)}
              disabled={editPending}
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
              htmlFor={`edit-task-due-${item.id}`}
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Due date
            </label>
            <input
              id={`edit-task-due-${item.id}`}
              type="date"
              value={editDueDate}
              onChange={(e) => setEditDueDate(e.target.value)}
              disabled={editPending}
              className="w-full px-2.5 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button type="submit" size="sm" disabled={editPending}>
            {editPending ? 'Saving…' : 'Save Action Item'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={editPending}
            onClick={() => {
              setEditing(false);
              setLocalError('');
            }}
          >
            Cancel
          </Button>
        </div>
      </form>
    );
  }

  return (
    <article
      className={`rounded-xl border p-4 transition-colors ${
        item.status === 'completed'
          ? 'border-gray-200 bg-gray-50/70'
          : overdue
            ? 'border-red-200 bg-red-50/20'
            : isDueToday
              ? 'border-amber-200 bg-amber-50/20'
              : 'border-gray-200 bg-white'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              className={`text-sm font-semibold break-words ${
                item.status === 'completed'
                  ? 'text-gray-600 line-through'
                  : 'text-gray-900'
              }`}
            >
              {item.title}
            </h3>
            <Badge label={statusMeta.label} color={statusMeta.color} />
            <Badge label={`${priorityMeta.label} Priority`} color={priorityMeta.color} />
            {deadlineInfo.badgeLabel && (
              <Badge label={deadlineInfo.badgeLabel} color={deadlineInfo.badgeColor} />
            )}
            {isAssignedToMe && <Badge label="Assigned to you" color="purple" />}
          </div>

          {item.description && (
            <p className="text-xs text-gray-600 leading-relaxed whitespace-pre-line break-words">
              {item.description}
            </p>
          )}

          {showDecisionContext && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 pt-0.5">
              <span>
                Decision:{' '}
                <Link
                  href={`/decisions/${item.decision_id}`}
                  className="font-medium text-indigo-600 hover:text-indigo-700 hover:underline"
                >
                  {item.decisionTitle}
                </Link>
              </span>
              <span className="text-gray-300">·</span>
              <span>
                Workspace:{' '}
                <Link
                  href={`/workspaces/${item.workspace_id}`}
                  className="font-medium text-gray-700 hover:text-indigo-600 hover:underline"
                >
                  {item.workspaceName}
                </Link>
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500 pt-1">
            <span>
              👤 Assignee:{' '}
              <strong className="font-medium text-gray-800">
                {item.assigneeName ?? 'Unassigned'}
              </strong>
            </span>
            <span
              className={
                overdue
                  ? 'text-red-700 font-medium'
                  : isDueToday
                    ? 'text-amber-700 font-medium'
                    : ''
              }
            >
              📅 Due: {formatActionItemDueDate(item.due_date)}
            </span>
            <span>Created by {item.creatorName}</span>
            <span>
              Updated{' '}
              {new Date(item.updated_at).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
              })}
            </span>
          </div>
        </div>

        {(item.canUpdateStatus || item.canEditDetails || item.canDelete) && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {item.canUpdateStatus && (
              <div className="flex items-center gap-1.5">
                <label htmlFor={`task-status-${item.id}`} className="sr-only">
                  Task status
                </label>
                <select
                  id={`task-status-${item.id}`}
                  value={item.status}
                  disabled={statusPending || deletePending}
                  onChange={(e) =>
                    handleQuickStatusChange(e.target.value as ActionItemStatus)
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
                >
                  {ACTION_ITEM_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_CONFIG[s].label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {item.canEditDetails && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={statusPending || deletePending}
                onClick={openEditForm}
              >
                Edit
              </Button>
            )}

            {item.canDelete && !confirmingDelete && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={statusPending || deletePending}
                onClick={() => setConfirmingDelete(true)}
                className="text-red-600 hover:bg-red-50 hover:text-red-700"
              >
                Delete
              </Button>
            )}
          </div>
        )}
      </div>

      {localError && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
        >
          {localError}
        </div>
      )}

      {confirmingDelete && item.canDelete && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-red-800">
            Delete action item &ldquo;{item.title}&rdquo;? This cannot be undone.
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={deletePending}
              onClick={handleConfirmDelete}
            >
              {deletePending ? 'Deleting…' : 'Confirm Delete'}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={deletePending}
              onClick={() => setConfirmingDelete(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </article>
  );
}
