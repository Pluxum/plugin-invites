import { defineWebPlugins } from '@pluxum/sdk/web'

import { EXT_ID } from './shared.ts'
import { invitesPage } from './web/page.tsx'
import { InviteRegisterField } from './web/register-slot.tsx'

export const webPlugins = defineWebPlugins({
	[EXT_ID]: {
		slots: { 'auth.register': InviteRegisterField },
		pages: [invitesPage],
	},
})
