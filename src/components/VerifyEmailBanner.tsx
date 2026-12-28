'use client';

import { useState } from 'react';
import { MailWarning, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

/** Shown to signed-in users whose email is not verified yet. */
export function VerifyEmailBanner() {
  const { user, refreshUser } = useAuth();
  const [sending, setSending] = useState(false);

  if (!user || user.email_verified_at !== null) return null;   // undefined = unknown yet

  const resend = async () => {
    setSending(true);
    try {
      const r = await api.post('/auth/email/verification-notification');
      if (r.data?.verified) {
        await refreshUser();
        toast.success('Your email is already verified');
      } else {
        toast.success('Verification email sent', { description: `Check ${user.email}. The link works for 24 hours.` });
      }
    } catch (err) {
      const e = err as { response?: { status?: number; data?: { message?: string } } };
      toast.error('Could not send the email', {
        description: e.response?.status === 429
          ? 'Too many requests. Wait a few minutes and try again.'
          : e.response?.data?.message ?? 'Please try again later.',
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-warning/40 bg-warning-subtle px-4 py-2 text-sm text-foreground">
      <MailWarning className="w-4 h-4 text-warning flex-shrink-0" aria-hidden />
      <span className="min-w-0">
        Verify your email to create workspaces and import plans. We sent a link to{' '}
        <span className="font-medium break-all">{user.email}</span>.
      </span>
      <span className="flex items-center gap-3">
        <button type="button" onClick={resend} disabled={sending}
          className="font-medium underline underline-offset-2 hover:text-primary disabled:opacity-60">
          {sending ? <><Loader2 className="inline w-3.5 h-3.5 mr-1 animate-spin" aria-hidden />Sending…</> : 'Resend email'}
        </button>
        <button type="button" onClick={() => void refreshUser()} className="text-foreground-secondary underline underline-offset-2 hover:text-foreground">
          I&apos;ve verified
        </button>
      </span>
    </div>
  );
}
