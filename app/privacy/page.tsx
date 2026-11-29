import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage from '@/components/LegalPage';
import { LEGAL, SMS } from '@/lib/legal';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: `How ${LEGAL.businessName} collects, uses and protects the information you give us through this website, by phone and by text message.`,
  alternates: { canonical: '/privacy' },
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        {LEGAL.businessName} is a flight school at Aero Valley Airport, {LEGAL.address}. This policy explains
        what information we collect when you use this website, call us, text us or email us, what we do with
        it, and the choices you have.
      </p>

      <h2>What we collect</h2>
      <p>Information you give us:</p>
      <ul>
        <li>
          <strong>Enquiry and booking forms:</strong> your name, email address, phone number, what you are
          interested in, how you prefer to be contacted, and any message you write.
        </li>
        <li>
          <strong>The chat on this site:</strong> the messages you type. The chat is answered by an automated
          assistant.
        </li>
        <li>
          <strong>Phone calls:</strong> the number you call from, and a recording and written transcript of
          the call. Calls to our line may be answered by an automated assistant or by a member of our team.
        </li>
        <li>
          <strong>Text messages and email:</strong> the messages you send us and the number or address they
          come from.
        </li>
      </ul>
      <p>Information collected automatically when you visit:</p>
      <ul>
        <li>
          <strong>How you found us:</strong> the advertisement, search or website that brought you here and
          the first page you saw. This is kept in a cookie on your device for 90 days and attached to an
          enquiry if you send one.
        </li>
        <li>
          <strong>Advertising measurement:</strong> we use Google Ads, which sets cookies to tell us whether
          an advertisement led to a call or an enquiry.
        </li>
        <li>
          <strong>Technical records:</strong> your IP address and browser type, kept briefly to keep the site
          secure and to stop automated abuse of our forms.
        </li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To answer your enquiry and to schedule and confirm flights, lessons and rentals.</li>
        <li>
          To follow up by email after an enquiry. Every follow-up email has an unsubscribe link, and we stop
          when you use it.
        </li>
        <li>To keep a record of what was asked and agreed, including call recordings and transcripts.</li>
        <li>To review and improve how we answer questions, including the answers our automated assistant gives.</li>
        <li>To understand which of our advertising works.</li>
        <li>To keep the website and our phone line secure.</li>
      </ul>

      <h2>Text messages</h2>
      <p>
        If you give us a mobile number and ask us to text you, or you text us first, we may reply by text
        about your enquiry or booking. We do not send marketing texts.
      </p>
      <p>
        <strong>{SMS.noSharing}</strong> Information about your consent to receive texts is not shared with
        anyone except the service providers that deliver the messages for us.
      </p>
      <p>
        {SMS.frequency} {SMS.rates} {SMS.stop} {SMS.help} The full text-message terms are in our{' '}
        <Link href="/terms#text-messages">Terms of Service</Link>.
      </p>

      <h2>Who we share it with</h2>
      <p>We do not sell your personal information. We share it only with:</p>
      <ul>
        <li>
          <strong>Companies that run our systems for us:</strong> website hosting, email delivery, our
          telephone and text-message carrier, call transcription, the provider of our automated assistant,
          and Google for advertising measurement. They may use the information only to provide their service
          to us.
        </li>
        <li>
          <strong>Authorities,</strong> when the law requires it or when it is needed to protect someone&rsquo;s
          safety or our legal rights.
        </li>
        <li>
          <strong>A successor,</strong> if the school is sold or merged, on the same terms as this policy.
        </li>
      </ul>

      <h2>Cookies</h2>
      <p>
        This site uses a small number of cookies: one that remembers how you found us, and those set by
        Google Ads to measure advertising. You can block or delete cookies in your browser; the site still
        works without them.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep enquiries, call recordings and messages for as long as we need them to serve you and to keep
        business records, and then delete them or remove what identifies you. You can ask us to delete your
        information sooner.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>Unsubscribe from our emails with the link in any of them.</li>
        <li>{SMS.stop}</li>
        <li>
          Ask us for a copy of the information we hold about you, or ask us to correct or delete it, by
          emailing <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a> or calling{' '}
          <a href={LEGAL.phoneHref}>{LEGAL.phone}</a>. We will answer within 30 days.
        </li>
      </ul>

      <h2>Children</h2>
      <p>
        This website is not directed to children under 13 and we do not knowingly collect their information.
        A parent or guardian should make any enquiry on behalf of a child.
      </p>

      <h2>Changes to this policy</h2>
      <p>
        If we change this policy we will post the new version here and change the date at the top of the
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
