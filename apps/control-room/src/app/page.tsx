import { auth } from '@/auth';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';

/**
 * Root route — session + first-run gate.
 * No session → /auth/signin (public page).
 * Session + no synthia_seen cookie → /bienvenida (first-run).
 * Session + cookie → /spheres.
 */
export default async function Home() {
  const session = await auth();
  if (!session) redirect('/auth/signin');
  const store = await cookies();
  const seen = store.get('synthia_seen');
  redirect(seen?.value ? '/spheres' : '/bienvenida');
}
