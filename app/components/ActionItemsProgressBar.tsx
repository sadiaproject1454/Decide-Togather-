import type { ActionItemsProgressSummary } from '@/app/lib/types';

interface ActionItemsProgressBarProps {
  progress: ActionItemsProgressSummary;
  label?: string;
  compact?: boolean;
}

export default function ActionItemsProgressBar({
  progress,
  label = 'Task Completion',
  compact = false,
}: ActionItemsProgressBarProps) {
  const completedWidth =
    progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0;
  const inProgressWidth =
    progress.total > 0
      ? Math.min(100 - completedWidth, Math.round((progress.inProgress / progress.total) * 100))
      : 0;

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2.5'}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-gray-700">{label}</span>
        <div className="flex items-center gap-2">
          <span className="text-gray-500">
            {progress.completed}/{progress.total} completed
          </span>
          <span className="font-semibold text-gray-900 bg-gray-100 px-2 py-0.5 rounded-full">
            {progress.completionPercentage}%
          </span>
        </div>
      </div>

      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={progress.completionPercentage}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2.5 w-full rounded-full bg-gray-200 overflow-hidden flex"
      >
        {completedWidth > 0 && (
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${completedWidth}%` }}
            title={`Completed: ${progress.completed}`}
          />
        )}
        {inProgressWidth > 0 && (
          <div
            className="h-full bg-indigo-500 transition-all duration-300"
            style={{ width: `${inProgressWidth}%` }}
            title={`In Progress: ${progress.inProgress}`}
          />
        )}
      </div>

      {!compact && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
            Completed: <strong className="text-gray-800">{progress.completed}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-indigo-500" aria-hidden="true" />
            In Progress: <strong className="text-gray-800">{progress.inProgress}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-gray-300" aria-hidden="true" />
            Todo: <strong className="text-gray-800">{progress.todo}</strong>
          </span>
          {progress.overdue > 0 && (
            <span className="text-red-700 font-medium">
              Overdue: {progress.overdue}
            </span>
          )}
          {progress.dueToday > 0 && (
            <span className="text-amber-700 font-medium">
              Due today: {progress.dueToday}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
