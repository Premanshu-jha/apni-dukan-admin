import { ApiError, explain } from '../../api/errors'
import type { WalkInHolder, WalkInNumberDeleted } from '../../api/types'
import { formatPhone } from '../../lib/phone'

/** "+91 98480 12345" for a normalised 10-digit number. */
export function shownNumber(phone: string): string {
  return `+91 ${formatPhone(phone)}`
}

/**
 * What the delete removes at one salon (SalonSupportService.deleteWalkInNumber, M11), in the order support reads it
 * out to the person. The backend has no preview, so this is said before the delete, not counted.
 */
export const WHAT_GOES = [
  'The number on their walk-in visits at this salon (the visits stay, without the number)',
  'Their yes to WhatsApp messages from this salon',
  'Their birthday saved at this salon',
  'Come-back reminders, and WhatsApp messages from this salon still waiting to go',
  'Their loyalty at this salon: visits counted toward a reward, and rewards not used yet',
] as const

/** The same, for a ticket's sheet where several salons may be chosen. */
export const WHAT_GOES_EACH = [
  'The number on their walk-in visits there (the visits stay, without the number)',
  'Their yes to WhatsApp messages from that salon',
  'Their birthday saved there',
  'Come-back reminders, and WhatsApp messages from that salon still waiting to go',
  'Their loyalty there: visits counted toward a reward, and rewards not used yet',
] as const

/** What the delete leaves (the backend keeps the STOP list: the number's own choice). */
export const WHAT_STAYS =
  "Other salons keep their own records of this number. If they replied STOP, that stays, so no salon sends them WhatsApp messages."

export interface WalkInResult {
  tone: 'good' | 'warn'
  title: string
  body: string
}

/**
 * The words after the delete answered. Nothing found (0 visits, no birthday) is a warning: the number or the salon
 * may be wrong. The answer doesn't count loyalty (counted visits, unused rewards): it goes either way, so "nothing
 * found" never says nothing was deleted. `retried`: an earlier try's answer was lost, so a "nothing found" may be that try's work.
 */
export function resultText(r: WalkInNumberDeleted, phone: string, salon: string, retried: boolean): WalkInResult {
  const number = shownNumber(phone)
  if (r.walkIns === 0 && !r.birthday) {
    if (retried) {
      return {
        tone: 'good',
        title: `Nothing left for ${number} at ${salon}`,
        body: 'Your first try most likely deleted it before its answer was lost. No visit or birthday of theirs is left at this salon, and any loyalty left for the number is deleted too.',
      }
    }
    return {
      tone: 'warn',
      title: `${number} wasn't found at ${salon}`,
      body: "No walk-in visit or birthday here has this number. If loyalty was still kept for it here (counted visits, unused rewards), that is deleted now. Check the number and the salon with the person.",
    }
  }
  const visits = r.walkIns === 1 ? '1 walk-in visit' : `${r.walkIns} walk-in visits`
  const parts = [
    r.walkIns > 0 ? `the number is gone from ${visits}` : null,
    r.birthday ? 'their birthday is deleted' : null,
  ].filter(Boolean)
  return {
    tone: 'good',
    title: `Deleted ${number} at ${salon}`,
    body: `${capitalise(parts.join(' and '))}. Anything else of theirs from this salon (WhatsApp yes, come-back reminders, waiting messages, loyalty) is gone too. You can tell them it's done.`,
  }
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** "#1042 Sharma Hair", as the salon page's title names it. */
export function salonLabel(shopCode: number | string, name: string): string {
  return `#${shopCode} ${name}`
}

/**
 * What the lookup found at one salon: "2 walk-in visits · birthday saved · loyalty" (only a birthday: "Birthday saved";
 * only Pro loyalty: "Loyalty only").
 */
export function heldText(h: WalkInHolder): string {
  const visits = h.walkIns === 0 ? null : h.walkIns === 1 ? '1 walk-in visit' : `${h.walkIns} walk-in visits`
  const parts = [visits, h.birthday ? 'birthday saved' : null, h.loyalty ? 'loyalty' : null].filter((x): x is string => x !== null)
  if (parts.length === 0) return 'Nothing saved'
  if (parts.length === 1 && h.loyalty) return 'Loyalty only'
  return capitalise(parts.join(' · '))
}

/**
 * Said under a salon that holds the number only in Pro loyalty, so support knows why it is listed and that deleting
 * there is still right: the delete takes the loyalty (SalonSupportService.deleteWalkInNumber, M11).
 */
export const LOYALTY_ONLY_NOTE =
  'No visit or birthday has the number here any more, but the salon still keeps it for loyalty (visits counted toward a reward, rewards not used yet). Deleting here takes that.'

/** Only loyalty is kept for the number at this salon (backend #120). */
export function loyaltyOnly(h: WalkInHolder): boolean {
  return h.loyalty === true && h.walkIns === 0 && !h.birthday
}

/**
 * One salon's line after its delete answered (the ticket's sheet, one line per salon). The answer counts only visits
 * and the birthday: a salon the lookup listed for loyalty (`holder.loyalty`) had that taken too, so it says so.
 */
export function deletedText(r: WalkInNumberDeleted, holder?: WalkInHolder): string {
  if (r.walkIns === 0 && !r.birthday) {
    if (holder?.loyalty) return 'Deleted: their loyalty here (visits counted toward a reward, rewards not used yet).'
    return 'Nothing left here: no visit or birthday had the number any more (an earlier try, or someone else). Any loyalty left for it is deleted too.'
  }
  const visits = r.walkIns === 1 ? '1 walk-in visit' : `${r.walkIns} walk-in visits`
  const parts = [r.walkIns > 0 ? `gone from ${visits}` : null, r.birthday ? 'birthday deleted' : null, holder?.loyalty ? 'loyalty deleted' : null].filter(Boolean)
  return `Deleted: ${parts.join(', ')}.`
}

/** Why one salon's delete didn't go, on the ticket's sheet (no salon page to go back to there). */
export function runErrorText(e: unknown): string {
  if (e instanceof ApiError && e.code === 'SHOP_NOT_FOUND') return "this salon isn't there any more (removed meanwhile), so there is nothing to delete."
  return explain(e)
}

/**
 * The lookup's refusals in words. 429 TOO_MANY_REQUESTS (30 an hour per person) says when to try again, from
 * Retry-After; 503 SERVICE_BUSY (the count can't be checked) asks for a short wait.
 */
export function lookupErrorText(e: unknown): string {
  if (e instanceof ApiError && e.code === 'TOO_MANY_REQUESTS') {
    const minutes = Math.max(1, Math.ceil((e.retryAfterSeconds ?? 60) / 60))
    return `You've looked up 30 numbers in the last hour, the most allowed. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
  }
  if (e instanceof ApiError && e.code === 'SERVICE_BUSY') return "We're having a short problem. Try again in a few seconds."
  return explain(e)
}
