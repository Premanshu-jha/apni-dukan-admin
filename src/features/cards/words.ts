import type { CardKind, CardOffReason, CardPart, TeamCard, TeamCheck } from '../../api/types'

/* What the codes of a salon's card mean, in the team's words (backend part-c: designs, lines, reasons). */

export const KIND_WORDS: Record<CardKind, string> = { NEXT_VISIT: 'Next-visit card', BIRTHDAY: 'Birthday card' }

const DESIGNS = ["Owner's own picture", 'Poster', 'Chair', 'Arch', 'Quiet', 'Mirror', 'Marigold', 'Vanity', 'Poles', 'Gold']
export const designName = (n: number) => DESIGNS[n] ?? `Design ${n}`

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
}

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
  { code: 'UNSURE', parts: BOTH, text: "Couldn't be sure it's right to show" },
  { code: 'OTHER', parts: BOTH, text: "Isn't right to show on a card" },
]

export const refusalsFor = (part: CardPart) => REFUSALS.filter((r) => r.parts.includes(part))
export const refusalText = (code: string) => REFUSALS.find((r) => r.code === code)?.text ?? code

export const PROBLEMS: Record<string, string> = { CREDIT: 'no credit left', KEY: 'the key is refused', MODEL: 'the model is refused' }
