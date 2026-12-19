import { Suspense } from 'react';
import { connection } from 'next/server';
import AuthenticatedShell from '@/app/components/AuthenticatedShell';
import { requireUser } from '@/app/lib/auth';
import { getTasksDashboardData } from '@/app/lib/db';
import TasksDashboardClient from './TasksDashboardClient';

async function TasksContent() {
  await connection();
  const currentUser = await requireUser();
  const data = await getTasksDashboardData(currentUser.id);

  return (
    <AuthenticatedShell>
      <TasksDashboardClient
        currentUserId={currentUser.id}
        actionItems={data.actionItems}
        loadError={data.loadError}
        workspaces={data.workspaces}
        decisionsForCreation={data.decisionsForCreation}
        assigneesByWorkspace={data.assigneesByWorkspace}
      />
    </AuthenticatedShell>
  );
}

export default function TasksPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-gray-400">Loading action items…</div>}>
      <TasksContent />
    </Suspense>
  );
}
