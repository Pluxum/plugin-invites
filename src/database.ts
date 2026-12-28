import { pluginSchema } from '@pluxum/sdk'
import { index, integer, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'

export const schema = pluginSchema('invites')

export const invites = schema.table(
	'invites',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		code: text('code').notNull(),
		createdBy: text('created_by').notNull(),
		note: text('note').default('').notNull(),
		maxUses: integer('max_uses').default(1).notNull(),
		usedCount: integer('used_count').default(0).notNull(),
		expiresAt: timestamp('expires_at', { withTimezone: true }),
		revokedAt: timestamp('revoked_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex('invites_code_idx').on(table.code),
		index('invites_created_by_idx').on(table.createdBy, table.createdAt),
	],
)

export const inviteRedemptions = schema.table(
	'invite_redemptions',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		inviteId: uuid('invite_id')
			.notNull()
			.references(() => invites.id, { onDelete: 'cascade' }),
		userId: text('user_id').notNull(),
		redeemedAt: timestamp('redeemed_at', { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex('invite_redemptions_user_idx').on(table.userId),
		index('invite_redemptions_invite_idx').on(table.inviteId, table.redeemedAt),
	],
)

export const tables = { invites, inviteRedemptions }
