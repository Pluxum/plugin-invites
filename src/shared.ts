export const EXT_ID = 'invites'
export const PERM_CREATE = 'invites.create'
export const PERM_MANAGE = 'invites.manage'
export const NOTE_MAX = 120
export const PAGE_SIZE = 30

export function normalizeInviteCode(raw: string | undefined): string {
	return (raw ?? '').trim().toUpperCase().replaceAll(/\s+/g, '')
}
