import type { UserAccount, Committee } from '../../types';

const ADMIN_ROLES = ['Director', 'SystemAdmin', 'MasterAdmin'] as const;

export function canViewCommittees(_user: UserAccount): boolean {
  return true;
}

export function canCreateCommittee(user: UserAccount): boolean {
  return (ADMIN_ROLES as readonly string[]).includes(user.activeRole);
}

export function canEditCommittee(user: UserAccount): boolean {
  return (ADMIN_ROLES as readonly string[]).includes(user.activeRole);
}

export function canDeleteCommittee(user: UserAccount): boolean {
  return user.activeRole === 'MasterAdmin';
}

export function canScheduleMeeting(user: UserAccount, committee: Committee, staffId?: string | null): boolean {
  if ((ADMIN_ROLES as readonly string[]).includes(user.activeRole)) return true;
  if (staffId && (staffId === committee.chairperson_id || staffId === committee.secretary_id)) return true;
  return user.id === committee.chairperson_id || user.id === committee.secretary_id;
}

export function canWriteMinutes(user: UserAccount, committee: Committee, staffId?: string | null): boolean {
  return canScheduleMeeting(user, committee, staffId);
}

/** Whoever runs the committee; without one (standalone item), admins only. Same rule as the action_items policies. */
export function canEditActionItems(user: UserAccount, committee?: Committee, staffId?: string | null): boolean {
  if (committee) return canScheduleMeeting(user, committee, staffId);
  return (ADMIN_ROLES as readonly string[]).includes(user.activeRole);
}

export function canUploadDocuments(user: UserAccount): boolean {
  return (ADMIN_ROLES as readonly string[]).includes(user.activeRole);
}

export function canManageMembers(user: UserAccount): boolean {
  return (ADMIN_ROLES as readonly string[]).includes(user.activeRole);
}
