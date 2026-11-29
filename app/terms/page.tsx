import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage from '@/components/LegalPage';
import { LEGAL, SMS } from '@/lib/legal';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: `The terms for using the ${LEGAL.businessName} website, our phone line and our text messages.`,
  alternates: { canonical: '/terms' },
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <p>
        These terms apply when you use this website, call our line, or exchange text messages with{' '}
        {LEGAL.businessName}, a flight school at {LEGAL.address}. By using them you agree to these terms.
      </p>

      <h2>What this website is for</h2>
      <p>
        The site describes our flight training, aircraft rental and discovery flights and lets you ask us
        about them. Prices, aircraft and availability shown here can change, and we confirm them with you
        before anything is booked.
      </p>
      <p>
        Nothing on this site is flight instruction or operational guidance. Flying, training and renting an
        aircraft with us are covered by the separate agreements you sign at the school.
      </p>

      <h2>Enquiries and bookings</h2>
      <p>
        Sending a form, a chat message or a text is an enquiry. A flight or lesson is booked only when a
        member of our team has confirmed the day and time with you. Flights depend on the weather, the
        aircraft and the instructor, and may be rescheduled for safety.
      </p>

      <h2>Our automated assistant</h2>
      <p>
        The chat on this site and some calls to our line are answered by an automated assistant. It can make
        mistakes. A price, a time or a commitment counts only once a member of our team has confirmed it.
      </p>

      <h2>Calls are recorded</h2>
      <p>
        Calls to and from our line may be recorded and transcribed so that we have an accurate record of
        what was asked and agreed, and so that we can improve our service. How we handle recordings is
        described in our <Link href="/privacy">Privacy Policy</Link>.
      </p>

      <h2 id="text-messages">Text messages</h2>
      <p>
        <strong>What we send.</strong> If you give us a mobile number and ask us to text you, or you text
        our line first, we reply by text about your enquiry or booking: answers to your questions, and
        scheduling and confirmation of a flight or lesson. We do not send marketing texts.
      </p>
      <p>
        <strong>Your consent.</strong> You agree to receive these texts when you ask us to text you or text
        us first. {SMS.notCondition}
      </p>
      <ul>
        <li>{SMS.frequency}</li>
        <li>{SMS.rates}</li>
        <li>{SMS.stop} We will confirm, and send nothing further unless you text us again.</li>
        <li>{SMS.help}</li>
        <li>{SMS.carriers}</li>
      </ul>
      <p>
        {SMS.noSharing} See our <Link href="/privacy">Privacy Policy</Link>.
      </p>

      <h2>Content on this site</h2>
      <p>
        The text, photographs, video and logos on this site belong to {LEGAL.businessName} or are used with
        permission. You may view and share pages for your own use; please ask before reusing our content
        elsewhere.
      </p>

      <h2>Links to other sites</h2>
      <p>
        We link to other websites, such as our social media pages and the FAA. We are not responsible for
        their content or their privacy practices.
      </p>

      <h2>No warranty, and limits on liability</h2>
      <p>
        We work to keep this site accurate and available, but it is provided as it is, without a guarantee
        that it is free of errors or always online. To the extent the law allows, {LEGAL.businessName} is
        not liable for loss arising from your use of the website itself. This paragraph does not change the
        agreements you sign with us for training, rental or flights.
      </p>

      <h2>Governing law</h2>
      <p>These terms are governed by the laws of the State of Texas.</p>

      <h2>Changes to these terms</h2>
      <p>
        If we change these terms we will post the new version here and change the date at the top of the
        page.
      </p>

      <h2>Contact us</h2>
      <p>
        {LEGAL.businessName}, {LEGAL.address}. Phone <a href={LEGAL.phoneHref}>{LEGAL.phone}</a>. Email{' '}
        <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>.
      </p>
    </LegalPage>
  );
}
