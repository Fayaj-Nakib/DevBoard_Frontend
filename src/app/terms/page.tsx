import type { Metadata } from 'next';
import LegalPage from '@/components/LegalPage';

export const metadata: Metadata = { title: 'Terms of Service · DevBoard' };

// Starter text for a personal, non-commercial project. Review before any public launch.
export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="29 December 2026">
      <p>
        DevBoard is a personal, non-commercial project management tool operated by its developer.
        By creating an account or using DevBoard you agree to these terms.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>Provide a real email address you control. Some features require it to be verified.</li>
        <li>Keep your password private. You are responsible for activity under your account.</li>
        <li>You may stop using DevBoard at any time and ask for your account to be deleted.</li>
      </ul>

      <h2>Your content</h2>
      <p>
        Workspaces, projects, tasks, tracker records and files you add remain yours. You can export
        your project data at any time. You give DevBoard only the permission needed to store,
        process and display that content to you and the people you share it with.
      </p>

      <h2>Acceptable use</h2>
      <ul>
        <li>Do not try to access other users&apos; data, bypass security controls or overload the service.</li>
        <li>Do not upload unlawful content, malware or content that infringes others&apos; rights.</li>
        <li>Do not use DevBoard to send spam or to harass anyone.</li>
      </ul>
      <p>Accounts that break these rules may be suspended or removed.</p>

      <h2>Availability</h2>
      <p>
        DevBoard runs on free hosting tiers. It is provided &ldquo;as is&rdquo;, without guarantees of
        availability, and may be slow after periods of inactivity. Keep your own exports of
        anything important.
      </p>

      <h2>Liability</h2>
      <p>
        To the extent permitted by law, the operator is not liable for indirect or consequential
        losses, or for loss of data, arising from use of DevBoard.
      </p>

      <h2>Changes</h2>
      <p>
        These terms may be updated. The date above shows the latest version. Continued use after a
        change means you accept the updated terms. See also the <a href="/privacy">Privacy Policy</a>.
      </p>
    </LegalPage>
  );
}
