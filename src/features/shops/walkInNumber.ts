import type { WalkInNumberDeleted } from '../../api/types'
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
 * may be wrong. `retried`: an earlier try's answer was lost, so a "nothing found" may be that try's work.
 */
export function resultText(r: WalkInNumberDeleted, phone: string, salon: string, retried: boolean): WalkInResult {
  const number = shownNumber(phone)
  if (r.walkIns === 0 && !r.birthday) {
    if (retried) {
      return {
        tone: 'good',
        title: `Nothing left for ${number} at ${salon}`,
        body: 'Your first try most likely deleted it before its answer was lost. Nothing of theirs is left at this salon.',
      }
    }
    return {
      tone: 'warn',
      title: `${number} wasn't found at ${salon}`,
      body: 'No walk-in visit or birthday here has this number, so nothing was deleted. Check the number and the salon with the person.',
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
    body: `${capitalise(parts.join(' and '))}. Anything else of theirs from this salon (WhatsApp yes, come-back reminders, waiting messages) is gone too. You can tell them it's done.`,
  }
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}
