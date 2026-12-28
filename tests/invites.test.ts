import { resolve } from 'node:path'
import type { Principal } from '@pluxum/domain'
import { createTestRuntime, type TestRuntimeHarness } from '@pluxum/runtime/testing'
import { definePlugin, type AuthGuardContribution } from '@pluxum/sdk'
import type { ApiService, ForumService } from '@pluxum/sdk/forum'
import { Result } from 'better-result'
import { afterEach, beforeEach, expect, test } from 'vitest'

import type { InviteItem, InviteList } from '../src/contract.ts'
import InvitesPlugin from '../src/index.ts'
import { PERM_CREATE, PERM_MANAGE } from '../src/shared.ts'

const makeUser = (n: number, roles: readonly string[] = ['member']): Principal => ({
	userId: `00000000-0000-4000-8000-00000000000${n}`,
	roles,
})
const admin = makeUser(1, ['admin'])
const inviter = makeUser(2, ['member'])
const regular = makeUser(3, ['member'])
const invitee = makeUser(4, ['member'])

type Action = Parameters<ApiService['registerExtAction']>[0]
let actions: Map<string, Action>
let authGuard: AuthGuardContribution | undefined
let removeUser: (userId: string) => Promise<void>
let harness: TestRuntimeHarness

class FakeForum extends definePlugin({ id: 'fake-forum', provides: 'forum' }) {
	override setup(): ForumService {
		const used: Partial<ForumService> = {
			registerUiSlots: () => () => {},
			registerPermissions: () => () => {},
			registerPaletteCommands: () => () => {},
			registerAuthGuard: (guard) => {
				authGuard = guard
				return () => {
					authGuard = undefined
				}
			},
			registerUserRemoval: ({ remove }) => {
				removeUser = async (userId) => {
					await remove({ userId, ghostId: '00000000-0000-4000-8000-000000000099' })
				}
				return () => {}
			},
			can: (principal, action) => {
				if (principal.roles.includes('admin')) return true
				if (principal.userId === inviter.userId && action === PERM_CREATE) return true
				if (action === PERM_MANAGE) return false
				return false
			},
			getUser: async (id) => Result.ok({ id, handle: `u${id.at(-1)}`, displayName: `User ${id.at(-1)}` }),
		}
		return used as ForumService
	}
}

class FakeApi extends definePlugin({ id: 'fake-api', provides: 'api' }) {
	override setup(): ApiService {
		const used: Partial<ApiService> = {
			publicOrigin: () => 'https://forum.example.com',
			registerExtAction: (action) => {
				actions.set(action.action, action as unknown as Action)
				return () => {}
			},
		}
		return used as ApiService
	}
}

async function parsed(schema: Action['input'], value: unknown): Promise<unknown> {
	const result = await schema['~standard'].validate(value)
	if (result.issues) throw new Error(result.issues[0]?.message ?? 'invalid')
	return result.value
}

async function call<T>(principal: Principal, name: string, input: unknown = {}) {
	const action = actions.get(name)
	if (!action) throw new Error(`No action "${name}"`)
	const result = await action.handle({
		principal,
		input: await parsed(action.input, input),
		signal: new AbortController().signal,
	})
	return result.isOk()
		? { value: (await parsed(action.output, result.value)) as T }
		: { code: result.error.code }
}

beforeEach(async () => {
	actions = new Map()
	authGuard = undefined
	harness = await createTestRuntime()
	harness.register(FakeForum)
	harness.register(FakeApi)
	harness.register(InvitesPlugin, {
		migrations: resolve(import.meta.dirname, '../migrations'),
		config: { requireInvite: true, maxActivePerMember: 2 },
	})
	await harness.runtime.startAll()
})

afterEach(() => harness.close())

test('enforces invite codes on registration, exempts initialAdmin, and supports rollback', async () => {
	// Missing invite code is blocked
	const missing = await authGuard?.check?.({
		action: 'register',
		email: 'new@example.com',
		clientAddress: '1.2.3.4',
		fields: {},
	})
	expect(missing?.code).toBe('forbidden')

	// Initial admin setup bypasses invite requirement
	const bootstrap = await authGuard?.check?.({
		action: 'register',
		email: 'boss@example.com',
		clientAddress: '1.2.3.4',
		initialAdmin: true,
		fields: {},
	})
	expect(bootstrap).toBeUndefined()

	// Create a single-use invite
	const created = await call<InviteItem>(admin, 'create', { note: 'for friend', maxUses: 1 })
	const code = created.value!.code
	expect(code).toMatch(/^PLX-[A-Z0-9]{4}-[A-Z0-9]{4}$/)

	// Reserve on check, then simulate failure and rollback -> code remains usable!
	const checkCtx = {
		action: 'register' as const,
		email: 'friend@example.com',
		clientAddress: '1.2.3.4',
		fields: { code: code.toLowerCase() },
	}
	expect(await authGuard?.check?.(checkCtx)).toBeUndefined()
	await authGuard?.rollbackRegister?.(checkCtx)

	// Now succeed and record redemption
	expect(await authGuard?.check?.(checkCtx)).toBeUndefined()
	await authGuard?.afterRegister?.({ ...checkCtx, userId: invitee.userId! })

	// Second registration with same 1-use code is refused
	const exhausted = await authGuard?.check?.(checkCtx)
	expect(exhausted?.code).toBe('forbidden')
})

test('enforces permissions, per-member active limits, revocation, and user removal', async () => {
	expect(await call(regular, 'create', {})).toEqual({ code: 'forbidden' })

	const first = await call<InviteItem>(inviter, 'create', { note: 'one' })
	const second = await call<InviteItem>(inviter, 'create', { note: 'two' })
	expect(first.value?.active).toBe(true)
	expect(second.value?.active).toBe(true)

	// Reached maxActivePerMember = 2
	expect(await call(inviter, 'create', { note: 'three' })).toEqual({ code: 'conflict' })

	// Revoking one frees a slot and prevents use
	expect(await call(inviter, 'revoke', { id: first.value!.id })).toEqual({
		value: { id: first.value!.id },
	})
	const revokedCheck = await authGuard?.check?.({
		action: 'register',
		email: 'late@example.com',
		clientAddress: null,
		fields: { code: first.value!.code },
	})
	expect(revokedCheck?.code).toBe('forbidden')

	// Inviter can create again after revoking
	const third = await call<InviteItem>(inviter, 'create', { note: 'three' })
	expect(third.value?.active).toBe(true)

	// Removing inviter preserves invites under ghost without crashing
	await removeUser(inviter.userId!)
	const listed = await call<InviteList>(admin, 'list')
	expect(listed.value?.total).toBe(3)
})
