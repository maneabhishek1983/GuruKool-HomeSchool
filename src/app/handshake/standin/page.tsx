import { notFound } from 'next/navigation';
import StandinPage from './StandinPage';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Visit code · GuruKool',
  robots: { index: false, follow: false },
  referrer: 'no-referrer' as const,
};

export default function Page() {
  if (process.env.NEXT_PUBLIC_ENABLE_HANDSHAKE !== 'true') {
    notFound();
  }
  return <StandinPage />;
}
