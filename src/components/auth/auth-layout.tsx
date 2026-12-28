'use client';

import { LayoutGrid } from 'lucide-react';

interface AuthLayoutProps {
  children: React.ReactNode;
}

export function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="min-h-screen flex bg-background">
      {/* ── LEFT PANEL (desktop only) ─────────────────────────────────────── */}
      <div className="hidden md:flex md:w-[45%] bg-[hsl(262_83%_50%)] flex-col justify-between p-10 relative overflow-hidden">
        {/* Decorative glow blobs */}
        <div className="absolute -top-16 -right-16 w-[320px] h-[320px] rounded-full bg-white/10 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-10 -left-16 w-[220px] h-[220px] rounded-full bg-white/10 blur-3xl pointer-events-none" />

        {/* Logo */}
        <div className="flex items-center gap-2.5 relative z-10">
          <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center flex-shrink-0">
            <LayoutGrid className="w-4 h-4 text-white" />
          </div>
          <span className="font-semibold text-xl text-white tracking-tight">DevBoard</span>
        </div>

        {/* Headline */}
        <div className="relative z-10">
          <h2 className="text-4xl font-bold text-white leading-tight">
            Ship faster.<br />Stay aligned.
          </h2>
          <p className="text-white/90 text-base mt-3 leading-relaxed">
            Tasks, sprints, and timelines built for developer teams.
          </p>
        </div>
      </div>

      {/* ── RIGHT PANEL ───────────────────────────────────────────────────── */}
      <div className="flex-1 flex items-center justify-center p-6 py-8 bg-background">
        <div className="w-full max-w-[380px] animate-fade-in">
          {children}
        </div>
      </div>
    </div>
  );
}
