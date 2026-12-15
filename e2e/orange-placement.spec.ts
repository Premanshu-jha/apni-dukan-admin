import { atDashboard, expect, expectOrangePlacement, test } from './helpers'

/** Where each orange goes (design-spec), on the admin's main list views, at 360 px: at most one main-orange fill each. */
test.use({ viewport: { width: 360, height: 800 } })

for (const [path, heading] of [
  ['/', 'Businesses'],
  ['/tickets', 'Support tickets'],
  ['/team', 'Team'],
  ['/support', 'Strikes'],
  ['/more', 'More'],
] as const)
  test(`${heading} (${path}): at most one main-orange fill`, async ({ page, context, api }) => {
    for (const subject of ['Offer not applied', 'Refund for SB12']) api.addTicket({ subject })
    await atDashboard(page, context, api)
    await page.goto(path)
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await expectOrangePlacement(page)
  })
