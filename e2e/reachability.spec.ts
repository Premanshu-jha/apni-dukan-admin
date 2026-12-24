import { expect, signedIn, test } from './helpers'

/** Seeing everything: every ticket, follow-up, lead change and agent's businesses can be reached. */

test("a super admin opens one field agent's businesses from the Team page, and back to everyone's", async ({ page, context, api }) => {
  api.addShop({ name: 'Waiting Salon', type: 'SALON', status: 'PENDING_VISIT' })
  api.addShop({ name: 'Waiting Shop', type: 'KIRANA', status: 'PENDING_VISIT' })
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/team')
  // The count says which lists it is in (first visits and re-checks, salons and shops), each with its own count
  const ravi = page.getByRole('list', { name: 'Team' }).getByRole('listitem').filter({ hasText: 'Ravi Field' })
  const n = api.shops.filter((s) => s.type === 'SALON' && s.status === 'PENDING_VISIT' && (s.assignedTo as { id: string } | null)?.id === 'u5').length
  const salons = `${n} ${n === 1 ? 'salon check' : 'salon checks'}`
  await expect(ravi.getByRole('link', { name: salons })).toHaveAttribute('href', '/shops?type=SALON&group=FIRST_VISIT&who=u5')
  await expect(ravi.getByRole('link', { name: '1 shop check' })).toHaveAttribute('href', '/shops?type=KIRANA&group=FIRST_VISIT&who=u5')
  await expect(ravi.getByRole('link', { name: /re-checks/ })).toHaveCount(0)
  await ravi.getByRole('link', { name: salons }).click()
  await expect(page).toHaveURL(/who=u5/)
  await expect(page.getByText("Showing Ravi Field's businesses.")).toBeVisible()
  // The banner comes from the address, so it can show before the list's request goes: wait for the request
  await expect.poll(() => api.calls.some((c) => c.path.includes('assignedTo=u5'))).toBe(true)
  await page.getByRole('button', { name: "Show everyone's" }).click()
  await expect(page).not.toHaveURL(/who=/)
})

test('every ticket of one person can be reached page by page', async ({ page, context, api }) => {
  for (let i = 0; i < 55; i++) api.addTicket({ subject: `Question ${i}`, createdAt: new Date(Date.now() - (i + 1) * 60_000).toISOString() })
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/tickets?requester=c1')
  await expect(page.getByText(/Every ticket from Ravi Customer/)).toBeVisible()
  await expect(page.getByText('Question 49', { exact: true })).toBeVisible()
  await expect(page.getByText('Question 50', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Show more tickets' }).click()
  await expect(page.getByText('Question 54', { exact: true })).toBeVisible()
})

test('every follow-up can be reached, and the count says when there are more', async ({ page, context, api }) => {
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
  for (let i = 0; i < 205; i++) {
    api.leads.saved.set(`mb-f${String(i).padStart(3, '0')}`, {
      mapboxId: `mb-f${String(i).padStart(3, '0')}`, pincode: '500072', status: 'CALLED', note: `Lead ${i}`, assignedTo: 'u1', followUpOn: today,
      name: `Salon ${i}`, phone: null, latitude: 17.49, longitude: 78.41, whatsappOk: false, version: 0,
      updatedAt: new Date().toISOString(), updatedBy: 'u1',
    })
  }
  await signedIn(context, api, 'SUPER_ADMIN')
  await page.goto('/leads?view=due')
  await expect(page.getByRole('tab', { name: 'Follow-ups (200+)' })).toBeVisible()
  await expect(page.getByText('Salon 204', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Show more follow-ups' }).click()
  await expect(page.getByText('Salon 204', { exact: true })).toBeVisible()
})
