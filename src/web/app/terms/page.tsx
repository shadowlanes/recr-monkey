import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage, { Contact, LegalSection } from '../components/ui/legal-page';

export const metadata: Metadata = {
  title: 'Terms of service',
  description: 'The terms for using recr.',
};

export default function Terms() {
  return (
    <LegalPage title="Terms of service" updated="19 December 2026">
      <LegalSection title="What recr is">
        <p>
          recr is a free tool for keeping track of your own subscriptions, bills and transfers. It is a side project run
          by shadowlanes. By using it you agree to these terms; if you don&apos;t, please don&apos;t use it.
        </p>
      </LegalSection>

      <LegalSection title="What recr is not">
        <p>
          recr never pays anything for you, and is not a bank or financial advice. Totals, estimates, converted amounts
          and due dates are worked out from what you enter and from public exchange rates, and can be wrong. Reminders
          can be late or missing. Check with your provider what you owe and when: paying on time stays up to you.
        </p>
      </LegalSection>

      <LegalSection title="Your account">
        <ul>
          <li>Keep your password and API keys to yourself. What is done with them counts as done by you.</li>
          <li>An assistant or app you connect acts for you, with the access you gave it. You can end that in Settings.</li>
          <li>You must be at least 13 years old.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Fair use">
        <p>
          Don&apos;t break the law with recr, try to reach other people&apos;s data, or overload or disrupt it. An
          account that does can be suspended or closed.
        </p>
      </LegalSection>

      <LegalSection title="Your data">
        <p>
          What you enter stays yours. recr uses it only to run the app for you, as the{' '}
          <Link href="/privacy">privacy policy</Link> explains.
        </p>
      </LegalSection>

      <LegalSection title="Other services">
        <p>
          Google and any assistant you connect have their own terms. Names and logos of the services you track belong to
          their owners, who have nothing to do with recr.
        </p>
      </LegalSection>

      <LegalSection title="No guarantees">
        <p>
          recr is provided as it is, without warranties of any kind. It can change, be down, lose data or stop for good.
          As far as the law allows, shadowlanes is not liable for losses from using recr or not being able to, including
          late fees and missed payments. Nothing here limits rights the law does not let you give up.
        </p>
      </LegalSection>

      <LegalSection title="Changes and leaving">
        <p>
          These terms can change; the new version is posted here with a new date, and using recr after that means you
          accept it. You can stop at any time, and ask for your account to be deleted.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <Contact />
      </LegalSection>
    </LegalPage>
  );
}
