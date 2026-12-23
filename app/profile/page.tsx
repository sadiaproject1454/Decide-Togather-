import { Suspense } from 'react';
import { connection } from 'next/server';
import AuthenticatedShell from '@/app/components/AuthenticatedShell';
import NotificationPreferencesCard from '@/app/components/NotificationPreferencesCard';
import PageSkeleton from '@/app/components/PageSkeleton';
import { requireUser } from '@/app/lib/auth';
import { getNotificationPreferences } from '@/app/lib/db';
import ProfileForm from './ProfileForm';

async function ProfileContent() {
  await connection();
  const { id, profile } = await requireUser();
  const { preferences, loadError } = await getNotificationPreferences(id);

  return (
    <AuthenticatedShell>
      <div className="p-4 sm:p-6 md:p-8 max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Your Profile</h1>
          <p className="text-sm text-gray-500 mt-1">
            Manage your account details, public team profile, and notification preferences.
          </p>
        </div>
        <ProfileForm profile={profile} />
        <NotificationPreferencesCard
          preferences={preferences}
          loadError={loadError}
        />
      </div>
    </AuthenticatedShell>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<PageSkeleton variant="form" label="Loading profile" />}>
      <ProfileContent />
    </Suspense>
  );
}
