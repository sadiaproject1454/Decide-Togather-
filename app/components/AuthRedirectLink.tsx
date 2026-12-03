'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { buildAuthRouteWithNext } from '@/app/lib/redirect';

interface AuthRedirectLinkProps {
  basePath: '/login' | '/signup';
  className?: string;
  children: React.ReactNode;
}

/**
 * Renders an auth navigation link that preserves a validated ?next= destination
 * across Login, Sign Up, and Verify Email flows.
 */
export default function AuthRedirectLink({
  basePath,
  className,
  children,
}: AuthRedirectLinkProps) {
  const searchParams = useSearchParams();
  const href = buildAuthRouteWithNext(basePath, searchParams.get('next'));

  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}
