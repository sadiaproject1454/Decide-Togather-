import React from 'react';
import Link from 'next/link';
import type { DecisionItem } from '@/app/lib/types';
import { Badge, StatusBadge } from './Badge';

interface DecisionCardProps {
  decision: DecisionItem;
}

export default function DecisionCard({ decision }: DecisionCardProps) {
  const isFinalized =
    decision.status === 'closed' && Boolean(decision.activeFinalization);

  return (
    <Link
      href={`/decisions/${decision.id}`}
      className="block bg-white border border-gray-200 rounded-xl p-5 hover:shadow-md hover:border-indigo-300 transition-all duration-150 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <h3 className="text-sm font-semibold text-gray-900 group-hover:text-indigo-700 leading-snug min-w-0 break-words">
          {decision.title}
        </h3>
        <div className="shrink-0">
          {isFinalized ? (
            <Badge label="Finalized" color="purple" />
          ) : (
            <StatusBadge status={decision.status} />
          )}
        </div>
      </div>

      <p className="text-xs text-gray-500 leading-relaxed line-clamp-2 mb-4 min-h-[2.25rem]">
        {decision.description || 'No description provided.'}
      </p>

      {isFinalized && decision.activeFinalization && (
        <div className="mb-3 rounded-lg bg-purple-50 border border-purple-100 px-2.5 py-1.5 text-xs text-purple-800 truncate">
          Outcome: <span className="font-semibold">{decision.activeFinalization.selected_option_label}</span>
        </div>
      )}

      <div className="pt-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-400">
        <span>
          {decision.options.length} option{decision.options.length === 1 ? '' : 's'}
        </span>
        <span>
          {decision.deadline
            ? `Deadline: ${new Date(decision.deadline).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
              })}`
            : `Created ${new Date(decision.created_at).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
              })}`}
        </span>
      </div>
    </Link>
  );
}
