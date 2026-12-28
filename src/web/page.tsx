import { useLingui } from '@lingui/react'
import {
	defineWebPluginPage,
	useExtAction,
	useViewer,
	type WebPluginPageProps,
} from '@pluxum/sdk/web'
import {
	Button,
	ConfirmDialog,
	EmptyState,
	FormError,
	IconButton,
	Notice,
	PageHeader,
	Pager,
	Panel,
	Tag,
	TextInputField,
	Timestamp,
} from '@pluxum/ui'
import { Ban, Check, Copy, Ticket } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'

import type { InviteItem, InviteList } from '../contract.ts'
import { EXT_ID, NOTE_MAX } from '../shared.ts'

type PageData = InviteList & Readonly<{ page: number }>

export const invitesPage = defineWebPluginPage<PageData>({
	path: '/invites',
	loader: async ({ api, i18n, page }) => {
		const list = api.orThrow(await api.call<InviteList>(`/ext/${EXT_ID}/list?page=${page}`))
		return {
			title: i18n._('invites.title'),
			description: i18n._('invites.about'),
			data: { ...list, page },
		}
	},
	component: InvitesPage,
})

function InvitesPage({ data }: WebPluginPageProps<PageData>) {
	const { _ } = useLingui()
	const viewer = useViewer()
	if (!viewer?.user) {
		return (
			<>
				<PageHeader title={_('invites.title')} description={_('invites.about')} />
				<Notice>{_('invites.login')}</Notice>
			</>
		)
	}
	return (
		<>
			<PageHeader title={_('invites.title')} description={_('invites.about')} />
			{!data.requireInvite && <Notice tone="info">{_('invites.optional_notice')}</Notice>}
			{data.canCreate && <CreateInviteForm defaults={data.defaults} />}
			{data.items.length === 0 ? (
				<EmptyState icon={Ticket} title={_('invites.empty')} />
			) : (
				<Panel as="ul" className="invites-list">
					{data.items.map((item) => (
						<InviteRow key={item.id} item={item} publicOrigin={data.publicOrigin} />
					))}
				</Panel>
			)}
			<Pager page={data.page} pageSize={data.pageSize} total={data.total} />
		</>
	)
}

function CreateInviteForm({
	defaults,
}: {
	defaults: Readonly<{ maxUses: number; expireDays: number }>
}) {
	const { _ } = useLingui()
	const action = useExtAction(EXT_ID)
	const [note, setNote] = useState('')
	const [maxUses, setMaxUses] = useState(String(defaults.maxUses))
	const [expireDays, setExpireDays] = useState(String(defaults.expireDays))

	const submit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		if (action.busy) return
		action.submit('create', {
			note: note.trim(),
			maxUses: Number(maxUses) || defaults.maxUses,
			expireDays: Number.isFinite(Number(expireDays)) ? Number(expireDays) : defaults.expireDays,
		})
	}

	const createdKey = createdId(action.data)
	useEffect(() => {
		if (createdKey !== 'new') setNote('')
	}, [createdKey])

	return (
		<Panel className="invites-form-panel">
			<form key={createdKey} onSubmit={submit} className="invites-form">
				<div className="invites-form-grid">
					<TextInputField
						name="note"
						label={_('invites.note_label')}
						placeholder={_('invites.note_placeholder')}
						defaultValue={note}
						onValueChange={setNote}
						maxLength={NOTE_MAX}
					/>
					<TextInputField
						name="maxUses"
						type="text"
						pattern="[0-9]*"
						label={_('invites.max_uses')}
						defaultValue={maxUses}
						onValueChange={setMaxUses}
					/>
					<TextInputField
						name="expireDays"
						type="text"
						pattern="[0-9]*"
						label={_('invites.expire_days')}
						defaultValue={expireDays}
						onValueChange={setExpireDays}
					/>
				</div>
				<FormError message={action.error} />
				<Button type="submit" tone="primary" isDisabled={action.busy} isPending={action.busy}>
					{_('invites.create')}
				</Button>
			</form>
		</Panel>
	)
}

function InviteRow({
	item,
	publicOrigin,
}: {
	item: InviteItem
	publicOrigin: string | null
}) {
	const { _ } = useLingui()
	const action = useExtAction(EXT_ID)
	const [copied, setCopied] = useState(false)
	const [confirmOpen, setConfirmOpen] = useState(false)
	const revoking = useRef(false)

	useEffect(() => {
		if (!revoking.current || action.busy) return
		revoking.current = false
		if (!action.error) setConfirmOpen(false)
	}, [action.busy, action.error])

	const copyInviteLink = async () => {
		const origin =
			publicOrigin ?? (typeof window !== 'undefined' ? window.location.origin : '')
		const url = `${origin}/login?mode=register&invite=${encodeURIComponent(item.code)}`
		try {
			await navigator.clipboard.writeText(url)
			setCopied(true)
			setTimeout(() => setCopied(false), 1800)
		} catch {
			// Clipboard unavailable
		}
	}

	const statusTone = item.active ? 'success' : item.revokedAt ? 'danger' : 'neutral'
	const statusLabel = item.active
		? _('invites.status_active')
		: item.revokedAt
			? _('invites.status_revoked')
			: item.usedCount >= item.maxUses
				? _('invites.status_used')
				: _('invites.status_expired')

	return (
		<li className="invites-row">
			<div className="invites-row-main">
				<div className="invites-code-line">
					<code className="invites-code">{item.code}</code>
					<Tag tone={statusTone}>{statusLabel}</Tag>
					<span className="invites-meta">
						{item.usedCount} / {item.maxUses}
					</span>
				</div>
				{item.note && <p className="invites-note">{item.note}</p>}
				<p className="invites-meta">
					<Timestamp iso={item.createdAt} />
					{item.expiresAt && (
						<>
							{' · '}
							{_('invites.expires_prefix')} <Timestamp iso={item.expiresAt} />
						</>
					)}
				</p>
			</div>
			<div className="invites-row-actions">
				{item.active && (
					<IconButton
						label={copied ? _('invites.copied') : _('invites.copy_link')}
						onPress={() => void copyInviteLink()}
					>
						{copied ? <Check aria-hidden /> : <Copy aria-hidden />}
					</IconButton>
				)}
				{item.canRevoke && (
					<>
						<IconButton
							label={_('invites.revoke')}
							isDisabled={action.busy}
							onPress={() => setConfirmOpen(true)}
						>
							<Ban aria-hidden />
						</IconButton>
						<ConfirmDialog
							isOpen={confirmOpen}
							onOpenChange={(open) => {
								if (!action.busy) setConfirmOpen(open)
							}}
							title={_('invites.revoke_confirm')}
							confirmLabel={_('invites.revoke')}
							confirmTone="danger"
							isPending={action.busy}
							error={action.error}
							onConfirm={() => {
								if (action.busy) return
								revoking.current = true
								action.submit('revoke', { id: item.id })
							}}
						/>
					</>
				)}
			</div>
		</li>
	)
}

function createdId(data: unknown): string {
	if (typeof data !== 'object' || data === null || !('value' in data)) return 'new'
	const { value } = data
	if (typeof value !== 'object' || value === null || !('id' in value)) return 'new'
	return String(value.id)
}
