import { randomBytes } from 'node:crypto'
import { failure, isEntityId, type Principal } from '@pluxum/domain'
import { definePlugin, type AuthGuardContext, type AuthGuardRejection } from '@pluxum/sdk'
import type {} from '@pluxum/sdk/forum'
import { Result } from 'better-result'
import { and, count, desc, eq, gt, isNull, lt, or, sql } from 'drizzle-orm'
import { z } from 'zod'

import { InviteItem, InviteList, InvitePublicConfig } from './contract.ts'
import { inviteRedemptions, invites, tables } from './database.ts'
import { EXT_ID, NOTE_MAX, normalizeInviteCode, PAGE_SIZE, PERM_CREATE, PERM_MANAGE } from './shared.ts'

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

function generateInviteCode(): string {
	const bytes = randomBytes(8)
	let raw = ''
	for (const byte of bytes) {
		raw += CODE_ALPHABET[byte % CODE_ALPHABET.length]
	}
	return `PLX-${raw.slice(0, 4)}-${raw.slice(4, 8)}`
}

export const InvitesConfig = z.object({
	requireInvite: z
		.boolean()
		.default(true)
		.meta({
			title: '注册必须填写邀请码',
			description: '开启后，邮箱密码注册必须提供有效邀请码（首次初始化管理员不受限制）',
			'x-ui': { widget: 'switch' },
			'x-i18n': {
				en: {
					title: 'Require invite code on sign-up',
					description:
						'When enabled, new email/password registrations require a valid invite code (initial admin setup is exempt).',
				},
				'pt-PT': {
					title: 'Exigir código de convite no registo',
					description:
						'Quando ativo, novos registos requerem um código de convite válido (exceto a configuração inicial de administrador).',
				},
			},
		}),
	defaultMaxUses: z
		.number()
		.int()
		.min(1)
		.max(1000)
		.default(1)
		.meta({
			title: '默认可用次数',
			description: '新建邀请码时的默认最大使用人数',
			'x-i18n': {
				en: { title: 'Default max uses', description: 'Default usage limit for new invite codes.' },
				'pt-PT': {
					title: 'Usos máximos predefinidos',
					description: 'Limite predefinido de utilizações para novos códigos.',
				},
			},
		}),
	defaultExpireDays: z
		.number()
		.int()
		.min(0)
		.max(365)
		.default(7)
		.meta({
			title: '默认有效天数',
			description: '0 表示永不过期',
			'x-i18n': {
				en: { title: 'Default expiration (days)', description: '0 means never expires.' },
				'pt-PT': { title: 'Validade predefinida (dias)', description: '0 significa sem expiração.' },
			},
		}),
	maxActivePerMember: z
		.number()
		.int()
		.min(1)
		.max(100)
		.default(10)
		.meta({
			title: '普通成员有效邀请码上限',
			description: '持有 invites.manage 权限的管理员不受此上限限制',
			'x-i18n': {
				en: {
					title: 'Max active invites per member',
					description: 'Staff holding invites.manage are exempt from this cap.',
				},
				'pt-PT': {
					title: 'Máximo de convites ativos por membro',
					description: 'Administradores com invites.manage estão isentos deste limite.',
				},
			},
		}),
})

export type InvitesConfig = z.infer<typeof InvitesConfig>

const ListInput = z.object({
	page: z.coerce.number().int().min(1).max(10_000).default(1),
	limit: z.coerce.number().int().min(1).max(PAGE_SIZE).default(PAGE_SIZE),
})

const CreateInput = z.object({
	note: z.string().trim().max(NOTE_MAX).default(''),
	maxUses: z.coerce.number().int().min(1).max(1000).optional(),
	expireDays: z.coerce.number().int().min(0).max(365).optional(),
})

const RevokeInput = z.object({
	id: z.uuid(),
})

export default class InvitesPlugin extends definePlugin({
	id: 'invites',
	inject: ['forum', 'api'],
	config: InvitesConfig,
	database: tables,
}) {
	override setup(): void {
		this.forum.registerUiSlots({ id: EXT_ID, slots: ['auth.register'] })
		this.forum.registerPermissions({
			id: EXT_ID,
			label: '邀请码',
			labelI18n: { en: 'Invites', 'pt-PT': 'Convites' },
			nodes: [
				{
					node: PERM_CREATE,
					label: '创建邀请码',
					labelI18n: { en: 'Create invite codes', 'pt-PT': 'Criar códigos de convite' },
					description: '允许生成并分享自己的邀请码',
					descriptionI18n: {
						en: 'Create and share personal invite codes.',
						'pt-PT': 'Criar e partilhar códigos de convite pessoais.',
					},
					default: 'admin',
				},
				{
					node: PERM_MANAGE,
					label: '管理全部邀请码',
					labelI18n: { en: 'Manage all invite codes', 'pt-PT': 'Gerir todos os convites' },
					description: '查看并吊销全站所有邀请码，且不受数量上限约束',
					descriptionI18n: {
						en: 'View and revoke any invite code on the forum without active limits.',
						'pt-PT': 'Ver e revogar qualquer convite do fórum sem limite ativo.',
					},
					default: 'admin',
				},
			],
		})

		this.forum.registerPaletteCommands({
			id: EXT_ID,
			commands: [
				{
					id: 'open',
					label: '邀请码管理',
					labelI18n: { en: 'Invite codes', 'pt-PT': 'Códigos de convite' },
					keywords: ['invite', 'invites', '邀请码', '注册'],
					href: '/invites',
					signedIn: true,
					permission: PERM_CREATE,
				},
			],
		})

		this.forum.registerAuthGuard({
			id: EXT_ID,
			check: (context) => this.checkRegistration(context),
			afterRegister: (context) => this.recordRedemption(context),
			rollbackRegister: (context) => this.rollbackReservation(context),
		})

		this.forum.registerUserRemoval({
			id: `${EXT_ID}.removal`,
			remove: async ({ userId, ghostId }) => {
				await this.ctx.db.delete(inviteRedemptions).where(eq(inviteRedemptions.userId, userId))
				await this.ctx.db
					.update(invites)
					.set({ createdBy: ghostId })
					.where(eq(invites.createdBy, userId))
			},
		})

		this.api.registerExtAction({
			extId: EXT_ID,
			action: 'config',
			method: 'GET',
			login: false,
			input: z.object({}),
			output: InvitePublicConfig,
			handle: async () => Result.ok({ requireInvite: this.ctx.config.requireInvite }),
		})

		this.api.registerExtAction({
			extId: EXT_ID,
			action: 'list',
			method: 'GET',
			login: true,
			input: ListInput,
			output: InviteList,
			handle: ({ principal, input }) => this.list(principal, input.page, input.limit),
		})

		this.api.registerExtAction({
			extId: EXT_ID,
			action: 'create',
			method: 'POST',
			login: true,
			rate: { limit: 20, windowSeconds: 3600, bucket: 'actions' },
			input: CreateInput,
			output: InviteItem,
			handle: ({ principal, input }) => this.create(principal, input),
		})

		this.api.registerExtAction({
			extId: EXT_ID,
			action: 'revoke',
			method: 'POST',
			login: true,
			input: RevokeInput,
			output: z.object({ id: z.string() }),
			handle: ({ principal, input }) => this.revoke(principal, input.id),
		})
	}

	private async checkRegistration(
		context: AuthGuardContext,
	): Promise<AuthGuardRejection | undefined> {
		if (context.action !== 'register') return undefined
		if (context.initialAdmin === true) return undefined

		const code = normalizeInviteCode(context.fields.code)
		if (code === '') {
			if (!this.ctx.config.requireInvite) return undefined
			return {
				code: 'forbidden',
				message: '注册需要有效邀请码 / A valid invite code is required to sign up.',
			}
		}

		const now = new Date()
		const [reserved] = await this.ctx.db
			.update(invites)
			.set({ usedCount: sql`${invites.usedCount} + 1` })
			.where(
				and(
					eq(invites.code, code),
					isNull(invites.revokedAt),
					or(isNull(invites.expiresAt), gt(invites.expiresAt, now)),
					lt(invites.usedCount, invites.maxUses),
				),
			)
			.returning({ id: invites.id })

		if (!reserved) {
			return {
				code: 'forbidden',
				message: '邀请码无效、已用完或已过期 / Invite code is invalid, exhausted, or expired.',
			}
		}
		return undefined
	}

	private async recordRedemption(
		context: AuthGuardContext & Readonly<{ userId: string }>,
	): Promise<void> {
		const code = normalizeInviteCode(context.fields.code)
		if (code === '') return
		const [row] = await this.ctx.db
			.select({ id: invites.id })
			.from(invites)
			.where(eq(invites.code, code))
		if (!row) return
		await this.ctx.db
			.insert(inviteRedemptions)
			.values({ inviteId: row.id, userId: context.userId })
			.onConflictDoNothing()
	}

	private async rollbackReservation(context: AuthGuardContext): Promise<void> {
		const code = normalizeInviteCode(context.fields.code)
		if (code === '') return
		await this.ctx.db
			.update(invites)
			.set({ usedCount: sql`GREATEST(${invites.usedCount} - 1, 0)` })
			.where(eq(invites.code, code))
	}

	private async list(principal: Principal, page: number, limit: number) {
		const { userId } = principal
		if (userId === null) return Result.err(failure('unauthenticated', 'auth.required'))
		const canManage = this.forum.can(principal, PERM_MANAGE)
		const canCreate = canManage || this.forum.can(principal, PERM_CREATE)
		if (!canCreate && !canManage) {
			return Result.err(failure('forbidden', 'permission.denied'))
		}
		const where = canManage ? undefined : eq(invites.createdBy, userId)
		const [rows, totals] = await Promise.all([
			this.ctx.db
				.select()
				.from(invites)
				.where(where)
				.orderBy(desc(invites.createdAt), invites.id)
				.limit(limit)
				.offset((page - 1) * limit),
			this.ctx.db.select({ total: count() }).from(invites).where(where),
		])
		return Result.ok({
			items: await this.present(principal, rows),
			total: totals[0]?.total ?? 0,
			pageSize: limit,
			canCreate,
			canManage,
			requireInvite: this.ctx.config.requireInvite,
			publicOrigin: this.api.publicOrigin(),
			defaults: {
				maxUses: this.ctx.config.defaultMaxUses,
				expireDays: this.ctx.config.defaultExpireDays,
			},
		})
	}

	private async create(principal: Principal, input: z.infer<typeof CreateInput>) {
		const { userId } = principal
		if (userId === null) return Result.err(failure('unauthenticated', 'auth.required'))
		const canManage = this.forum.can(principal, PERM_MANAGE)
		if (!canManage && !this.forum.can(principal, PERM_CREATE)) {
			return Result.err(failure('forbidden', 'permission.denied'))
		}

		const now = new Date()
		if (!canManage) {
			const [activeCount] = await this.ctx.db
				.select({ total: count() })
				.from(invites)
				.where(
					and(
						eq(invites.createdBy, userId),
						isNull(invites.revokedAt),
						or(isNull(invites.expiresAt), gt(invites.expiresAt, now)),
						lt(invites.usedCount, invites.maxUses),
					),
				)
			if ((activeCount?.total ?? 0) >= this.ctx.config.maxActivePerMember) {
				return Result.err({
					code: 'conflict' as const,
					message: '已达到有效邀请码数量上限 / Active invite code limit reached.',
				})
			}
		}

		const maxUses = input.maxUses ?? this.ctx.config.defaultMaxUses
		const expireDays = input.expireDays ?? this.ctx.config.defaultExpireDays
		const expiresAt = expireDays > 0 ? new Date(now.getTime() + expireDays * 86_400_000) : null
		const code = generateInviteCode()
		const rows = await this.ctx.db
			.insert(invites)
			.values({
				code,
				createdBy: userId,
				note: input.note,
				maxUses,
				expiresAt,
			})
			.returning()
		const [item] = await this.present(principal, rows)
		if (!item) throw new Error('The created invite code was not returned')
		return Result.ok(item)
	}

	private async revoke(principal: Principal, id: string) {
		const { userId } = principal
		if (userId === null) return Result.err(failure('unauthenticated', 'auth.required'))
		const [row] = await this.ctx.db.select().from(invites).where(eq(invites.id, id))
		if (!row) return Result.err(failure('not_found', 'route.not_found'))
		if (row.createdBy !== userId && !this.forum.can(principal, PERM_MANAGE)) {
			return Result.err(failure('forbidden', 'permission.denied'))
		}
		if (row.revokedAt === null) {
			await this.ctx.db
				.update(invites)
				.set({ revokedAt: new Date() })
				.where(eq(invites.id, id))
		}
		return Result.ok({ id })
	}

	private async present(
		viewer: Principal,
		rows: readonly (typeof invites.$inferSelect)[],
	): Promise<InviteItem[]> {
		const now = Date.now()
		const canManage = this.forum.can(viewer, PERM_MANAGE)
		const creatorIds = [...new Set(rows.map((r) => r.createdBy))].filter(isEntityId)
		const creators = new Map(
			await Promise.all(
				creatorIds.map(async (id) => {
					const found = await this.forum.getUser(id, viewer)
					return [id, found.isOk() ? found.value : null] as const
				}),
			),
		)
		return rows.map((row) => {
			const creator = creators.get(row.createdBy)
			const expired = row.expiresAt !== null && row.expiresAt.getTime() <= now
			const active = row.revokedAt === null && !expired && row.usedCount < row.maxUses
			return {
				id: row.id,
				code: row.code,
				note: row.note,
				maxUses: row.maxUses,
				usedCount: row.usedCount,
				expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
				revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
				createdAt: row.createdAt.toISOString(),
				active,
				creator: creator
					? { id: creator.id, handle: creator.handle, displayName: creator.displayName }
					: null,
				canRevoke: active && (canManage || viewer.userId === row.createdBy),
			}
		})
	}
}
