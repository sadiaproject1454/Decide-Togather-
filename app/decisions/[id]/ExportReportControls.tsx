'use client';

import { useState } from 'react';
import Button from '@/app/components/Button';

export async function downloadDecisionReportPdf(
  decisionId: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const response = await fetch(`/api/decisions/${decisionId}/report`, {
      method: 'GET',
      credentials: 'same-origin',
    });

    if (!response.ok) {
      let errMessage = 'Unable to download PDF report.';
      try {
        const json = (await response.json()) as { error?: string };
        if (json?.error) errMessage = json.error;
      } catch {
        // Non-JSON response fallback
      }
      return { ok: false, error: errMessage };
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;

    const disposition = response.headers.get('Content-Disposition') ?? '';
    const match = /filename="([^"]+)"/.exec(disposition);
    link.download =
      match?.[1] ?? `decide-together-decision-${decisionId}-report.pdf`;

    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Network error while generating the PDF report. Please try again.',
    };
  }
}

interface Props {
  decisionId: number;
}

export default function ExportReportControls({ decisionId }: Props) {
  const [downloading, setDownloading] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  async function handleDownload() {
    if (downloading) return;
    setDownloading(true);
    setFeedback(null);

    const result = await downloadDecisionReportPdf(decisionId);
    if (result.ok) {
      setFeedback({
        type: 'success',
        message: 'Decision PDF report downloaded successfully.',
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
    <div className="pt-4 mt-4 border-t border-gray-100 space-y-2.5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div>
          <p className="text-xs font-semibold text-gray-800">Export Report</p>
          <p className="text-[11px] text-gray-500">
            Download a multi-page PDF summary or open a print-friendly view.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={downloading}
            onClick={handleDownload}
          >
            {downloading ? 'Generating PDF…' : '📄 Download PDF'}
          </Button>
          <Button
            href={`/decisions/${decisionId}/report?print=1`}
            variant="outline"
            size="sm"
          >
            🖨️ Print Report
          </Button>
          <Button
            href={`/decisions/${decisionId}/report`}
            variant="ghost"
            size="sm"
          >
            Preview
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-lg border px-3 py-2 text-xs ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {feedback.message}
        </div>
      )}
    </div>
  );
}
