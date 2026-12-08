import React, { Suspense } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import { AuthGuard } from '@/components/AuthGuard';

export default function TeacherSectionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGuard requiredRole="teacher">
      <Suspense>
        <AppShell area="teacher">{children}</AppShell>
      </Suspense>
    </AuthGuard>
  );
}
