import type { ReactNode } from 'react';
import { AdminShell } from '@/components/admin/AdminShell';

export const metadata = {
  title: 'Control Tower | Beautiful Gate Seremban Operations',
  description: 'Operations and dispatch management platform for Beautiful Gate Seremban Foundation',
};

// The admin dashboard is intentionally client-rendered because it loads its
// protected data after the custom bg_session is restored. It is allowed to
// stream after navigation instead of being checked as an instant static shell.
export const instant = false;

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
