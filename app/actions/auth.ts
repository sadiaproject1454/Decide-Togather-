'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { resolveValidatedAppOrigin } from '@/app/lib/invitations';
import {
  buildAuthRouteWithNext,
  DEFAULT_AUTH_REDIRECT,
  getSafeRedirectPath,
} from '@/app/lib/redirect';

export interface AuthActionState {
  error?: string;
  success?: string;
}

async function resolveAuthRedirectOrigin(): Promise<
  { origin: string } | { error: string }
> {
  const validated = await resolveValidatedAppOrigin();
  if ('origin' in validated) {
    return { origin: validated.origin };
  }

  if (process.env.NODE_ENV !== 'production') {
    return { origin: 'http://localhost:3000' };
  }

  return { error: validated.error };
}

export async function loginAction(
  _prevState: AuthActionState | undefined,
  formData: FormData
): Promise<AuthActionState> {
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const safeRedirect = getSafeRedirectPath(formData.get('next'), DEFAULT_AUTH_REDIRECT);

  if (!email || !password) {
    return { error: 'Please enter both your email and password.' };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath('/', 'layout');
  redirect(safeRedirect);
}

export async function signupAction(
  _prevState: AuthActionState | undefined,
  formData: FormData
): Promise<AuthActionState> {
  const fullName = String(formData.get('fullName') ?? '').trim();
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const safeNext = getSafeRedirectPath(formData.get('next'), DEFAULT_AUTH_REDIRECT);

  if (!fullName || fullName.length < 2) {
    return { error: 'Please enter your full name (at least 2 characters).' };
  }
  if (fullName.length > 100) {
    return { error: 'Full name must be 100 characters or fewer.' };
  }
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Please enter a valid email address.' };
  }
  if (password.length < 8) {
    return { error: 'Password must be at least 8 characters long.' };
  }

  const originResult = await resolveAuthRedirectOrigin();
  if ('error' in originResult) {
    return { error: originResult.error };
  }

  const callbackUrl = new URL('/auth/callback', originResult.origin);
  if (safeNext !== DEFAULT_AUTH_REDIRECT) {
    callbackUrl.searchParams.set('next', safeNext);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName,
      },
      emailRedirectTo: callbackUrl.toString(),
    },
  });

  if (error) {
    return { error: error.message };
  }

  // If email confirmation is disabled, Supabase immediately returns a session.
  if (data.session) {
    revalidatePath('/', 'layout');
    redirect(safeNext);
  }

  // Otherwise, prompt the user to confirm their email address while preserving next.
  redirect(buildAuthRouteWithNext('/auth/verify-email', safeNext, { email }));
}

export async function logoutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath('/', 'layout');
  redirect('/login');
}
