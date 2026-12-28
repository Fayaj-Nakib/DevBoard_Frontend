import type { Metadata } from 'next';
import LegalPage from '@/components/LegalPage';

export const metadata: Metadata = { title: 'Privacy Policy · DevBoard' };

// Starter text describing the current deployment. Review before any public launch.
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="29 December 2026">
      <p>
        This policy explains what DevBoard stores, why, and where. DevBoard has no advertising,
        no analytics trackers and does not sell or share your data for marketing.
      </p>

      <h2>What is stored</h2>
      <ul>
        <li>Account details: your name, email address, a one-way hash of your password, and two-factor settings if you enable them.</li>
        <li>Content you create: workspaces, projects, tasks, comments, time logs, tracker records (for example job or scholarship applications, including salary, funding or fee details you choose to enter) and uploaded files.</li>
        <li>Security records: sign-in sessions, activity history inside your workspaces, and short-lived tokens used for email verification and password recovery.</li>
      </ul>

      <h2>How it is used</h2>
      <p>
        Only to provide DevBoard to you and to the people you invite to your workspaces: showing
        your data, sending account emails (verification, password recovery, security notices) and
        keeping the service secure.
      </p>

      <h2>Where it is processed</h2>
      <ul>
        <li>Vercel: hosts the web interface.</li>
        <li>Render: runs the application server (Singapore region).</li>
        <li>Neon: hosts the PostgreSQL database (Singapore region).</li>
        <li>Brevo: delivers account emails.</li>
      </ul>

      <h2>Your browser</h2>
      <p>
        Your sign-in session is kept as a token in your browser&apos;s local storage and is removed
        when you sign out. No tracking cookies are used.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>Export your project data at any time from project settings.</li>
        <li>Sign out other sessions and change your password in settings.</li>
        <li>Ask for your account and data to be deleted. Deleted data is not recoverable.</li>
      </ul>

      <h2>Security</h2>
      <p>
        Connections are encrypted (HTTPS and TLS to the database), passwords are hashed, access to
        each workspace is restricted to its members, and sign-in and recovery requests are rate-limited.
      </p>

      <h2>Contact and changes</h2>
      <p>
        Questions or deletion requests: contact the site owner via{' '}
        <a href="https://fayajnakib.com">fayajnakib.com</a>. This policy may change; the date above
        shows the latest version. See also the <a href="/terms">Terms of Service</a>.
      </p>
    </LegalPage>
  );
}
