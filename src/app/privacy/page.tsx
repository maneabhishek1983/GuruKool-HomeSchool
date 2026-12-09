import type { Metadata } from 'next';
import { LegalPage } from '@/components/site/LegalPage';

export const metadata: Metadata = {
  title: 'Privacy notice · GuruKool',
  description:
    'How GuruKool collects, uses and protects information about families, children and tutors.',
};

const CONTACT = 'info@softsyncos.com';

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy notice" updated="9 December 2026">
      <p>
        GuruKool keeps a record of tutor and therapist visits to children taught
        at home: who came, which child they taught, when they arrived and left,
        and that the family agreed. This notice explains what information that
        involves, why we hold it and what you can do about it.
      </p>

      <h2>Who we are</h2>
      <p>
        GuruKool is run by Softsync Limited, a company registered in England and
        Wales. Softsync Limited is the data controller for the information
        described here. Contact us about anything in this notice at{' '}
        <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>

      <h2>What we hold</h2>
      <ul>
        <li>
          <strong>Your account:</strong> name, email address, role (parent or
          tutor) and sign-in details. Passwords are stored by our sign-in
          provider in hashed form; we never see them.
        </li>
        <li>
          <strong>Children:</strong> the details a parent enters – name, age or
          date of birth, school year, curriculum, home address and the location
          used to confirm in-person visits, and any learning notes the parent
          chooses to add.
        </li>
        <li>
          <strong>Visits:</strong> start and end times, the check-in method
          used, the device location at check-in and check-out where the tutor
          allows it, lesson notes, the family&rsquo;s answer (agree or question)
          and the name of anyone the family authorised to show the visit code.
        </li>
        <li>
          <strong>Face check (optional):</strong> if a parent enrols their
          child&rsquo;s face, the tutor&rsquo;s browser turns the camera image
          into a set of numbers (a face descriptor). We store only that
          descriptor, encrypted; we do not keep the photo. Each check-in
          compares a new descriptor with the stored one on our server and
          records the result, the device type and the network address.
        </li>
        <li>
          <strong>Fingerprint or phone unlock (optional):</strong> this happens
          on the tutor&rsquo;s own phone. We receive only a cryptographic key
          that proves the unlock happened; fingerprints and face scans used to
          unlock the phone never leave it.
        </li>
        <li>
          <strong>Visit codes:</strong> the six-digit and QR codes are stored
          only as one-way hashes and expire within a minute.
        </li>
      </ul>

      <h2>Why we hold it, and the legal basis</h2>
      <ul>
        <li>
          To provide the service you signed up for – the visit record, hours and
          notes (contract, for the account holder; our legitimate interest in a
          reliable shared record, for tutors and children recorded by the
          family).
        </li>
        <li>
          To keep the service secure and stop misuse, such as limiting repeated
          wrong codes (legitimate interests).
        </li>
        <li>
          Face descriptors are biometric data, a special category of personal
          data. We process them only with the explicit consent of the
          child&rsquo;s parent, given when they enrol the face. A QR code or
          visit code works on equal terms, so nobody has to use face check. A
          parent can withdraw consent at any time by removing the face from the
          child&rsquo;s card, which deletes the stored descriptor.
        </li>
      </ul>

      <h2>Children</h2>
      <p>
        Accounts are for adults. Children do not sign in or use GuruKool; their
        details are entered and managed by their parent. We do not use
        children&rsquo;s data for advertising, profiling or training AI models,
        and we do not sell anyone&rsquo;s data.
      </p>

      <h2>Who else handles it</h2>
      <ul>
        <li>
          <strong>Supabase</strong> stores the database and runs sign-in. Our
          database is hosted in the European Union (Stockholm, Sweden).
        </li>
        <li>
          <strong>Vercel</strong> hosts the website and runs the server code.
          Vercel may process requests outside the UK; where it does, it relies
          on the safeguards UK law requires for international transfers.
        </li>
      </ul>
      <p>
        Inside GuruKool, a family&rsquo;s records are visible to that family and
        to the tutors they have added, for the children each tutor teaches. We
        share information with anyone else only if you ask us to, or if the law
        requires it.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep your records while your account is open, because the visit
        history is the record you rely on. If you ask us to close your account,
        we delete your account and your family&rsquo;s records within one month,
        after giving you a copy if you want one. A removed face descriptor is
        deleted straight away.
      </p>

      <h2>Your rights</h2>
      <p>
        You can ask us for a copy of your information, to correct it, to delete
        it, to limit or object to how we use it, or to move it to another
        service. Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. We reply
        within one month.
      </p>
      <p>
        If you are unhappy with how we have handled your information, please
        tell us first so we can put it right. You can also complain to the
        Information Commissioner&rsquo;s Office at{' '}
        <a href="https://ico.org.uk/make-a-complaint/">ico.org.uk</a>.
      </p>

      <h2>Cookies</h2>
      <p>
        We use only the storage needed to keep you signed in. We do not use
        advertising or analytics cookies.
      </p>

      <h2>Changes</h2>
      <p>
        If we change how we use your information, we will update this page and
        the date above, and tell account holders about significant changes by
        email.
      </p>
    </LegalPage>
  );
}
