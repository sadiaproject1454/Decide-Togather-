'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import ActionItemsProgressBar from '@/app/components/ActionItemsProgressBar';
import { Badge, StatusBadge } from '@/app/components/Badge';
import Button from '@/app/components/Button';
import {
  computeActionItemsProgress,
  formatActionItemDueDate,
  STATUS_CONFIG,
} from '@/app/lib/action-items';
import {
  ACTIVITY_CATEGORY_FILTERS,
  ACTIVITY_TYPE_META,
  computeMemberActivitySummaries,
  filterAndSortDecisionActivities,
  formatActivityTimestamp,
} from '@/app/lib/decision-history';
import { computeDecisionResults } from '@/app/lib/decision-results';
import type {
  ActionItem,
  DecisionActivityCategory,
  DecisionActivityItem,
  DecisionFinalizationItem,
  DecisionItem,
} from '@/app/lib/types';

interface DecisionHistoryClientProps {
  decision: DecisionItem;
  workspaceName: string;
  creatorName: string;
  activeFinalization: DecisionFinalizationItem | null;
  finalizationHistory: DecisionFinalizationItem[];
  finalizationLoadError: string | null;
  evidenceCount: number;
  optionPointsCount: number;
  actionItems: ActionItem[];
  actionItemsLoadError: string | null;
  activities: DecisionActivityItem[];
  activitiesLoadError: string | null;
}

export default function DecisionHistoryClient({
  decision,
  workspaceName,
  creatorName,
  activeFinalization,
  finalizationHistory,
  finalizationLoadError,
  evidenceCount,
  optionPointsCount,
  actionItems,
  actionItemsLoadError,
  activities,
  activitiesLoadError,
}: DecisionHistoryClientProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | DecisionActivityCategory>('all');
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  const pastFinalizations = useMemo(
    () => finalizationHistory.filter((item) => !item.is_active),
    [finalizationHistory]
  );

  const isFormallyFinalized =
    decision.status === 'closed' && Boolean(activeFinalization);
  const isReopened =
    decision.status !== 'closed' && !activeFinalization && pastFinalizations.length > 0;

  const votingResults = useMemo(
    () => computeDecisionResults(decision.options, decision.status),
    [decision.options, decision.status]
  );

  const actionItemsProgress = useMemo(
    () => computeActionItemsProgress(actionItems),
    [actionItems]
  );

  const memberSummaries = useMemo(
    () => computeMemberActivitySummaries(activities),
    [activities]
  );

  const filteredActivities = useMemo(
    () =>
      filterAndSortDecisionActivities(activities, {
        category: categoryFilter,
        memberKey: memberFilter,
        fromDate,
        toDate,
        sortOrder,
      }),
    [activities, categoryFilter, fromDate, memberFilter, sortOrder, toDate]
  );

  const hasActiveFilters =
    categoryFilter !== 'all' ||
    memberFilter !== 'all' ||
    fromDate.trim().length > 0 ||
    toDate.trim().length > 0;

  function resetFilters() {
    setCategoryFilter('all');
    setMemberFilter('all');
    setFromDate('');
    setToDate('');
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-5xl mx-auto space-y-6">
      {/* Breadcrumb */}
      <nav className="flex flex-wrap items-center gap-2 text-sm text-gray-400">
        <Link href="/dashboard" className="hover:text-gray-600">
          Dashboard
        </Link>
        <span>/</span>
        <Link href="/workspaces" className="hover:text-gray-600">
          Workspaces
        </Link>
        <span>/</span>
        <Link href={`/workspaces/${decision.workspace_id}`} className="hover:text-gray-600">
          {workspaceName}
        </Link>
        <span>/</span>
        <Link
          href={`/decisions/${decision.id}`}
          className="hover:text-gray-600 truncate max-w-xs"
        >
          {decision.title}
        </Link>
        <span>/</span>
        <span className="text-gray-700 font-medium">History &amp; Review</span>
      </nav>

      {/* Header: Current Decision State vs Historical Review */}
      <header className="bg-white border border-gray-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
                Decision History &amp; Review
              </span>
              {isFormallyFinalized ? (
                <Badge label="Current State: Finalized" color="purple" />
              ) : (
                <>
                  <StatusBadge status={decision.status} />
                  {isReopened && <Badge label="Currently Reopened" color="yellow" />}
                </>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 break-words">
              {decision.title}
            </h1>
            <p className="text-xs text-gray-500">
              Audit timeline, finalization rounds, aggregate voting outcome, and linked task progress.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button href={`/decisions/${decision.id}`} variant="secondary" size="sm">
              ← Back to Decision
            </Button>
            <Button
              href={`/tasks?workspace=${decision.workspace_id}`}
              variant="outline"
              size="sm"
            >
              Workspace Tasks
            </Button>
          </div>
        </div>

        {/* Milestones Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-gray-100 text-xs">
          <div className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-2.5">
            <p className="text-[11px] text-gray-500">Created</p>
            <p className="font-semibold text-gray-900 mt-0.5 truncate">{creatorName}</p>
            <p className="text-[11px] text-gray-400">
              {new Date(decision.created_at).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </p>
          </div>

          <div className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-2.5">
            <p className="text-[11px] text-gray-500">Finalization Rounds</p>
            <p className="font-semibold text-gray-900 mt-0.5">
              {finalizationHistory.length} recorded
            </p>
            <p className="text-[11px] text-gray-400">
              {pastFinalizations.length} reopened · {activeFinalization ? '1 active' : '0 active'}
            </p>
          </div>

          <div className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-2.5">
            <p className="text-[11px] text-gray-500">Supporting Input</p>
            <p className="font-semibold text-gray-900 mt-0.5">
              {evidenceCount} evidence · {optionPointsCount} pros/cons
            </p>
            <p className="text-[11px] text-gray-400">
              {decision.options.length} options · {votingResults.totalVotes} total votes
            </p>
          </div>

          <div className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-2.5">
            <p className="text-[11px] text-gray-500">Timeline Events</p>
            <p className="font-semibold text-gray-900 mt-0.5">
              {activities.length} logged
            </p>
            <p className="text-[11px] text-gray-400">
              {memberSummaries.length} active contributor{memberSummaries.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>
      </header>

      {/* Final Decision Summary & Preserved Reopen History */}
      <section aria-labelledby="review-finalization-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="review-finalization-heading" className="text-base font-semibold text-gray-900">
            Finalization &amp; Reopening Records
          </h2>
          <span className="text-xs text-gray-500">
            Preserved in database history
          </span>
        </div>

        {finalizationLoadError && (
          <div
            role="alert"
            className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800"
          >
            {finalizationLoadError}
          </div>
        )}

        {activeFinalization ? (
          <div className="bg-purple-50/70 border border-purple-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span aria-hidden="true">🏁</span>
                <h3 className="text-sm font-bold text-purple-950">
                  Active Final Decision (Current State)
                </h3>
              </div>
              <Badge label="Finalized" color="purple" />
            </div>
            <div className="bg-white border border-purple-200 rounded-lg px-4 py-2.5">
              <p className="text-[11px] uppercase tracking-wide font-semibold text-purple-600">
                Selected Winning Option
              </p>
              <p className="text-sm font-bold text-gray-900 break-words">
                {activeFinalization.selected_option_label}
              </p>
            </div>
            <p className="text-sm text-gray-800 whitespace-pre-line break-words">
              {activeFinalization.explanation}
            </p>
            <p className="text-xs text-purple-900">
              Finalized by <strong>{activeFinalization.finalizedByName}</strong> on{' '}
              {formatActivityTimestamp(activeFinalization.finalized_at)}
            </p>
          </div>
        ) : (
          <div className="bg-white border border-dashed border-gray-200 rounded-xl p-4 text-xs text-gray-500">
            No active finalization right now. Current decision status is{' '}
            <strong className="text-gray-800 uppercase">{decision.status}</strong>.
          </div>
        )}

        {pastFinalizations.length > 0 && (
          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-gray-900">
                Historical Finalization Rounds ({pastFinalizations.length})
              </h3>
              <Badge label="Historical Archive" color="yellow" />
            </div>
            <ul className="space-y-3">
              {pastFinalizations.map((entry) => (
                <li
                  key={entry.id}
                  className="rounded-lg border border-gray-200 bg-gray-50 p-4 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-gray-900">
                      Previous Outcome: {entry.selected_option_label}
                    </span>
                    <Badge label="Reopened" color="yellow" />
                  </div>
                  <p className="text-gray-700 leading-relaxed whitespace-pre-line break-words">
                    {entry.explanation}
                  </p>
                  <div className="text-[11px] text-gray-500">
                    Finalized by {entry.finalizedByName} on{' '}
                    {formatActivityTimestamp(entry.finalized_at)}
                  </div>
                  {entry.reopened_at && (
                    <div className="rounded bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900 space-y-0.5">
                      <div>
                        Reopened by{' '}
                        <strong>{entry.reopenedByName ?? 'Workspace Admin'}</strong> on{' '}
                        {formatActivityTimestamp(entry.reopened_at)}
                      </div>
                      {entry.reopen_reason && (
                        <div className="break-words">
                          <span className="font-semibold">Reason:</span> {entry.reopen_reason}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Voting Summary & Action Items Progress Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Aggregate Voting Summary */}
        <section
          aria-labelledby="review-voting-summary-heading"
          className="bg-white border border-gray-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="review-voting-summary-heading"
              className="text-sm font-semibold text-gray-900"
            >
              {votingResults.isClosed ? 'Final Voting Summary' : 'Current Voting Summary'}
            </h2>
            <Badge
              label={`${votingResults.totalVotes} vote${votingResults.totalVotes === 1 ? '' : 's'}`}
              color={votingResults.isClosed ? 'gray' : 'indigo'}
            />
          </div>

          {votingResults.options.length === 0 ? (
            <p className="text-xs text-gray-500">No options defined on this decision.</p>
          ) : (
            <ul className="space-y-3">
              {votingResults.options.map((opt) => (
                <li key={opt.optionId} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-gray-800 truncate">{opt.label}</span>
                    <span className="text-gray-600 shrink-0">
                      {opt.votes} ({opt.percentage}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-gray-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        activeFinalization?.selected_option_id === opt.optionId
                          ? 'bg-purple-600'
                          : opt.isLeader
                            ? 'bg-indigo-600'
                            : opt.isTiedLeader
                              ? 'bg-amber-500'
                              : 'bg-indigo-300'
                      }`}
                      style={{ width: `${opt.percentage}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}

          <p className="text-[11px] text-gray-400 pt-2 border-t border-gray-100">
            Aggregate vote totals include preserved historical votes. Individual ballots remain
            private under Secret Ballot RLS.
          </p>
        </section>

        {/* Action Items Progress */}
        <section
          aria-labelledby="review-action-items-heading"
          className="bg-white border border-gray-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="review-action-items-heading"
              className="text-sm font-semibold text-gray-900"
            >
              Related Action Items ({actionItemsProgress.total})
            </h2>
            <Link
              href={`/tasks?workspace=${decision.workspace_id}`}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              Open Task Dashboard →
            </Link>
          </div>

          {actionItemsLoadError ? (
            <div
              role="alert"
              className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
            >
              {actionItemsLoadError}
            </div>
          ) : actionItems.length === 0 ? (
            <p className="text-xs text-gray-500 border border-dashed border-gray-200 rounded-lg p-4 text-center">
              No action items have been created from this decision yet.
            </p>
          ) : (
            <>
              <ActionItemsProgressBar
                progress={actionItemsProgress}
                label="Execution Progress"
              />
              <ul className="space-y-2 max-h-48 overflow-y-auto pr-1 pt-1">
                {actionItems.map((task) => (
                  <li
                    key={task.id}
                    className="rounded-lg border border-gray-200 bg-gray-50/70 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-gray-900 truncate">{task.title}</p>
                      <p className="text-[11px] text-gray-500 truncate">
                        {task.assigneeName ?? 'Unassigned'} ·{' '}
                        {formatActionItemDueDate(task.due_date)}
                      </p>
                    </div>
                    <Badge
                      label={STATUS_CONFIG[task.status].label}
                      color={STATUS_CONFIG[task.status].color}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      {/* Member Activity Summary */}
      {memberSummaries.length > 0 && (
        <section
          aria-labelledby="review-member-activity-heading"
          className="bg-white border border-gray-200 rounded-xl p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="review-member-activity-heading"
              className="text-sm font-semibold text-gray-900"
            >
              Member Activity Summary
            </h2>
            <span className="text-xs text-gray-400">
              Click a contributor to filter timeline events
            </span>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {memberSummaries.map((member) => {
              const isSelected = memberFilter === member.actorKey;
              return (
                <button
                  key={member.actorKey}
                  type="button"
                  onClick={() =>
                    setMemberFilter(isSelected ? 'all' : member.actorKey)
                  }
                  className={`text-left rounded-lg border px-3 py-2 text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-indigo-400 bg-indigo-50 text-indigo-900'
                      : 'border-gray-200 bg-gray-50/70 hover:border-indigo-300 text-gray-800'
                  }`}
                >
                  <div className="font-semibold">{member.actorName}</div>
                  <div className="text-[11px] text-gray-500">
                    {member.eventCount} event{member.eventCount === 1 ? '' : 's'} · Last{' '}
                    {new Date(member.latestAt).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Chronological Activity Timeline & Filters */}
      <section
        aria-labelledby="timeline-heading"
        className="bg-white border border-gray-200 rounded-xl p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="timeline-heading" className="text-base font-semibold text-gray-900">
              Chronological Activity Timeline ({filteredActivities.length})
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Immutable server-recorded audit log for this decision.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
              >
                Reset filters
              </button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
            >
              {sortOrder === 'desc' ? '↓ Newest First' : '↑ Oldest First'}
            </Button>
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pb-4 border-b border-gray-100">
          <div>
            <label
              htmlFor="history-filter-type"
              className="block text-[11px] font-medium text-gray-500 mb-1"
            >
              Activity type
            </label>
            <select
              id="history-filter-type"
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as 'all' | DecisionActivityCategory)
              }
              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {ACTIVITY_CATEGORY_FILTERS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="history-filter-member"
              className="block text-[11px] font-medium text-gray-500 mb-1"
            >
              Member
            </label>
            <select
              id="history-filter-member"
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All members</option>
              {memberSummaries.map((m) => (
                <option key={m.actorKey} value={m.actorKey}>
                  {m.actorName} ({m.eventCount})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="history-filter-from"
              className="block text-[11px] font-medium text-gray-500 mb-1"
            >
              From date
            </label>
            <input
              id="history-filter-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label
              htmlFor="history-filter-to"
              className="block text-[11px] font-medium text-gray-500 mb-1"
            >
              To date
            </label>
            <input
              id="history-filter-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {activitiesLoadError && (
          <div
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800"
          >
            {activitiesLoadError}
          </div>
        )}

        {filteredActivities.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 p-8 text-center space-y-2">
            <p className="text-sm text-gray-500">
              {activities.length === 0
                ? 'No timeline activities recorded for this decision yet.'
                : 'No activity events match the selected filters.'}
            </p>
            {hasActiveFilters && (
              <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                Clear Filters
              </Button>
            )}
          </div>
        ) : (
          <ol className="relative border-l border-gray-200 ml-3 space-y-5 pl-6">
            {filteredActivities.map((item) => {
              const meta = ACTIVITY_TYPE_META[item.activity_type];
              const isBackfilled = Boolean(item.metadata.backfilled);

              return (
                <li key={item.id} className="relative">
                  <span
                    aria-hidden="true"
                    className="absolute -left-[35px] top-1 w-5 h-5 rounded-full bg-white border border-gray-300 flex items-center justify-center text-[11px]"
                  >
                    {meta.icon}
                  </span>

                  <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-3.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge label={meta.label} color={meta.color} />
                        <span className="text-xs font-semibold text-gray-900">
                          {item.actorName}
                        </span>
                        {isBackfilled && (
                          <span className="text-[10px] text-gray-400 border border-gray-200 rounded px-1.5 py-0.5">
                            Backfilled milestone
                          </span>
                        )}
                      </div>
                      <time
                        dateTime={item.created_at}
                        className="text-[11px] text-gray-400"
                      >
                        {formatActivityTimestamp(item.created_at)}
                      </time>
                    </div>

                    <p className="text-xs text-gray-800 leading-relaxed break-words">
                      {item.summary}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
                      {item.assignedMemberName && (
                        <span className="bg-white border border-gray-200 rounded px-2 py-0.5">
                          Assignee: {item.assignedMemberName}
                        </span>
                      )}
                      {typeof item.metadata.old_status === 'string' &&
                        typeof item.metadata.new_status === 'string' && (
                          <span className="bg-white border border-gray-200 rounded px-2 py-0.5">
                            {item.metadata.old_status} → {item.metadata.new_status}
                          </span>
                        )}
                      {item.category === 'tasks' && (
                        <Link
                          href={`/tasks?workspace=${decision.workspace_id}`}
                          className="text-indigo-600 hover:underline font-medium"
                        >
                          View in Task Dashboard →
                        </Link>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
