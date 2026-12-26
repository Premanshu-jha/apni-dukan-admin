import type { PhotoDecision, PhotoReportReason, ShopPhotoOff, PriceGroup, TeamCheck, WomenStaffState } from '../../api/types'
import { rupees } from '../../lib/salon'
import { longDateIst } from '../../lib/time'

/* What the codes of "Salon checks" and the price groups mean, in the team's words. */

export const GROUP_WORDS: Record<PriceGroup, string> = { POCKET: '₹ Pocket-friendly', MID: '₹₹ Mid-range', HIGHER: '₹₹₹ Higher-priced' }
export const groupWords = (g: PriceGroup | null) => (g ? GROUP_WORDS[g] : 'No price group')

/** "up to ₹199 ₹ · ₹200 to ₹499 ₹₹ · ₹500 and more ₹₹₹": below the first number is Pocket-friendly. */
export function rangeWords(r: { midFromPaise: number; higherFromPaise: number }): string {
  return `₹ below ${rupees(r.midFromPaise, false)} · ₹₹ from ${rupees(r.midFromPaise, false)} · ₹₹₹ from ${rupees(r.higherFromPaise, false)}`
}

export const REPORT_WORDS: Record<PhotoReportReason, string> = {
  NUDITY_OR_FAKE: 'Nudity or a faked picture',
  UNDER_18: 'Somebody in it is under 18',
  ME: '"This is me"',
  NOT_THEIRS: "This isn't the salon's work",
  OTHER: 'Something else',
}

/** Why the automatic check left a photo or words to a person. */
export const WHY_PERSON: Record<TeamCheck['why'], string> = {
  ASKED: 'The owner says our refusal is a mistake.',
  NO_ANSWER: "The check couldn't be done.",
  SPEAKS: 'It talks to the checker: look with care.',
  HIDDEN: 'Another of his pictures is hidden and not decided yet.',
  QR_CODE: 'It may hold a QR code.',
  CHILD_SEEN: 'The check says somebody in it is clearly a child. Look before it is shown.',
  TAKEN_OFF: 'The check found nothing, but we took something of this salon off lately: compare.',
}

interface Reason {
  code: string
  text: string
}

const SHARED: Reason[] = [
  { code: 'SEXUAL', text: 'Not decent enough to show' },
  { code: 'HATEFUL', text: 'May hurt or insult people' },
  { code: 'VIOLENT', text: 'Shows something violent' },
  { code: 'CONTACT', text: 'A phone number or an address' },
  { code: 'OTHER_AD', text: 'Advertises something else than a salon' },
  { code: 'PRICE', text: 'A price or a discount: it belongs in Offers' },
  { code: 'OTHER_SALON', text: 'Names another salon' },
  { code: 'UNSURE', text: "Couldn't be sure it's right to show" },
  { code: 'OTHER', text: 'Another reason' },
]

/** Why a work photo can be taken off (backend CardRefusal.ofWorkPhoto). */
export const PHOTO_REFUSALS: Reason[] = [
  { code: 'UNDER_18', text: 'Somebody in it is under 18' },
  { code: 'COPIED', text: 'Taken from a website or another page' },
  { code: 'MADE_WITH_AI', text: 'Made with AI: not the salon\'s work' },
  { code: 'FAMOUS_PERSON', text: 'A poster or picture of a star' },
  { code: 'QR_CODE', text: 'Has a QR code' },
  { code: 'TOO_DARK', text: 'Too dark' },
  { code: 'NOT_CLEAR', text: "Isn't clear, or too far away" },
  ...SHARED,
]

/** Why a photo of the salon itself is taken off. */
export const SHOP_PHOTO_OFF: Array<{ code: ShopPhotoOff; text: string }> = [
  { code: 'NOT_ALLOWED', text: "Nude, faked, or somebody under 18: it can't be shown" },
  { code: 'SHOWS_A_FACE', text: "Shows somebody's face" },
  { code: 'NOT_THIS_SALON', text: "Isn't this salon" },
]

/** "EMAIL: NUDITY_OR_FAKE", as the backend keeps it. */
export function toldText(note: string): string {
  const [how, reason] = note.split(': ')
  const said = REPORT_WORDS[reason as PhotoReportReason]
  return said ? `${TOLD_HOW[how] ?? how}: ${said}` : note
}
/** "NOT_ALLOWED: Email, CLZ-1042", as the backend keeps it. */
export function shopPhotoText(note: string): string {
  const reason = SHOP_PHOTO_OFF.find((r) => note.startsWith(`${r.code}: `))
  return reason ? `${reason.text}. ${note.slice(reason.code.length + 2)}` : note
}
export const TOLD_HOW: Record<string, string> = { APP: 'In the app', EMAIL: 'By email', PHONE: 'By phone', CHAT: 'By chat' }

/** Why an owner's own words can't be shown (CardRefusal of WORDS). */
export const WORDS_REFUSALS: Reason[] = SHARED

export const reasonText = (code: string) => PHOTO_REFUSALS.find((r) => r.code === code)?.text ?? code

export const DECISION_WORDS: Record<string, string> = {
  // Photos
  BACK: 'Fine: on the page',
  FALSE_REPORT: 'The report was false',
  OFF: 'Taken off',
  CANT_TELL: "Couldn't tell: kept off",
  LOCKED: 'Locked away',
  TOLD: 'Somebody told us',
  // Women staff
  HIDDEN: 'Hidden after a complaint',
  TAKEN_OFF: 'Taken off the page',
  // Prices
  ASKED: 'Owner asked',
  EXPLAINED: 'Explained',
  LATER: 'Look again in 30 days',
  // A number
  TAKEN_BACK: 'Number taken off: the owner asked',
  CONFIRMED: "The salon's landline",
  NOT_THEIRS: "Not the salon's landline",
}

export const DECIDED_ABOUT: Record<string, string> = { PHOTO: 'Photo', SHOP_PHOTO: 'Photo of the salon', WORDS: 'Own words', WOMEN: 'Women staff', LANDMARK: 'How to find us', NUMBER: 'Number', PRICES: 'Prices paid' }

export const PHOTO_DONE: Record<PhotoDecision, string> = {
  BACK: 'the photo is on the page.',
  FALSE_REPORT: "the photo is fine. The next reports of whoever told us wrongly come to us first.",
  OFF: 'the photo is taken off. The owner is told.',
  CANT_TELL: 'the photo stays off, with no mark against the salon.',
}

export const WOMEN_STATE: Record<WomenStaffState, string> = { ON: 'Showing', OFF: 'Not ticked', HIDDEN: 'Hidden: waits for us', STOPPED: 'We took it off' }

/** The question our team sends about prices (plan P13): never how many, who or when. */
export const PAID_MORE_QUESTION = 'Some customers told us they paid more than the price shown. Is there a reason?'

/** The ready lines and "Good to know" ticks, as customers read them in English (partner and customer apps' page.json). */
export const READY_LINES: Record<string, string> = {
  ready1: 'We listen first, then we start.',
  ready2: 'We tell you the price before we begin.',
  ready3: 'We start on time.',
  ready4: 'We are patient with children.',
  ready5: 'We love weddings and functions.',
}
export const GOOD_TO_KNOW: Record<string, string> = {
  WOMEN_ONLY: 'Women only',
  WOMEN_ROOM: 'Separate room for women',
  AC: 'AC',
  PARKING: 'Parking',
  CHILDREN: 'Children welcome',
  NO_STEPS: 'No steps at the door',
}

/** "24 June 2027" */
export const keptWords = (until: string) => `Off the page. Kept out of use until ${longDateIst(until)}.`
