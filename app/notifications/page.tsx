import { Suspense } from 'react';
import { connection } from 'next/server';
import AuthenticatedShell from '@/app/components/AuthenticatedShell';
import { requireUser } from '@/app/lib/auth';
import { getNotificationCenterData } from '@/app/lib/db';
import NotificationCenterClient from './NotificationCenterClient';

function NotificationCenterSkeleton() {
  return (
    <div
      className="p-4 sm:p-6 md:p-8 max-w-4xl mx-auto animate-pulse space-y-6"
      aria-label="Loading notification center"
    >
      <div className="flex justify-between items-center gap-4">
        <div className="space-y-2">
          <div className="h-7 w-52 bg-gray-200 rounded" />
          <div className="h-4 w-80 bg-gray-100 rounded" />
        </div>
        <div className="h-9 w-44 bg-gray-200 rounded-lg" />
      </div>
      <div className="bg-white border border-gray-200 rounded-xl p-4 h-14" />
      <div className="space-y-3">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white border border-gray-200 rounded-xl p-4 h-24"
          />
        ))}
      </div>
    </div>
  );
}

async function NotificationCenterContent() {
  await connection();
  const currentUser = await requireUser();
  const data = await getNotificationCenterData(currentUser.id);

  return (
    <AuthenticatedShell>
      <NotificationCenterClient
        initialNotifications={data.notifications}
        initialPreferences={data.preferences}
        loadError={data.loadError}
        preferencesError={data.preferencesError}
      />
    </AuthenticatedShell>
  );
}

export default function NotificationsPage() {
  return (
    <Suspense fallback={<NotificationCenterSkeleton />}>
      <NotificationCenterContent />
    </Suspense>
  );
}
