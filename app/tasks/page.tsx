import { Suspense } from 'react';
import { connection } from 'next/server';
import AuthenticatedShell from '@/app/components/AuthenticatedShell';
import PageSkeleton from '@/app/components/PageSkeleton';
import { requireUser } from '@/app/lib/auth';
import { getTasksDashboardData } from '@/app/lib/db';
import type { ActionItemDeadlineFilter } from '@/app/lib/types';
import TasksDashboardClient from './TasksDashboardClient';

function parseDeadlineFilter(
  raw: string | string[] | undefined
): ActionItemDeadlineFilter {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (
    val === 'overdue' ||
    val === 'due_today' ||
    val === 'upcoming' ||
    val === 'no_deadline'
  ) {
    return val;
  }
  return 'all';
}

async function TasksContent({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await connection();
  const currentUser = await requireUser();
  const [data, resolvedSearch] = await Promise.all([
    getTasksDashboardData(currentUser.id),
    searchParamsPromise,
  ]);

  const rawWorkspace =
    typeof resolvedSearch.workspace === 'string'
      ? Number(resolvedSearch.workspace)
      : NaN;
  const initialWorkspaceFilter =
    Number.isInteger(rawWorkspace) &&
    data.workspaces.some((w) => w.id === rawWorkspace)
      ? String(rawWorkspace)
      : 'all';

  const initialDeadlineFilter = parseDeadlineFilter(resolvedSearch.deadline);

  return (
    <AuthenticatedShell>
      <TasksDashboardClient
        currentUserId={currentUser.id}
        actionItems={data.actionItems}
        loadError={data.loadError}
        workspaces={data.workspaces}
        decisionsForCreation={data.decisionsForCreation}
        assigneesByWorkspace={data.assigneesByWorkspace}
        initialWorkspaceFilter={initialWorkspaceFilter}
        initialDeadlineFilter={initialDeadlineFilter}
      />
    </AuthenticatedShell>
  );
}

export default function TasksPage(props: PageProps<'/tasks'>) {
  return (
    <Suspense fallback={<PageSkeleton variant="dashboard" label="Loading action items" />}>
      <TasksContent searchParamsPromise={props.searchParams} />
    </Suspense>
  );
}
