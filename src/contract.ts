import { z } from 'zod'

export const InvitePublicConfig = z.object({
	requireInvite: z.boolean(),
})
export type InvitePublicConfig = z.infer<typeof InvitePublicConfig>

export const InviteUser = z.object({
	id: z.string(),
	handle: z.string(),
	displayName: z.string(),
})

export const InviteItem = z.object({
	id: z.string(),
	code: z.string(),
	note: z.string(),
	maxUses: z.number().int(),
	usedCount: z.number().int(),
	expiresAt: z.string().nullable(),
	revokedAt: z.string().nullable(),
	createdAt: z.string(),
	active: z.boolean(),
	creator: InviteUser.nullable(),
	canRevoke: z.boolean(),
})
export type InviteItem = z.infer<typeof InviteItem>

export const InviteList = z.object({
	items: z.array(InviteItem),
	total: z.number().int(),
	pageSize: z.number().int(),
	canCreate: z.boolean(),
	canManage: z.boolean(),
	requireInvite: z.boolean(),
	publicOrigin: z.string().nullable(),
	defaults: z.object({
		maxUses: z.number().int(),
		expireDays: z.number().int(),
	}),
})
export type InviteList = z.infer<typeof InviteList>
