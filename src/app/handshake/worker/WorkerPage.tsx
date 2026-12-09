'use client';

import { RoleGate } from '@/components/handshake/RoleGate';
import { WorkerHandshake } from '@/components/handshake/WorkerHandshake';

export default function WorkerPage() {
  return (
    <RoleGate
      roles={['teacher', 'admin']}
      title="Handshake check-in"
      back="/teacher/dashboard?tab=checkin"
    >
      {() => <WorkerHandshake />}
    </RoleGate>
  );
}
