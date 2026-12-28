'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, Loader2, MailWarning } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

type State = 'checking' | 'verified' | 'invalid' | 'error';

/** Opened from the verification email. Works signed in or out, on any device. */
function VerifyEmail() {
  const params = useSearchParams();
  const { user, refreshUser } = useAuth();
  const id = params.get('id');
  const hash = params.get('hash');
  const expires = params.get('expires');
  const signature = params.get('signature');
  const complete = Boolean(id && hash && expires && signature);
  const [result, setResult] = useState<State>('checking');
  const state: State = complete ? result : 'invalid';
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !id || !hash || !expires || !signature) return;
    started.current = true;
    api.get(`/auth/email/verify/${encodeURIComponent(id)}/${encodeURIComponent(hash)}`, { params: { expires, signature } })
      .then(async () => { setResult('verified'); await refreshUser(); })
      .catch((err: { response?: { status?: number } }) => {
        setResult(err.response?.status === 403 ? 'invalid' : 'error');
      });
  }, [id, hash, expires, signature, refreshUser]);

  const next = user ? '/workspaces' : '/login';

  return (
    <main className="min-h-screen flex items-center justify-center bg-background p-6">
      <div className="w-full max-w-[400px] text-center space-y-6 animate-fade-in" aria-live="polite">
        {state === 'checking' && (
          <>
            <Loader2 className="w-8 h-8 mx-auto animate-spin text-foreground-tertiary" aria-hidden />
            <h1 className="text-2xl font-semibold text-foreground">Verifying your email…</h1>
          </>
        )}
        {state === 'verified' && (
          <>
            <div className="w-12 h-12 rounded-xl bg-success-subtle flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6 text-success" aria-hidden />
            </div>
            <h1 className="text-2xl font-semibold text-foreground">Email verified</h1>
            <p className="text-sm text-foreground-tertiary">Thanks. You can now create workspaces and import plans.</p>
            <Link href={next} className={cn(buttonVariants(), 'w-full')}>
              {user ? 'Go to your workspaces' : 'Sign in'}
            </Link>
          </>
        )}
        {(state === 'invalid' || state === 'error') && (
          <>
            <div className="w-12 h-12 rounded-xl bg-warning-subtle flex items-center justify-center mx-auto">
              <MailWarning className="w-6 h-6 text-warning" aria-hidden />
            </div>
            <h1 className="text-2xl font-semibold text-foreground">
              {state === 'invalid' ? 'This link has expired or is invalid' : 'Something went wrong'}
            </h1>
            <p className="text-sm text-foreground-tertiary">
              {state === 'invalid'
                ? 'Verification links work for 24 hours. Sign in and use “Resend email” on the banner to get a new one.'
                : 'We could not reach the server. Check your connection and open the link again.'}
            </p>
            <Link href={next} className={cn(buttonVariants({ variant: 'outline' }), 'w-full')}>
              {user ? 'Back to DevBoard' : 'Sign in'}
            </Link>
          </>
        )}
      </div>
    </main>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <VerifyEmail />
    </Suspense>
  );
}
