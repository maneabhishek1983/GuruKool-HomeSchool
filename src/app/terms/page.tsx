import type { Metadata } from 'next';
import { LegalPage } from '@/components/site/LegalPage';

export const metadata: Metadata = {
  title: 'Terms of use · GuruKool',
  description: 'The terms for using GuruKool.',
};

const CONTACT = 'info@softsyncos.com';

export default function TermsPage() {
  return (
    <LegalPage title="Terms of use" updated="9 December 2026">
      <p>
        These terms apply when you use GuruKool, which is run by Softsync
        Limited (&ldquo;we&rdquo;). By creating an account you agree to them.
      </p>

      <h2>What GuruKool does</h2>
      <p>
        GuruKool records visits by tutors and therapists to children taught at
        home: check-in and check-out, hours, lesson notes and the family&rsquo;s
        agreement. GuruKool is in an early pilot. Features may change, and we
        may pause or end parts of the service; we will give account holders
        notice where we can.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>You must be 18 or over to hold an account.</li>
        <li>
          Keep your sign-in details private and tell us straight away if you
          think someone else has used your account.
        </li>
        <li>
          Parents are responsible for the children&rsquo;s details they enter,
          for adding only tutors they have engaged, and for any consent they
          give, including for face check.
        </li>
        <li>
          Tutors must record visits honestly and use only their own account.
        </li>
      </ul>

      <h2>The visit record</h2>
      <p>
        GuruKool records what happens through the app – which method was used,
        when, and what each person confirmed. It helps families and tutors keep
        an accurate shared record, but it is not a guarantee that a visit took
        place or of its quality, and it does not replace safeguarding checks
        such as references or DBS checks. You decide how to use the record,
        including whether to share it with anyone else.
      </p>

      <h2>Acceptable use</h2>
      <p>
        Do not misuse GuruKool: no false records, no attempts to get around
        check-in, no access to other families&rsquo; information, and nothing
        unlawful. We may suspend an account that breaks these terms.
      </p>

      <h2>Payment</h2>
      <p>
        GuruKool is free during the pilot. If we introduce charges, we will tell
        you the price before anything is charged, and you can choose not to
        continue.
      </p>

      <h2>Our responsibility</h2>
      <p>
        We provide GuruKool with reasonable care and skill. Nothing in these
        terms limits our liability where the law does not allow it, including
        for death or personal injury caused by our negligence, or for fraud.
        Otherwise we are not responsible for losses that were not foreseeable,
        or for business losses.
      </p>

      <h2>Privacy</h2>
      <p>
        Our <a href="/privacy">privacy notice</a> explains how we handle
        personal information.
      </p>

      <h2>Ending your account</h2>
      <p>
        You can ask us to close your account at any time by emailing{' '}
        <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>

      <h2>Law</h2>
      <p>
        These terms are governed by the law of England and Wales. If you live
        elsewhere in the UK, you may also bring a claim in your local courts.
      </p>
    </LegalPage>
  );
}
