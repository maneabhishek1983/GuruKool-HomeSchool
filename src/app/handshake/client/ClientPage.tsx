'use client';

import { useCallback, useState } from 'react';
import { RoleGate } from '@/components/handshake/RoleGate';
import { ClientHandshake } from '@/components/handshake/ClientHandshake';
import type { VisitView } from '@/components/handshake/api';

export default function ClientPage() {
  const [openCount, setOpenCount] = useState(0);
  const onOpen = useCallback(
    (open: VisitView[]) => setOpenCount(open.length),
    []
  );
  return (
    <RoleGate
      roles={['parent', 'admin']}
      title={openCount > 0 ? 'End the visit' : 'Start a visit'}
      back="/parent/dashboard"
    >
      {role => (
        <ClientHandshake
          isAdmin={role === 'admin'}
          onOpenVisitsChange={onOpen}
        />
      )}
    </RoleGate>
  );
}
