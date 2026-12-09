'use client';

import { RoleGate } from '@/components/handshake/RoleGate';
import { ClientHandshake } from '@/components/handshake/ClientHandshake';

export default function ClientPage() {
  return (
    <RoleGate
      roles={['parent', 'admin']}
      title="Visit code"
      back="/parent/dashboard"
    >
      {role => <ClientHandshake isAdmin={role === 'admin'} />}
    </RoleGate>
  );
}
