import type { Metadata } from 'next';
import LegalPage, { Contact, LegalSection } from '../components/ui/legal-page';

export const metadata: Metadata = {
  title: 'Privacy policy',
  description: 'What recr stores about you, why, and how to have it deleted.',
};

// Says what the app really does: update it when that changes, and the date.
export default function Privacy() {
  return (
    <LegalPage title="Privacy policy" updated="2 January 2027">
      <LegalSection title="In short">
        <p>
          recr is a personal subscription tracker, run as a side project by shadowlanes. It stores what you type into it
          and what it needs to sign you in, and uses that only to run the app for you. There are no ads, and
          your data is never sold. Visits are counted without cookies, and nobody is followed across websites.
        </p>
      </LegalSection>

      <LegalSection title="What recr stores">
        <ul>
          <li>
            <b>Your account:</b> your email address and name, and a scrambled (hashed) password if you use one. If you
            sign in with Google, also your Google account ID and profile picture.
          </li>
          <li>
            <b>Your sign-ins:</b> when you signed in, with the IP address and browser used.
          </li>
          <li>
            <b>What you track:</b> payment names, amounts, dates (free trials included) and categories, and any payment source you add: its
            name, type and last 4 digits. recr never asks for a full card or account number, and cannot charge you or
            see your bank.
          </li>
          <li>
            <b>Settings and connections:</b> your display currency, API keys (hashed), and the assistants and Google
            account you connect.
          </li>
          <li>
            <b>Technical logs:</b> when a request to recr fails or is refused, or a sync goes wrong: the time, the
            address requested, the error, and your internal account ID. They are used only to find and fix problems.
          </li>
          <li>
            <b>Visit statistics:</b> which pages are opened and how fast they load, with the country, the kind of device,
            the browser, the operating system and the website that linked here. Cloudflare Web Analytics collects these.
            They are used to see how recr is used, and are not linked to your account.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Google user data">
        <p>
          <b>Signing in with Google</b> gives recr your name, email address and profile picture. They identify your
          account and nothing else. recr does not keep the access tokens Google issues for this.
        </p>
        <p>
          <b>Google Tasks</b> is optional, and separate from signing in. If you connect it, Google lets recr see, create,
          edit and delete your tasks. recr uses this only to keep its own “recr” task list: it adds a task for each
          payment you have to make and each free trial about to end, updates or removes it when the payment changes, and checks whether you ticked it or typed
          an amount in it. It looks up the names of your lists to find its own, and does not read or change the tasks in any other.
        </p>
        <p>
          For this recr stores your Google account ID and email address, an encrypted access token, and the tasks it
          created. Disconnecting in Settings removes the open tasks and deletes all of this. You can also withdraw access
          at <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>.
        </p>
        <p>
          recr&apos;s use and transfer of information received from Google APIs adheres to the{' '}
          <a href="https://developers.google.com/terms/api-services-user-data-policy">
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements. Google user data is never sold, used for advertising, or used to
          train AI models.
        </p>
      </LegalSection>

      <LegalSection title="Who else sees it">
        <p>Nobody gets your data, except:</p>
        <ul>
          <li>the hosting companies that run recr&apos;s website, server and database, only to do that;</li>
          <li>Cloudflare, which also collects the visit statistics described above;</li>
          <li>Google, for the tasks you ask recr to create;</li>
          <li>
            an AI assistant or script, if you connect one or give it an API key. It can then read your payments, and
            change them if you allow that. Its maker&apos;s own privacy policy applies to what it reads;
          </li>
          <li>authorities, where the law requires it.</li>
        </ul>
        <p>
          The person running recr can technically reach the database to keep it working, and does not look at your data
          unless you ask for help, or security or the law requires it.
        </p>
      </LegalSection>

      <LegalSection title="Cookies">
        <p>
          recr uses cookies only to sign you in and keep you signed in. Your browser also remembers a few settings, such
          as your display currency and your name and email, so the app opens quickly. None of this follows you to other
          websites.
        </p>
      </LegalSection>

      <LegalSection title="Keeping and deleting it">
        <p>
          Your data is kept for as long as you have an account. You can delete payments, sources, keys and connections
          in the app at any time. To have your whole account and everything in it deleted, or to get a copy of it, get in
          touch as described below. Copies in backups can take a little longer to go.
        </p>
      </LegalSection>

      <LegalSection title="Security">
        <p>
          Connections to recr are encrypted, passwords and API keys are stored hashed, and Google access is stored
          encrypted. No service can promise perfect security, so please use a password you use nowhere else.
        </p>
      </LegalSection>

      <LegalSection title="Children">
        <p>recr is not meant for children under 13, and does not knowingly store their data.</p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>If this policy changes, the new version is posted here with a new date.</p>
      </LegalSection>

      <LegalSection title="Contact">
        <Contact />
      </LegalSection>
    </LegalPage>
  );
}
