import Link from 'next/link';

/** Plain, readable layout shared by the public Terms and Privacy pages. */
export default function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-2xl px-5 py-10 sm:py-14">
        <nav className="mb-8 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Legal">
          <Link href="/login" className="text-primary hover:underline">Sign in</Link>
          <Link href="/register" className="text-primary hover:underline">Create account</Link>
          <Link href="/terms" className="text-primary hover:underline">Terms of Service</Link>
          <Link href="/privacy" className="text-primary hover:underline">Privacy Policy</Link>
        </nav>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-sm text-foreground-secondary">Last updated {updated}</p>
        <div className="mt-8 space-y-6 text-[15px] leading-relaxed [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 [&_a]:text-primary [&_a]:underline">
          {children}
        </div>
      </div>
    </main>
  );
}
