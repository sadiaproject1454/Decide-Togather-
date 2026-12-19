'use client';

import { useEffect, useState } from 'react';
import { Badge } from '@/app/components/Badge';
import Button from '@/app/components/Button';
import type { DecisionReportData } from '@/app/lib/decision-report';
import { downloadDecisionReportPdf } from '../ExportReportControls';

interface Props {
  report: DecisionReportData;
  autoPrint?: boolean;
}

export default function DecisionPrintReportClient({
  report,
  autoPrint = false,
}: Props) {
  const [downloading, setDownloading] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!autoPrint) return;
    const timer = window.setTimeout(() => {
      window.print();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [autoPrint]);

  async function handleDownloadPdf() {
    if (downloading) return;
    setDownloading(true);
    setFeedback(null);

    const result = await downloadDecisionReportPdf(report.decisionId);
    if (result.ok) {
      setFeedback({
        type: 'success',
        message: 'PDF report downloaded successfully.',
      });
    } else {
      setFeedback({
        type: 'error',
        message: result.error,
      });
    }

    setDownloading(false);
  }

  return (
    <div className="min-h-screen bg-gray-100 print:bg-white py-6 px-4 sm:px-6 print:p-0">
      {/* Screen-only toolbar */}
      <div className="max-w-4xl mx-auto mb-5 print:hidden space-y-3">
        <div className="bg-white border border-gray-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2">
            <Button
              href={`/decisions/${report.decisionId}`}
              variant="secondary"
              size="sm"
            >
              ← Back to Decision
            </Button>
            <span className="text-xs text-gray-500 hidden sm:inline">
              Print-ready Decision Report Preview
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => window.print()}
            >
              🖨️ Print Report
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={downloading}
              onClick={handleDownloadPdf}
            >
              {downloading ? 'Generating PDF…' : '📄 Download PDF'}
            </Button>
          </div>
        </div>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`rounded-xl border px-4 py-2.5 text-xs ${
              feedback.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
            }`}
          >
            {feedback.message}
          </div>
        )}
      </div>

      {/* Printable Report Sheet */}
      <article className="max-w-4xl mx-auto bg-white border border-gray-200 print:border-0 rounded-xl print:rounded-none shadow-sm print:shadow-none p-6 sm:p-10 print:p-4 space-y-8 text-gray-900">
        {/* A. Report Header */}
        <header className="border-b-2 border-indigo-600 pb-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-indigo-700 text-white rounded-lg px-5 py-4 print:bg-indigo-700">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-widest text-indigo-200">
                {report.brandName}
              </p>
              <h1 className="text-lg font-bold">{report.reportTitle}</h1>
            </div>
            <div className="text-xs sm:text-right text-indigo-100 space-y-0.5">
              <p className="font-semibold text-white">
                Workspace: {report.workspaceName}
              </p>
              <p>Generated: {report.generatedAtFormatted}</p>
            </div>
          </div>

          <div>
            <h2 className="text-2xl font-bold text-gray-900 leading-snug">
              {report.decisionTitle}
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              Decision #{report.decisionId} • Created {report.createdAtFormatted} • Status:{' '}
              {report.overview.statusLabel}
            </p>
          </div>

          <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-1">
              Decision Description
            </p>
            <p className="text-sm text-gray-800 whitespace-pre-line break-words">
              {report.decisionDescription}
            </p>
          </div>
        </header>

        {/* B. Decision Overview */}
        <section className="space-y-3 break-inside-avoid">
          <h3 className="text-base font-bold text-gray-900 border-b border-gray-200 pb-1.5">
            1. Decision Overview
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div className="border border-gray-200 rounded-lg p-3">
              <p className="text-gray-500 uppercase text-[10px] font-semibold">
                Status
              </p>
              <p className="font-semibold text-gray-900 mt-0.5">
                {report.overview.statusLabel}
              </p>
            </div>
            <div className="border border-gray-200 rounded-lg p-3">
              <p className="text-gray-500 uppercase text-[10px] font-semibold">
                Creator
              </p>
              <p className="font-semibold text-gray-900 mt-0.5">
                {report.overview.creatorName}
              </p>
            </div>
            <div className="border border-gray-200 rounded-lg p-3">
              <p className="text-gray-500 uppercase text-[10px] font-semibold">
                Deadline
              </p>
              <p className="font-semibold text-gray-900 mt-0.5">
                {report.overview.deadlineFormatted}
              </p>
            </div>
            <div className="border border-gray-200 rounded-lg p-3">
              <p className="text-gray-500 uppercase text-[10px] font-semibold">
                Options
              </p>
              <p className="font-semibold text-gray-900 mt-0.5">
                {report.overview.optionsCount}
              </p>
            </div>
            <div className="border border-gray-200 rounded-lg p-3">
              <p className="text-gray-500 uppercase text-[10px] font-semibold">
                Evidence Records
              </p>
              <p className="font-semibold text-gray-900 mt-0.5">
                {report.overview.evidenceCount}
              </p>
            </div>
            <div className="border border-gray-200 rounded-lg p-3">
              <p className="text-gray-500 uppercase text-[10px] font-semibold">
                Pros &amp; Cons
              </p>
              <p className="font-semibold text-gray-900 mt-0.5">
                {report.overview.prosCount} Pros / {report.overview.consCount} Cons
              </p>
            </div>
          </div>
        </section>

        {/* C. Options Comparison */}
        <section className="space-y-4">
          <h3 className="text-base font-bold text-gray-900 border-b border-gray-200 pb-1.5">
            2. Options Comparison
          </h3>

          {report.optionsComparison.length === 0 ? (
            <p className="text-sm text-gray-500 italic">
              No options have been added to this decision yet.
            </p>
          ) : (
            <>
              <div className="overflow-x-auto border border-gray-200 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200 text-gray-700">
                      <th className="py-2 px-3 font-semibold">Option</th>
                      <th className="py-2 px-3 font-semibold text-center">Votes</th>
                      <th className="py-2 px-3 font-semibold text-center">Share</th>
                      <th className="py-2 px-3 font-semibold text-center">Pros</th>
                      <th className="py-2 px-3 font-semibold text-center">Cons</th>
                      <th className="py-2 px-3 font-semibold">Evidence Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {report.optionsComparison.map((opt) => (
                      <tr key={opt.optionId}>
                        <td className="py-2.5 px-3 font-medium text-gray-900">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{opt.label}</span>
                            {opt.isFinalizedSelection && (
                              <Badge label="Finalized" color="purple" />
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
                        <td className="py-2.5 px-3 text-center tabular-nums font-semibold">
                          {opt.votes}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums">
                          {opt.percentage}%
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums text-emerald-700 font-semibold">
                          {opt.prosCount}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums text-red-700 font-semibold">
                          {opt.consCount}
                        </td>
                        <td className="py-2.5 px-3 text-gray-600 break-words">
                          {opt.relatedEvidenceSummary}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-3">
                <h4 className="text-sm font-semibold text-gray-800">
                  Option Pros &amp; Cons Details
                </h4>
                {report.optionsComparison.map((opt) => (
                  <div
                    key={opt.optionId}
                    className="border border-gray-200 rounded-lg p-3.5 space-y-2 break-inside-avoid"
                  >
                    <p className="text-sm font-semibold text-indigo-900">
                      {opt.label}{' '}
                      <span className="text-xs font-normal text-gray-500">
                        ({opt.votes} votes, {opt.percentage}%)
                      </span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <p className="font-semibold text-emerald-800 mb-1">
                          Pros ({opt.prosCount})
                        </p>
                        {opt.prosDetails.length === 0 ? (
                          <p className="text-gray-400 italic">No pros recorded.</p>
                        ) : (
                          <ul className="list-disc pl-4 space-y-0.5 text-gray-700">
                            {opt.prosDetails.map((p, idx) => (
                              <li key={idx} className="break-words">
                                {p}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div>
                        <p className="font-semibold text-red-800 mb-1">
                          Cons ({opt.consCount})
                        </p>
                        {opt.consDetails.length === 0 ? (
                          <p className="text-gray-400 italic">No cons recorded.</p>
                        ) : (
                          <ul className="list-disc pl-4 space-y-0.5 text-gray-700">
                            {opt.consDetails.map((c, idx) => (
                              <li key={idx} className="break-words">
                                {c}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* D. Voting Results */}
        <section className="space-y-3 break-inside-avoid">
          <h3 className="text-base font-bold text-gray-900 border-b border-gray-200 pb-1.5">
            3. Voting Results &amp; Participation
          </h3>
          <p className="text-sm text-gray-800">
            <span className="font-semibold">{report.votingResults.resultHeadline}:</span>{' '}
            {report.votingResults.votingResultSummary}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="border border-gray-200 rounded-lg p-3">
              <p className="text-gray-500">Eligible</p>
              <p className="text-base font-bold tabular-nums">
                {report.votingResults.eligibleMembers ?? 'Unavailable'}
              </p>
            </div>
            <div className="border border-gray-200 rounded-lg p-3">
              <p className="text-gray-500">Voted</p>
              <p className="text-base font-bold tabular-nums text-emerald-700">
                {report.votingResults.membersVoted}
              </p>
            </div>
            <div className="border border-gray-200 rounded-lg p-3">
              <p className="text-gray-500">Did Not Vote</p>
              <p className="text-base font-bold tabular-nums text-amber-700">
                {report.votingResults.membersNotVoted ?? 'Unavailable'}
              </p>
            </div>
            <div className="border border-gray-200 rounded-lg p-3">
              <p className="text-gray-500">Participation</p>
              <p className="text-base font-bold tabular-nums text-indigo-700">
                {report.votingResults.participationPercentage !== null
                  ? `${report.votingResults.participationPercentage}%`
                  : 'Unavailable'}
              </p>
            </div>
          </div>
          <p className="text-xs text-indigo-900 bg-indigo-50 border border-indigo-100 rounded-lg px-3.5 py-2.5">
            {report.votingResults.privacyNotice}
          </p>
        </section>

        {/* E. Evidence Summary */}
        <section className="space-y-3">
          <h3 className="text-base font-bold text-gray-900 border-b border-gray-200 pb-1.5">
            4. Evidence Summary
          </h3>
          <p className="text-xs text-gray-600">
            <span className="font-semibold">{report.evidenceSummary.coverageLabel}:</span>{' '}
            {report.evidenceSummary.coverageNote}
          </p>
          {report.evidenceSummary.items.length === 0 ? (
            <p className="text-sm text-gray-500 italic">
              No supporting evidence attached.
            </p>
          ) : (
            <div className="space-y-2.5">
              {report.evidenceSummary.items.map((ev) => (
                <div
                  key={ev.id}
                  className="border border-gray-200 rounded-lg p-3.5 space-y-1.5 break-inside-avoid text-xs"
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <p className="font-semibold text-sm text-gray-900">{ev.title}</p>
                    <span className="text-gray-500">
                      Added by {ev.creatorName} on {ev.createdAtFormatted}
                    </span>
                  </div>
                  <p className="text-gray-700 whitespace-pre-line break-words">
                    {ev.description}
                  </p>
                  {ev.associatedOptions.length > 0 && (
                    <p className="text-indigo-700 font-medium">
                      Associated option mentions: {ev.associatedOptions.join(', ')}
                    </p>
                  )}
                  {ev.sourceUrls.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 text-gray-600">
                      {ev.sourceUrls.map((url, idx) => (
                        <li key={idx} className="break-all">
                          {url}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* F. Smart Insights */}
        <section className="space-y-3 break-inside-avoid">
          <h3 className="text-base font-bold text-gray-900 border-b border-gray-200 pb-1.5">
            5. Smart Insights (Analytical Suggestion)
          </h3>
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            {report.smartInsights.disclaimer}
          </div>
          <p className="text-sm font-semibold text-indigo-900">
            {report.smartInsights.headline}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="border border-gray-200 rounded-lg p-3 space-y-1">
              <p className="font-semibold text-gray-800">Why It Leads</p>
              <ul className="list-disc pl-4 space-y-0.5 text-gray-700">
                {report.smartInsights.whyItLeads.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="border border-gray-200 rounded-lg p-3 space-y-1">
              <p className="font-semibold text-amber-900">Missing Information</p>
              {report.smartInsights.missingInformation.length === 0 ? (
                <p className="text-emerald-700">No major information gaps detected.</p>
              ) : (
                <ul className="list-disc pl-4 space-y-0.5 text-gray-700">
                  {report.smartInsights.missingInformation.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          {report.smartInsights.warnings.length > 0 && (
            <div className="border border-gray-200 rounded-lg p-3 space-y-1 text-xs">
              <p className="font-semibold text-gray-800">Warnings</p>
              <ul className="list-disc pl-4 space-y-1 text-gray-700">
                {report.smartInsights.warnings.map((w, idx) => (
                  <li key={idx}>
                    <span className="font-semibold">{w.title}:</span> {w.description}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* G. Final Decision */}
        <section className="space-y-2 break-inside-avoid">
          <h3 className="text-base font-bold text-gray-900 border-b border-gray-200 pb-1.5">
            6. Final Decision
          </h3>
          {report.finalDecision.loadError ? (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
              {report.finalDecision.loadError}
            </p>
          ) : report.finalDecision.isFinalized ? (
            <div className="rounded-lg border border-purple-200 bg-purple-50 p-4 space-y-2">
              <p className="text-sm font-bold text-purple-950">
                Winning Option: {report.finalDecision.winningOption}
              </p>
              <p className="text-sm text-gray-800 whitespace-pre-line break-words">
                {report.finalDecision.explanation}
              </p>
              <p className="text-xs text-purple-900">
                Finalized by {report.finalDecision.finalizedByName} on{' '}
                {report.finalDecision.finalizedAtFormatted}
              </p>
            </div>
          ) : (
            <p className="text-sm text-gray-700 bg-gray-50 border border-gray-200 rounded-lg p-3.5">
              <span className="font-semibold">{report.finalDecision.statusLabel}:</span>{' '}
              {report.finalDecision.summaryNote}
            </p>
          )}
        </section>

        {/* H. Decision History */}
        <section className="space-y-3">
          <h3 className="text-base font-bold text-gray-900 border-b border-gray-200 pb-1.5">
            7. Decision History Timeline
          </h3>
          {report.history.loadError ? (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
              {report.history.loadError}
            </p>
          ) : report.history.entries.length === 0 ? (
            <p className="text-sm text-gray-500 italic">
              No decision history events recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto border border-gray-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-gray-700">
                    <th className="py-2 px-3 font-semibold">Timestamp</th>
                    <th className="py-2 px-3 font-semibold">Event</th>
                    <th className="py-2 px-3 font-semibold">Actor</th>
                    <th className="py-2 px-3 font-semibold">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {report.history.entries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2 px-3 whitespace-nowrap text-gray-500">
                        {entry.timestampFormatted}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap font-medium text-gray-800">
                        {entry.categoryLabel}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap text-gray-700">
                        {entry.actorName}
                      </td>
                      <td className="py-2 px-3 text-gray-700 break-words">
                        {entry.summary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <footer className="border-t border-gray-200 pt-3 text-[11px] text-gray-400 flex flex-wrap justify-between gap-2">
          <span>
            {report.brandName} • {report.reportTitle}
          </span>
          <span>
            Generated {report.generatedAtFormatted} • Secret Ballot Privacy Preserved
          </span>
        </footer>
      </article>
    </div>
  );
}
