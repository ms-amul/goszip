import { NextRequest } from 'next/server';
import { getRequestUser } from '@/lib/auth';
import { hasAdminAccess, hasManagementAccess } from '@/lib/badges';

export const ADMIN_USER_FILTER = { $or: [{ role: 'admin' }, { badges: 'queen' }] };

export async function getAdmin(request: NextRequest) {
  const user = await getRequestUser(request);
  return hasAdminAccess(user) ? user : null;
}

export async function getManagementViewer(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user || !hasManagementAccess(user)) return null;
  const isAdmin = hasAdminAccess(user);
  return {
    user,
    isAdmin,
    isModerator: !isAdmin,
  };
}
