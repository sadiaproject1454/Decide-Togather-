'use client';

import { Badge } from '@/app/components/Badge';
import {
  computeDecisionSmartInsights,
  type DecisionWarningSeverity,
  type EvidenceStrengthSummary,
} from '@/app/lib/decision-insights';
import type {
  DecisionFinalizationItem,
  DecisionOptionItem,
  DecisionOptionPointItem,
  DecisionStatus,
  EvidenceItem,
} from '@/app/lib/types';

interface Props {
  options: DecisionOptionItem[];
  status: DecisionStatus;
  evidence: EvidenceItem[];
  optionPoints: DecisionOptionPointItem[];
  eligibleMemberCount: number | null;
  activeFinalization: DecisionFinalizationItem | null;
  finalizationLoadError?: string | null;
}

const WARNING_BADGE_COLOR: Record<
  DecisionWarningSeverity,
  'red' | 'yellow' | 'indigo'
> = {
  high: 'red',
  medium: 'yellow',
  info: 'indigo',
};

const WARNING_CARD_STYLES: Record<DecisionWarningSeverity, string> = {
  high: 'border-red-200 bg-red-50/70',
  medium: 'border-amber-200 bg-amber-50/70',
  info: 'border-indigo-200 bg-indigo-50/60',
};

const COVERAGE_BADGE_COLOR: Record<
  EvidenceStrengthSummary['coverageLevel'],
  'gray' | 'yellow' | 'indigo' | 'green'
> = {
  none: 'gray',
  limited: 'yellow',
  moderate: 'indigo',
  strong: 'green',
};

export default function SmartInsightsSection({
  options,
  status,
  evidence,
  optionPoints,
  eligibleMemberCount,
  activeFinalization,
  finalizationLoadError = null,
}: Props) {
  const insights = computeDecisionSmartInsights({
    options,
    status,
    evidence,
    optionPoints,
    eligibleMemberCount,
    activeFinalization,
  });

  const { recommendation, participation, evidenceStrength, warnings, comparisons } =
    insights;

  return (
    <section
      aria-labelledby="smart-insights-heading"
      className="bg-white border border-gray-200 rounded-xl p-6 space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b border-gray-100 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="smart-insights-heading"
              className="text-base font-semibold text-gray-900"
            >
              Smart Recommendations &amp; Decision Insights
            </h2>
            <Badge label={recommendation.badgeText} color="indigo" />
          </div>
          <p className="text-xs text-gray-500 max-w-3xl">
            {recommendation.disclaimer}
          </p>
        </div>
      </div>

      {/* Partial Data Warning States */}
      {(finalizationLoadError || eligibleMemberCount === null) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 space-y-1">
          {finalizationLoadError && <p>{finalizationLoadError}</p>}
          {eligibleMemberCount === null && (
            <p>
              Workspace member count could not be loaded right now; participation percentage is withheld until member data is available.
            </p>
          )}
        </div>
      )}

      {/* Recommendation Summary Card */}
      <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700">
              Rule-Based Analytical Suggestion
            </p>
            <h3 className="text-sm sm:text-base font-semibold text-gray-900 mt-0.5">
              {recommendation.headline}
            </h3>
          </div>
          {recommendation.leadingOptionLabel && (
            <Badge
              label={`${insights.isFinalized ? 'Finalized Option' : 'Suggested Focus'}: ${recommendation.leadingOptionLabel}`}
              color={insights.isFinalized ? 'green' : 'indigo'}
            />
          )}
        </div>

        {recommendation.whyItLeads.length > 0 && (
          <div className="space-y-1.5">
            <h4 className="text-xs font-semibold text-gray-700">
              Why this summary applies
            </h4>
            <ul className="list-disc pl-4 space-y-1 text-xs sm:text-sm text-gray-700">
              {recommendation.whyItLeads.map((reason, idx) => (
                <li key={idx}>{reason}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
          <div className="bg-white/90 border border-gray-200 rounded-lg p-3.5 space-y-2">
            <h4 className="text-xs font-semibold text-emerald-800">
              Important Advantages
            </h4>
            {recommendation.advantages.length === 0 ? (
              <p className="text-xs text-gray-400">
                No pros available to highlight yet.
              </p>
            ) : (
              <ul className="list-disc pl-4 space-y-1 text-xs text-gray-700">
                {recommendation.advantages.map((adv, idx) => (
                  <li key={idx} className="break-words">
                    {adv}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-white/90 border border-gray-200 rounded-lg p-3.5 space-y-2">
            <h4 className="text-xs font-semibold text-red-800">
              Important Disadvantages
            </h4>
            {recommendation.disadvantages.length === 0 ? (
              <p className="text-xs text-gray-400">
                No cons available to highlight yet.
              </p>
            ) : (
              <ul className="list-disc pl-4 space-y-1 text-xs text-gray-700">
                {recommendation.disadvantages.map((disadv, idx) => (
                  <li key={idx} className="break-words">
                    {disadv}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-white/90 border border-gray-200 rounded-lg p-3.5 space-y-2">
            <h4 className="text-xs font-semibold text-amber-800">
              Missing Information &amp; Evidence
            </h4>
            {recommendation.missingInformation.length === 0 ? (
              <p className="text-xs text-emerald-700">
                All eligible members voted and every option has pros, cons, and evidence references.
              </p>
            ) : (
              <ul className="list-disc pl-4 space-y-1 text-xs text-gray-700">
                {recommendation.missingInformation.map((gap, idx) => (
                  <li key={idx} className="break-words">
                    {gap}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* Participation & Evidence Strength Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Participation Insights */}
        <div className="border border-gray-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-gray-900">
              Participation Insights
            </h3>
            <span className="text-xs font-semibold text-indigo-700 tabular-nums">
              {participation.participationPercentage !== null
                ? `${participation.participationPercentage}% participation`
                : 'Rate unavailable'}
            </span>
          </div>

          <div className="h-2 w-full rounded-full bg-gray-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all duration-300"
              style={{
                width: `${participation.participationPercentage ?? 0}%`,
              }}
            />
          </div>

          <div className="grid grid-cols-3 gap-2 text-center pt-1">
            <div className="rounded-lg bg-gray-50 border border-gray-100 p-2.5">
              <p className="text-base font-bold text-gray-900 tabular-nums">
                {participation.eligibleMembers ?? '—'}
              </p>
              <p className="text-[11px] text-gray-500">Eligible</p>
            </div>
            <div className="rounded-lg bg-emerald-50/70 border border-emerald-100 p-2.5">
              <p className="text-base font-bold text-emerald-800 tabular-nums">
                {participation.membersVoted}
              </p>
              <p className="text-[11px] text-emerald-700">Voted</p>
            </div>
            <div className="rounded-lg bg-amber-50/70 border border-amber-100 p-2.5">
              <p className="text-base font-bold text-amber-800 tabular-nums">
                {participation.membersNotVoted ?? '—'}
              </p>
              <p className="text-[11px] text-amber-700">Not Voted</p>
            </div>
          </div>

          <p className="text-xs text-gray-600">{participation.participationLabel}</p>
          {participation.legacyVotesCount > 0 && (
            <p className="text-[11px] text-gray-500">
              Includes {participation.legacyVotesCount} preserved historical vote
              {participation.legacyVotesCount === 1 ? '' : 's'} recorded before individual ballot tracking (excluded from member participation percentage).
            </p>
          )}
        </div>

        {/* Evidence Strength */}
        <div className="border border-gray-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-gray-900">
              Evidence Coverage
            </h3>
            <Badge
              label={evidenceStrength.coverageLabel}
              color={COVERAGE_BADGE_COLOR[evidenceStrength.coverageLevel]}
            />
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-gray-50 border border-gray-100 p-2.5">
              <p className="text-base font-bold text-gray-900 tabular-nums">
                {evidenceStrength.totalEvidenceCount}
              </p>
              <p className="text-[11px] text-gray-500">Evidence Items</p>
            </div>
            <div className="rounded-lg bg-gray-50 border border-gray-100 p-2.5">
              <p className="text-base font-bold text-gray-900 tabular-nums">
                {evidenceStrength.totalSourceUrlsCount}
              </p>
              <p className="text-[11px] text-gray-500">Source URLs</p>
            </div>
            <div className="rounded-lg bg-gray-50 border border-gray-100 p-2.5">
              <p className="text-base font-bold text-gray-900 tabular-nums">
                {comparisons.length > 0
                  ? `${evidenceStrength.optionsWithMatchedEvidenceCount}/${comparisons.length}`
                  : '0/0'}
              </p>
              <p className="text-[11px] text-gray-500">Options Cited</p>
            </div>
          </div>

          <p className="text-xs text-gray-600">{evidenceStrength.note}</p>
        </div>
      </div>

      {/* Decision Warnings */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-gray-900">
            Decision Warnings
          </h3>
          <span className="text-xs text-gray-500">
            {warnings.length} active check{warnings.length === 1 ? '' : 's'}
          </span>
        </div>

        {warnings.length === 0 ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-800">
            No risk warnings triggered based on current voting participation, pros/cons balance, and evidence coverage.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {warnings.map((warning) => (
              <div
                key={warning.id}
                className={`rounded-lg border p-3.5 space-y-1.5 ${WARNING_CARD_STYLES[warning.severity]}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-gray-900">
                    {warning.title}
                  </span>
                  <Badge
                    label={
                      warning.severity === 'high'
                        ? 'High Attention'
                        : warning.severity === 'medium'
                          ? 'Review Needed'
                          : 'Status Notice'
                    }
                    color={WARNING_BADGE_COLOR[warning.severity]}
                  />
                </div>
                <p className="text-xs text-gray-700 leading-relaxed">
                  {warning.description}
                </p>
                <p className="text-[11px] text-gray-500">
                  Condition: {warning.conditionExplained}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Side-by-Side Option Comparison */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">
              Option Comparison
            </h3>
            <p className="text-xs text-gray-500">
              Side-by-side comparison of votes, pros &amp; cons counts, and decision evidence mentions.
            </p>
          </div>
          <span className="text-xs text-gray-500">
            {comparisons.length} option{comparisons.length === 1 ? '' : 's'}
          </span>
        </div>

        {comparisons.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-200 px-4 py-6 text-center text-xs text-gray-500">
            No options added yet. Add options above to compare trade-offs side by side.
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto border border-gray-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-gray-600">
                    <th className="py-2.5 px-3.5 font-semibold">Option</th>
                    <th className="py-2.5 px-3.5 font-semibold">Votes &amp; Share</th>
                    <th className="py-2.5 px-3.5 font-semibold text-center">Pros</th>
                    <th className="py-2.5 px-3.5 font-semibold text-center">Cons</th>
                    <th className="py-2.5 px-3.5 font-semibold text-center">
                      Evidence Matches
                    </th>
                    <th className="py-2.5 px-3.5 font-semibold">
                      Relevant Evidence Summary
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {comparisons.map((opt) => (
                    <tr
                      key={opt.optionId}
                      className={
                        opt.isFinalizedSelection
                          ? 'bg-emerald-50/40'
                          : opt.isLeading
                            ? 'bg-indigo-50/30'
                            : 'bg-white'
                      }
                    >
                      <td className="py-3 px-3.5 align-top font-medium text-gray-900">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{opt.label}</span>
                          {opt.isFinalizedSelection && (
                            <Badge label="Finalized" color="green" />
                          )}
                          {!opt.isFinalizedSelection && opt.isTiedLeader && (
                            <Badge label="Tied" color="yellow" />
                          )}
                          {!opt.isFinalizedSelection &&
                            opt.isLeading &&
                            !opt.isTiedLeader && (
                              <Badge label="Leading" color="indigo" />
                            )}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 align-top min-w-[140px]">
                        <div className="flex items-center justify-between gap-2 tabular-nums">
                          <span className="font-semibold text-gray-900">
                            {opt.votes}
                          </span>
                          <span className="text-gray-500">{opt.percentage}%</span>
                        </div>
                        <div className="mt-1 h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-indigo-600"
                            style={{ width: `${opt.percentage}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-3.5 align-top text-center tabular-nums">
                        <span className="inline-flex items-center justify-center rounded-full bg-emerald-50 text-emerald-700 font-semibold px-2 py-0.5">
                          {opt.prosCount}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 align-top text-center tabular-nums">
                        <span className="inline-flex items-center justify-center rounded-full bg-red-50 text-red-700 font-semibold px-2 py-0.5">
                          {opt.consCount}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 align-top text-center tabular-nums">
                        <span className="font-semibold text-gray-800">
                          {opt.evidenceCount}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 align-top text-gray-600 max-w-xs break-words">
                        {opt.relevantEvidenceSummary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden space-y-3">
              {comparisons.map((opt) => (
                <div
                  key={opt.optionId}
                  className={`rounded-xl border p-3.5 space-y-2.5 ${
                    opt.isFinalizedSelection
                      ? 'border-emerald-200 bg-emerald-50/40'
                      : opt.isLeading
                        ? 'border-indigo-200 bg-indigo-50/30'
                        : 'border-gray-200 bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-gray-900">
                      {opt.label}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {opt.isFinalizedSelection && (
                        <Badge label="Finalized" color="green" />
                      )}
                      {!opt.isFinalizedSelection && opt.isTiedLeader && (
                        <Badge label="Tied" color="yellow" />
                      )}
                      {!opt.isFinalizedSelection &&
                        opt.isLeading &&
                        !opt.isTiedLeader && (
                          <Badge label="Leading" color="indigo" />
                        )}
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs tabular-nums mb-1">
                      <span className="text-gray-600">
                        {opt.votes} vote{opt.votes === 1 ? '' : 's'}
                      </span>
                      <span className="font-semibold text-gray-800">
                        {opt.percentage}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-indigo-600"
                        style={{ width: `${opt.percentage}%` }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded bg-emerald-50 px-2 py-1">
                      <span className="font-semibold text-emerald-700 tabular-nums">
                        {opt.prosCount}
                      </span>{' '}
                      <span className="text-emerald-700">Pros</span>
                    </div>
                    <div className="rounded bg-red-50 px-2 py-1">
                      <span className="font-semibold text-red-700 tabular-nums">
                        {opt.consCount}
                      </span>{' '}
                      <span className="text-red-700">Cons</span>
                    </div>
                    <div className="rounded bg-gray-100 px-2 py-1">
                      <span className="font-semibold text-gray-800 tabular-nums">
                        {opt.evidenceCount}
                      </span>{' '}
                      <span className="text-gray-600">Evidence</span>
                    </div>
                  </div>

                  <p className="text-xs text-gray-600 break-words">
                    <span className="font-medium text-gray-700">Evidence:</span>{' '}
                    {opt.relevantEvidenceSummary}
                  </p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
