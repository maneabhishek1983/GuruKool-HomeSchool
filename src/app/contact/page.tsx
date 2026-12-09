import type { Metadata } from 'next';
import { LegalPage } from '@/components/site/LegalPage';

export const metadata: Metadata = {
  title: 'Contact · GuruKool',
  description: 'How to contact the GuruKool team.',
};

const CONTACT = 'info@softsyncos.com';

export default function ContactPage() {
  return (
    <LegalPage title="Contact us">
      <p>
        For questions, problems with the app, or requests about your data (a
        copy, a correction or deleting your account), email{' '}
        <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. We reply as soon as we can,
        and to data requests within one month.
      </p>
      <p>
        If you are signed in and something is not working, it helps to tell us
        what you were doing, on which device, and roughly when.
      </p>
      <p>
        GuruKool is run by Softsync Limited, registered in England and Wales.
      </p>
    </LegalPage>
  );
}
