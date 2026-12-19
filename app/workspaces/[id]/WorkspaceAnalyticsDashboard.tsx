import Link from 'next/link';
import ActionItemsProgressBar from '@/app/components/ActionItemsProgressBar';
import { Badge, StatusBadge } from '@/app/components/Badge';
import Button from '@/app/components/Button';
import {
  ACTIVITY_TYPE_META,
  formatActivityTimestamp,
} from '@/app/lib/decision-history';
import type {
  WorkspaceAnalyticsSummary,
  WorkspaceDecisionParticipationItem,
} from '@/app/lib/workspace-analytics';

interface Props {
  workspaceId: number;
  workspaceName: string;
  analytics: WorkspaceAnalyticsSummary;
}

function formatShortDate(isoString: string | null): string {
  if (!isoString) return 'Unknown date';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function DecisionStatusRingChart({
  open,
  voting,
  finalized,
  closedUnfinalized,
  total,
  completionPercentage,
}: {
  open: number;
  voting: number;
  finalized: number;
  closedUnfinalized: number;
  total: number;
  completionPercentage: number;
}) {
  if (total === 0) {
    return (
      <div className="rounded-lg border border-dashed border-gray-200 p-4 text-center text-xs text-gray-400">
        No decisions yet to visualize status distribution.
      </div>
    );
  }

  const segments = [
    { label: 'Finalized', value: finalized, stroke: '#7c3aed', dotClass: 'bg-purple-600' },
    { label: 'Voting', value: voting, stroke: '#eab308', dotClass: 'bg-yellow-500' },
    { label: 'Open', value: open, stroke: '#22c55e', dotClass: 'bg-green-500' },
    {
      label: 'Closed (unfinalized)',
      value: closedUnfinalized,
      stroke: '#9ca3af',
      dotClass: 'bg-gray-400',
    },
  ].filter((seg) => seg.value > 0);

  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  let accumulatedFraction = 0;

  return (
    <div className="flex items-center gap-4">
      <svg
        width="88"
        height="88"
        viewBox="0 0 88 88"
        role="img"
        aria-label={`Decision status distribution chart: ${finalized} finalized, ${voting} voting, ${open} open, ${closedUnfinalized} closed without finalization`}
        className="shrink-0"
      >
        <circle
          cx="44"
          cy="44"
          r={radius}
          fill="none"
          stroke="#f3f4f6"
          strokeWidth="12"
        />
        {segments.map((seg) => {
          const fraction = seg.value / total;
          const dashLength = fraction * circumference;
          const dashOffset = -accumulatedFraction * circumference;
          accumulatedFraction += fraction;

          return (
            <circle
              key={seg.label}
              cx="44"
              cy="44"
              r={radius}
              fill="none"
              stroke={seg.stroke}
              strokeWidth="12"
              strokeDasharray={`${dashLength} ${circumference - dashLength}`}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 44 44)"
            />
          );
        })}
        <text
          x="44"
          y="42"
          textAnchor="middle"
          className="fill-gray-900 text-xs font-bold"
          fontSize="13"
        >
          {completionPercentage}%
        </text>
        <text
          x="44"
          y="54"
          textAnchor="middle"
          className="fill-gray-500"
          fontSize="8"
        >
          finalized
        </text>
      </svg>

      <ul className="space-y-1.5 text-xs flex-1 min-w-0">
        {segments.map((seg) => (
          <li key={seg.label} className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-gray-600 truncate">
              <span className={`w-2 h-2 rounded-full shrink-0 ${seg.dotClass}`} />
              <span className="truncate">{seg.label}</span>
            </span>
            <span className="font-semibold text-gray-900 tabular-nums shrink-0">
              {seg.value}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DecisionListCard({
  title,
  emptyText,
  items,
  renderMeta,
}: {
  title: string;
  emptyText: string;
  items: WorkspaceDecisionParticipationItem[];
  renderMeta: (item: WorkspaceDecisionParticipationItem) => string;
}) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-700">
          {title}
        </h3>
        <span className="text-[11px] text-gray-400 tabular-nums">{items.length}</span>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-gray-400 py-2">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {items.map((item) => (
            <li key={item.decisionId} className="py-2 first:pt-0 last:pb-0">
              <Link
                href={`/decisions/${item.decisionId}`}
                className="group flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-gray-900 group-hover:text-indigo-600 truncate">
                    {item.title}
                  </p>
                  <p className="text-[11px] text-gray-500 mt-0.5">{renderMeta(item)}</p>
                </div>
                <div className="shrink-0">
                  {item.isFinalized ? (
                    <Badge label="Finalized" color="purple" />
                  ) : (
                    <StatusBadge status={item.status} />
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function WorkspaceAnalyticsDashboard({
  workspaceId,
  workspaceName,
  analytics,
}: Props) {
  const { overview, decisions, voting, recentActivities, dataStatus } = analytics;
  const loadErrors = [
    dataStatus.decisionsLoadError,
    dataStatus.membersLoadError,
    dataStatus.actionItemsLoadError,
    dataStatus.finalizationsLoadError,
    dataStatus.activitiesLoadError,
  ].filter((msg): msg is string => Boolean(msg));

  return (
    <section
      aria-labelledby="workspace-analytics-heading"
      className="space-y-6 mb-8"
    >
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2
            id="workspace-analytics-heading"
            className="text-base font-semibold text-gray-900"
          >
            Workspace Overview &amp; Analytics
          </h2>
          <p className="text-xs text-gray-500">
            Real-time metrics across decisions, member participation, action items, and activity.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {overview.actionItems.overdue > 0 && (
            <Button
              href={`/tasks?workspace=${workspaceId}&deadline=overdue`}
              variant="outline"
              size="sm"
              className="border-red-200 text-red-700 hover:bg-red-50"
            >
              Overdue Tasks ({overview.actionItems.overdue})
            </Button>
          )}
          <Button href={`/tasks?workspace=${workspaceId}`} variant="secondary" size="sm">
            Tasks Dashboard →
          </Button>
        </div>
      </div>

      {/* Partial Data Load Errors */}
      {loadErrors.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 space-y-1"
        >
          {loadErrors.map((err, idx) => (
            <p key={idx}>{err}</p>
          ))}
        </div>
      )}

      {/* 1. Overview KPI Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-medium text-gray-500">Total Decisions</p>
          <p className="text-2xl font-bold text-gray-900 tabular-nums">
            {dataStatus.decisionsLoadError ? '—' : overview.totalDecisions}
          </p>
          <p className="text-[11px] text-gray-500">
            {overview.activeDecisions} active · {overview.finalizedDecisions} finalized ·{' '}
            {overview.pendingDecisions} pending
          </p>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-medium text-gray-500">Decision Completion</p>
          <p className="text-2xl font-bold text-purple-700 tabular-nums">
            {dataStatus.decisionsLoadError ? '—' : `${decisions.completionPercentage}%`}
          </p>
          <p className="text-[11px] text-gray-500">
            {overview.openDecisions} open · {overview.votingDecisions} voting ·{' '}
            {overview.finalizedDecisions} finalized
          </p>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-medium text-gray-500">Workspace Members</p>
          <p className="text-2xl font-bold text-indigo-700 tabular-nums">
            {overview.totalMembers ?? '—'}
          </p>
          <p className="text-[11px] text-gray-500">
            {voting.overallParticipationPercentage !== null
              ? `${voting.overallParticipationPercentage}% overall vote participation`
              : `${voting.totalActiveVotesCast} active votes cast`}
          </p>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-medium text-gray-500">Action Items</p>
          <p className="text-2xl font-bold text-gray-900 tabular-nums">
            {dataStatus.actionItemsLoadError ? '—' : overview.actionItems.total}
          </p>
          <p className="text-[11px] text-gray-500">
            {overview.actionItems.completed} done · {overview.actionItems.inProgress} in progress ·{' '}
            <span
              className={
                overview.actionItems.overdue > 0 ? 'text-red-700 font-semibold' : ''
              }
            >
              {overview.actionItems.overdue} overdue
            </span>
          </p>
        </div>
      </div>

      {/* 2. Visualizations Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Decision Status Distribution */}
        <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-gray-900">Decision Status</h3>
            <span className="text-xs text-gray-400 tabular-nums">
              {decisions.totalCreated} total
            </span>
          </div>

          {dataStatus.decisionsLoadError ? (
            <p className="text-xs text-amber-700">Decision metrics unavailable.</p>
          ) : (
            <DecisionStatusRingChart
              open={decisions.statusDistribution.open}
              voting={decisions.statusDistribution.voting}
              finalized={decisions.statusDistribution.finalized}
              closedUnfinalized={decisions.statusDistribution.closedUnfinalized}
              total={decisions.totalCreated}
              completionPercentage={decisions.completionPercentage}
            />
          )}
        </div>

        {/* Voting Participation Overview */}
        <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-gray-900">
              Voting Participation
            </h3>
            <span className="text-xs font-semibold text-indigo-700 tabular-nums">
              {voting.overallParticipationPercentage !== null
                ? `${voting.overallParticipationPercentage}%`
                : 'N/A'}
            </span>
          </div>

          {voting.decisionsWithOptionsCount === 0 ||
          voting.eligibleParticipants === null ? (
            <div className="rounded-lg border border-dashed border-gray-200 p-4 text-center text-xs text-gray-400">
              {voting.eligibleParticipants === null
                ? 'Participation rate unavailable without workspace member count.'
                : 'Create decisions with options to track aggregate voting participation.'}
            </div>
          ) : (
            <>
              <div
                role="progressbar"
                aria-label="Overall workspace voting participation"
                aria-valuenow={voting.overallParticipationPercentage ?? 0}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2.5 w-full rounded-full bg-gray-200 overflow-hidden"
              >
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                  style={{
                    width: `${voting.overallParticipationPercentage ?? 0}%`,
                  }}
                />
              </div>

              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-lg bg-gray-50 p-2">
                  <p className="font-bold text-gray-900 tabular-nums">
                    {voting.eligibleParticipants}
                  </p>
                  <p className="text-[11px] text-gray-500">Eligible</p>
                </div>
                <div className="rounded-lg bg-indigo-50/70 p-2">
                  <p className="font-bold text-indigo-700 tabular-nums">
                    {voting.totalActiveVotesCast}
                  </p>
                  <p className="text-[11px] text-indigo-700">Active Votes</p>
                </div>
                <div className="rounded-lg bg-amber-50/70 p-2">
                  <p className="font-bold text-amber-800 tabular-nums">
                    {voting.decisionsWithNoVotes.length}
                  </p>
                  <p className="text-[11px] text-amber-700">Zero-Vote</p>
                </div>
              </div>
            </>
          )}

          <p className="text-[11px] text-gray-500">{voting.privacyNote}</p>
        </div>

        {/* Action Items Progress & Deadlines */}
        <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-gray-900">Action Items</h3>
            <Link
              href={`/tasks?workspace=${workspaceId}`}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              Manage →
            </Link>
          </div>

          {dataStatus.actionItemsLoadError ? (
            <p className="text-xs text-amber-700">Action items unavailable.</p>
          ) : overview.actionItems.total === 0 ? (
            <div className="rounded-lg border border-dashed border-gray-200 p-4 text-center text-xs text-gray-400">
              No action items created in {workspaceName} yet.
            </div>
          ) : (
            <>
              <ActionItemsProgressBar
                progress={overview.actionItems}
                label="Workspace Task Progress"
              />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500 pt-1">
                <span>Due today: {overview.actionItems.dueToday}</span>
                <span>Upcoming: {overview.actionItems.upcoming}</span>
                <span>No deadline: {overview.actionItems.noDeadline}</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 3. Decision & Participation Watchlists */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <DecisionListCard
          title="Recently Created Decisions"
          emptyText="No decisions created in this workspace yet."
          items={decisions.recentlyCreated}
          renderMeta={(item) =>
            `Created ${formatShortDate(item.createdAt)} · ${item.totalCombinedVotes} vote${item.totalCombinedVotes === 1 ? '' : 's'}`
          }
        />

        <DecisionListCard
          title="Recently Finalized Decisions"
          emptyText="No decisions have been formally finalized yet."
          items={decisions.recentlyFinalized}
          renderMeta={(item) =>
            `Finalized ${formatShortDate(item.finalizedAt)} · ${item.totalCombinedVotes} vote${item.totalCombinedVotes === 1 ? '' : 's'}`
          }
        />

        <DecisionListCard
          title="Awaiting Participation & Zero-Vote"
          emptyText="All active decisions have full participation."
          items={
            decisions.awaitingParticipation.length > 0
              ? decisions.awaitingParticipation
              : voting.decisionsWithNoVotes
          }
          renderMeta={(item) => {
            if (item.totalCombinedVotes === 0) {
              return `No votes cast yet (${item.optionsCount} options)`;
            }
            if (item.eligibleMembers !== null && item.participationPercentage !== null) {
              return `${item.activeVotersCount}/${item.eligibleMembers} members voted (${item.participationPercentage}%)`;
            }
            return `${item.activeVotersCount} active vote${item.activeVotersCount === 1 ? '' : 's'}`;
          }}
        />

        <DecisionListCard
          title="Low Participation (< 50%)"
          emptyText={
            overview.totalMembers !== null && overview.totalMembers <= 1
              ? 'Requires 2+ workspace members to flag low turnout.'
              : 'No active decisions currently below 50% participation.'
          }
          items={voting.decisionsWithLowParticipation}
          renderMeta={(item) =>
            `${item.activeVotersCount}/${item.eligibleMembers ?? '?'} members voted (${item.participationPercentage ?? 0}%)`
          }
        />
      </div>

      {/* 4. Recent Workspace Activity Timeline */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">
              Recent Workspace Activity
            </h3>
            <p className="text-xs text-gray-500">
              Latest collaborative updates across decisions, options, evidence, pros/cons, and tasks.
            </p>
          </div>
          <span className="text-xs text-gray-400">
            Showing latest {recentActivities.length}
          </span>
        </div>

        {dataStatus.activitiesLoadError ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {dataStatus.activitiesLoadError}
          </div>
        ) : recentActivities.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-200 px-4 py-6 text-center text-xs text-gray-400">
            No workspace activity recorded yet.
          </div>
        ) : (
          <ul className="divide-y divide-gray-100">
            {recentActivities.map((act) => {
              const meta = ACTIVITY_TYPE_META[act.activity_type];
              return (
                <li
                  key={act.id}
                  className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="text-sm shrink-0 mt-0.5" aria-hidden="true">
                      {meta.icon}
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge label={meta.label} color={meta.color} />
                        {act.decisionTitle && (
                          <Link
                            href={`/decisions/${act.decision_id}`}
                            className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 truncate max-w-xs"
                          >
                            {act.decisionTitle}
                          </Link>
                        )}
                      </div>
                      <p className="text-xs text-gray-700 break-words">
                        <span className="font-medium text-gray-900">{act.actorName}:</span>{' '}
                        {act.summary}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] text-gray-400 shrink-0 pl-6 sm:pl-0">
                    {formatActivityTimestamp(act.created_at)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
