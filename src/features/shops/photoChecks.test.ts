import type { ShopLevel, ShopPhoto } from '../../api/types'
import { PHOTO_REASONS } from '../../lib/labels'
import { approveBlocked, marked, otherReasons, ownerToCheck, photoLabel, sentBackAlready, toggleMark, toggleReason } from './photoChecks'

const photo = (id: string, kind: ShopPhoto['kind'], state: ShopPhoto['state'] = 'CHECKING', reasons: ShopPhoto['reasons'] = []): ShopPhoto => ({ id, kind, url: `https://p/${id}`, state, reasons, fromCamera: true })
const all = [photo('o', 'OWNER'), photo('f', 'FRONT'), photo('i1', 'INSIDE'), photo('i2', 'INSIDE')]
const [owner, front, inside] = all
const level = (over: Partial<ShopLevel> = {}): ShopLevel => ({ now: null, requested: null, brandName: null, branchName: null, brand: null, ...over })

it('names each photo; the first inside one is the one customers see first', () => {
  expect(all.map((p) => photoLabel(all, p))).toEqual(['Owner photo', 'Front photo', 'Inside 1, shown first', 'Inside 2'])
})

it('marks and unmarks', () => {
  const m = toggleMark(toggleMark({}, owner), front)
  expect(m).toEqual({ o: [], f: [] })
  expect(toggleMark(m, front)).toEqual({ o: [] })
})

it('takes at most 3 reasons a photo, in the list\'s order', () => {
  let m = toggleMark({}, front)
  for (const r of ['SHAKY', 'TOO_DARK', 'BOARD_NOT_VISIBLE', 'NOT_THIS_SALON'] as const) m = toggleReason(m, front, r)
  expect(m.f).toEqual(['BOARD_NOT_VISIBLE', 'TOO_DARK', 'SHAKY'])
  expect(toggleReason(m, front, 'TOO_DARK').f).toEqual(['BOARD_NOT_VISIBLE', 'SHAKY'])
})

it('offers only the reasons that fit the photo', () => {
  expect(PHOTO_REASONS.INSIDE).not.toContain('BOARD_NOT_VISIBLE')
  expect(PHOTO_REASONS.FRONT).not.toContain('OWNER_PHOTO_UNCLEAR')
  expect(PHOTO_REASONS.OWNER).not.toContain('SHOWS_A_FACE')
})

it('forgets a mark on a photo the owner replaced meanwhile', () => {
  expect(marked(all, { gone: ['SHAKY'], i1: ['SHAKY'] })).toEqual([{ photoId: 'i1', reasons: ['SHAKY'] }])
})

it('says why Approve is off: marked, sent back and not taken again, a brand not linked', () => {
  expect(approveBlocked(all, {}, level())).toBeNull()
  expect(approveBlocked(all, { o: [], f: [] }, level())).toBe('2 photos go back, so Approve is off.')
  expect(approveBlocked([photo('f', 'FRONT', 'SENT_BACK')], {}, level())).toBe("The owner hasn't taken 1 photo again yet, so Approve is off.")
  expect(approveBlocked(all, {}, level({ requested: 'BIG_BRAND' }))).toContain('part of a brand: link the brand below')
  expect(approveBlocked(all, {}, level({ requested: 'BIG_BRAND', brand: { id: 'b', name: 'Looks', branches: 3 } }))).toBeNull()
  expect(approveBlocked(all, {}, level({ requested: 'PREMIUM' }))).toBeNull()
})

it('tells anyone but a super admin that a super admin links the brand', () => {
  expect(approveBlocked(all, {}, level({ requested: 'BIG_BRAND' }), false)).toBe(
    'The owner says this salon is part of a brand: a super admin links the brand, or send it back to have the brand name removed. Then approve.',
  )
  expect(approveBlocked(all, {}, level({ requested: 'BIG_BRAND' }), true)).toContain('link the brand below')
})

it("asks about the owner while their photo waits; with none there is nothing to compare", () => {
  expect(ownerToCheck(all)).toBe(true)
  expect(ownerToCheck([photo('o', 'OWNER', 'OK'), front])).toBe(false)
  expect(ownerToCheck([front])).toBe(false)
})

it('the other reasons leave out the photo ones, unless there is no such photo to mark', () => {
  expect(otherReasons(all)).toEqual(['VIDEO_UNCLEAR', 'ADDRESS_WRONG', 'PIN_WRONG_PLACE', 'SERVICES_MISSING', 'HOURS_MISSING', 'OWNER_NAME', 'OTHER'])
  // 1 to 3 inside photos: one is enough, so the general reason is offered only when there is none to mark
  expect(otherReasons([owner, front, inside])).not.toContain('INSIDE_PHOTOS')
  expect(otherReasons([owner, front])).toContain('INSIDE_PHOTOS')
  expect(otherReasons([owner])).toContain('SHOP_FRONT_PHOTO')
})

it('a lost answer is proven only by the same photos sent back with the same reasons', () => {
  const asked = [{ photoId: 'f', reasons: ['TOO_DARK' as const] }]
  expect(sentBackAlready([photo('f', 'FRONT', 'SENT_BACK', ['TOO_DARK'])], asked)).toBe(true)
  expect(sentBackAlready([photo('f', 'FRONT', 'SENT_BACK', ['SHAKY'])], asked)).toBe(false)
  expect(sentBackAlready([photo('f', 'FRONT')], asked)).toBe(false)
  expect(sentBackAlready([], asked)).toBe(false)
})
