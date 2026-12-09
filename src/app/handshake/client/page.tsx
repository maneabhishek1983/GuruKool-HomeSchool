import { notFound } from 'next/navigation';
import ClientPage from './ClientPage';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Start a visit · GuruKool',
  robots: { index: false },
};

export default function Page() {
  if (process.env.NEXT_PUBLIC_ENABLE_HANDSHAKE !== 'true') {
    notFound();
  }
  return <ClientPage />;
}
