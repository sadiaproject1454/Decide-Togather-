'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/app/lib/supabase/server';
import { requireUser } from '@/app/lib/auth';
import { getSafeHttpUrl, MAX_EVIDENCE_URL_LENGTH } from '@/app/lib/evidence-validation';

export interface ProfileActionState {
  error?: string;
  success?: string;
}

export async function updateProfileAction(
  _prevState: ProfileActionState | undefined,
  formData: FormData
): Promise<ProfileActionState> {
  const user = await requireUser();
  const fullName = String(formData.get('fullName') ?? '').trim();
  const bio = String(formData.get('bio') ?? '').trim();
  const avatarUrlRaw = String(formData.get('avatarUrl') ?? '').trim();

  if (!fullName || fullName.length < 2) {
    return { error: 'Full name must be at least 2 characters.' };
  }
  if (fullName.length > 100) {
    return { error: 'Full name must be 100 characters or fewer.' };
  }
  if (bio.length > 500) {
    return { error: 'Bio must be 500 characters or fewer.' };
  }

  let safeAvatarUrl: string | null = null;
  if (avatarUrlRaw) {
    if (avatarUrlRaw.length > MAX_EVIDENCE_URL_LENGTH) {
      return {
        error: `Avatar URL must be ${MAX_EVIDENCE_URL_LENGTH} characters or fewer.`,
      };
    }
    const validatedUrl = getSafeHttpUrl(avatarUrlRaw);
    if (!validatedUrl) {
      return { error: 'Avatar URL must be a valid http:// or https:// URL.' };
    }
    safeAvatarUrl = validatedUrl;
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('users')
    .update({
      full_name: fullName,
      bio,
      avatar_url: safeAvatarUrl,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id);

  if (error) {
    return { error: 'Could not update your profile right now. Please try again.' };
  }

  revalidatePath('/', 'layout');
  revalidatePath('/profile');
  revalidatePath('/dashboard');

  return { success: 'Profile updated successfully.' };
}
