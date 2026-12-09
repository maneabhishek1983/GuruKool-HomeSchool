import { notFound } from 'next/navigation';
import WorkerPage from './WorkerPage';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Handshake check-in · GuruKool',
  robots: { index: false },
};

export default function Page() {
  if (process.env.NEXT_PUBLIC_ENABLE_HANDSHAKE !== 'true') {
    notFound();
  }
  return <WorkerPage />;
}
