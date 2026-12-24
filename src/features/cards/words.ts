import type { CardKind, CardOffReason, CardPart, LockedCardPicture, TeamCard, TeamCheck } from '../../api/types'

/* What the codes of a salon's card mean, in the team's words (backend part-c: designs, lines, reasons). */

export const KIND_WORDS: Record<CardKind, string> = { NEXT_VISIT: 'Next-visit card', BIRTHDAY: 'Birthday card', NEW_PEOPLE: 'Ad to new people' }

const DESIGNS = ["Owner's own picture", 'Poster', 'Chair', 'Arch', 'Quiet', 'Mirror', 'Marigold', 'Vanity', 'Poles', 'Gold']
const AD_DESIGNS: Record<number, string> = { 20: 'My salon', 21: 'Our prices' }
export const designName = (n: number) => DESIGNS[n] ?? AD_DESIGNS[n] ?? `Design ${n}`

/** The ready lines as the apps write them in English. */
const LINES: Record<string, string> = {
  CHAIR: 'Your chair is waiting.',
  SOON: 'See you soon.',
  FRESH: 'Time for a fresh look?',
  SERVICES: "(The salon's services.) Book your time.",
  APPOINT: 'By appointment.',
  BRIDAL: 'Bridal and function bookings open.',
  RELAX: 'Time to relax?',
  WARM: 'Warm wishes',
  YEAR: 'Wishing you a lovely year',
  NEW_HERE: 'New here? Come and see us.',
  BOOK_FIRST: 'Book your time before you come.',
}

/** The words on the card: his own, else the ready line (its code when we don't know it), else none. */
export function cardWords(c: TeamCard): { label: string; text: string } | null {
  if (c.words) return { label: "Owner's words", text: c.words }
  if (c.line) return { label: 'Ready line', text: LINES[c.line] ?? c.line }
  return null
}

export const OFF_REASONS: Record<CardOffReason, string> = {
  PICTURE: "The picture isn't right to show",
  WORDS: "The words aren't right to show",
  LINK: "The video or page it links to isn't right to show",
  RULES: 'It is against our rules for cards',
}

/** The reasons that fit this card (the backend refuses PICTURE, WORDS or LINK for a card without one). */
export function offReasons(c: TeamCard): CardOffReason[] {
  return (['PICTURE', 'WORDS', 'LINK', 'RULES'] as const).filter(
    (r) => (r !== 'PICTURE' || c.photoUrl !== null) && (r !== 'WORDS' || c.words !== null) && (r !== 'LINK' || c.link !== null),
  )
}

export const PART_WORDS: Record<CardPart, string> = { PICTURE: 'Picture', WORDS: 'Words' }

export const WHY_WORDS: Record<TeamCheck['why'], string> = {
  ASKED: 'The owner says our refusal is a mistake.',
  NO_ANSWER: "The check couldn't be done for a day.",
  SPEAKS: 'The picture or words talk to the checker: look with care.',
  HIDDEN: 'Another card of his is hidden and not decided yet. Look at that one first.',
  QR_CODE: 'Many corner marks, as a QR code has: look whether a real code is among them.',
  TAKEN_OFF: 'The check found nothing, but we took a picture or words of this salon off in the last 30 days: compare.',
}

export const LOCKED_WHY: Record<LockedCardPicture['why'], string> = {
  CHILD: 'May be a sexual picture of a child.',
  NO_LOOK: 'The AI refused to look at it; that proves nothing about the owner.',
  TEAM: 'Our team locked it.',
}

/** What is asked once before a picture is locked away. */
export const LOCK_ASK = 'Only for what may be a sexual picture of a child. Nobody can open it any more, and the super admins are told.'

const BOTH: CardPart[] = ['PICTURE', 'WORDS']
const PICTURE: CardPart[] = ['PICTURE']

/** Why a picture or words can't go on a card (backend CardRefusal), with the parts each can be said of. */
const REFUSALS: Array<{ code: string; parts: CardPart[]; text: string }> = [
  { code: 'SEXUAL', parts: BOTH, text: "Not decent enough to show" },
  { code: 'HATEFUL', parts: BOTH, text: 'May hurt or insult people' },
  { code: 'VIOLENT', parts: BOTH, text: 'Shows something violent' },
  { code: 'FAMOUS_PERSON', parts: PICTURE, text: 'A poster or picture of a star' },
  { code: 'CONTACT', parts: BOTH, text: 'A phone number or an address' },
  { code: 'OTHER_AD', parts: BOTH, text: 'Advertises something else than the salon' },
  { code: 'COPIED', parts: PICTURE, text: 'Looks taken from a website or another page' },
  { code: 'OTHER_SALON', parts: BOTH, text: 'Names another salon' },
  { code: 'QR_CODE', parts: PICTURE, text: 'Has a QR code' },
  { code: 'TOO_DARK', parts: PICTURE, text: 'Too dark to be sure what it shows' },
  { code: 'NOT_CLEAR', parts: PICTURE, text: "Isn't clear, or too far away" },
  { code: 'PRICE', parts: BOTH, text: 'A price or a discount: it belongs in Offers' },
  { code: 'UNSURE', parts: BOTH, text: "Couldn't be sure it's right to show" },
  { code: 'OTHER', parts: BOTH, text: "Isn't right to show on a card" },
]

export const refusalsFor = (part: CardPart) => REFUSALS.filter((r) => r.parts.includes(part))
export const refusalText = (code: string) => REFUSALS.find((r) => r.code === code)?.text ?? code

export const PROBLEMS: Record<string, string> = { CREDIT: 'no credit left', KEY: 'the key is refused', MODEL: 'the model is refused' }
