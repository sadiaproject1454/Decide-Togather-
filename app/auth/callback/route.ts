import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { DEFAULT_AUTH_REDIRECT, getSafeRedirectPath } from '@/app/lib/redirect';
import { createClient } from '@/app/lib/supabase/server';

const VALID_EMAIL_OTP_TYPES = new Set<EmailOtpType>([
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'email',
]);

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const typeParam = searchParams.get('type');
  const safeNext = getSafeRedirectPath(searchParams.get('next'), DEFAULT_AUTH_REDIRECT);

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(safeNext, origin));
    }
  } else if (tokenHash && typeParam && VALID_EMAIL_OTP_TYPES.has(typeParam as EmailOtpType)) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({
      type: typeParam as EmailOtpType,
      token_hash: tokenHash,
    });
    if (!error) {
      return NextResponse.redirect(new URL(safeNext, origin));
    }
  }

  return NextResponse.redirect(new URL('/auth/error', origin));
}
