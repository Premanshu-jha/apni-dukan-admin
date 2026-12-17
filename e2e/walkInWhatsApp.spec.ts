import type { BrowserContext } from '@playwright/test'
import { expect, signedIn, test } from './helpers'
import { MockApi } from './mockApi'

async function asSupport(context: BrowserContext, api: MockApi) {
  await signedIn(context, api, 'ADMIN')
  api.user = { ...api.user, designation: 'SUPPORT', name: 'Neha Support' }
  api.team = api.team.map((m) => (m.userId === api.user.id ? { ...m, designation: 'SUPPORT', pincodes: [], name: 'Neha Support' } : m))
}

const NOT_LIVE = 'WhatsApp reminders 1 hour before: not live yet. No walk-in gets a reminder from us on WhatsApp yet. Birthday wishes and come-back messages start separately, when their messages are set up.'

test("walk-ins' WhatsApp not live yet (backend fix/panel2-kiran): said in More, Call-backs waiting and the walk-in number sheet", async ({ page, context, api }) => {
  await asSupport(context, api)
  const t = api.addWhatsAppTicket({ subject: 'Delete my number' })
  await page.goto('/more')
  await expect(page.getByTestId('walk-in-whatsapp-status')).toHaveText(NOT_LIVE)
  await page.goto('/tickets/callbacks')
  await expect(page.getByTestId('walk-in-whatsapp-status')).toHaveText(NOT_LIVE)
  await page.goto(`/tickets/${t.id}`)
  await page.getByRole('button', { name: "Delete a walk-in's number" }).click()
  await expect(page.getByRole('dialog').getByTestId('walk-in-whatsapp-status')).toHaveText(NOT_LIVE)
})

test("walk-ins' WhatsApp live, on a salon's page; an older backend shows nothing", async ({ page, context, api }) => {
  api.walkInWhatsAppLive = true
  const shop = api.addShop({ name: 'Shine Salon', type: 'SALON', status: 'APPROVED' }, { approvedBefore: true })
  await signedIn(context, api)
  await page.goto(`/shops/${shop.id}`)
  await expect(page.getByRole('region', { name: "Walk-in's number" }).getByTestId('walk-in-whatsapp-status')).toHaveText(
    "WhatsApp reminders 1 hour before: live. Walk-ins get the salon's reminder on WhatsApp an hour before their visit. Birthday wishes and come-back messages start separately, when their messages are set up.",
  )
  api.walkInWhatsAppLive = null
  await page.goto('/more')
  await expect(page.getByRole('heading', { name: 'More' })).toBeVisible()
  await expect(page.getByTestId('walk-in-whatsapp-status')).toHaveCount(0)
})
