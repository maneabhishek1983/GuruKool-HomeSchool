import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Provider · GuruKool',
  description: 'Visit records for the children your provider supports.',
};

export default function ProviderLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
