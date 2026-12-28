import { useLingui } from '@lingui/react'
import type { AuthSlotProps } from '@pluxum/sdk/web'
import { getForumJson, TextInputField } from '@pluxum/ui'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import type { InvitePublicConfig } from '../contract.ts'
import { EXT_ID } from '../shared.ts'

export function InviteRegisterField({ initialAdmin }: AuthSlotProps) {
	const { _ } = useLingui()
	const [code, setCode] = useState('')
	const [fromUrl, setFromUrl] = useState(false)

	useEffect(() => {
		const param = new URLSearchParams(window.location.search).get('invite')?.trim()
		if (param) {
			setCode(param.toUpperCase())
			setFromUrl(true)
		}
	}, [])

	const configQuery = useQuery({
		queryKey: [EXT_ID, 'config'],
		queryFn: ({ signal }) => getForumJson<InvitePublicConfig>(`/ext/${EXT_ID}/config`, signal),
		staleTime: 60_000,
	})

	if (initialAdmin) return null
	const required = configQuery.data?.requireInvite === true
	if (!required && !fromUrl) return null

	return (
		<TextInputField
			key={fromUrl ? `prefill:${code}` : 'manual'}
			name={`ext.${EXT_ID}.code`}
			label={required ? _('invites.field_required') : _('invites.field_optional')}
			placeholder="PLX-XXXX-XXXX"
			defaultValue={code}
			onValueChange={setCode}
			required={required}
			maxLength={64}
		/>
	)
}
