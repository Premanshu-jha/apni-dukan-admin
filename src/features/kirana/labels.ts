import type { Gs1Status, KiranaReviewKind, OpenOrderStatus, PayoutStatus } from '../../api/types'

export const REVIEW_KIND_LABELS: Record<KiranaReviewKind, string> = {
  CONFLICT: 'Shops disagree',
  CORRECTION: 'A shop corrected a trusted barcode',
  IMPORT: 'A product master names it differently',
}

/** Who says the review's `other` item, by kind. */
export const OTHER_SAYS: Record<KiranaReviewKind, string> = {
  CONFLICT: 'Another shop says',
  CORRECTION: 'The shop says',
  IMPORT: 'The product master says',
}

export const GS1_STATUSES: Gs1Status[] = ['REFUSED', 'NOT_FOUND', 'WAITING', 'FOUND']

export const GS1_LABELS: Record<Gs1Status, string> = {
  WAITING: 'Waiting',
  FOUND: 'Found',
  NOT_FOUND: 'Not found',
  REFUSED: 'Refused',
}

export function isGs1Status(s: string | null): s is Gs1Status {
  return s !== null && (GS1_STATUSES as string[]).includes(s)
}

export const ORDER_STATUS_LABELS: Record<OpenOrderStatus, string> = {
  PLACED: 'Not accepted yet',
  ACCEPTED: 'Accepted, not packed',
  PACKED: 'Packed, not sent',
  OUT_FOR_DELIVERY: 'Out for delivery',
}

/** An order's status after it closed (409 WRONG_STATUS details.status). */
export const CLOSED_ORDER_LABELS: Record<string, string> = {
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
  REJECTED: 'refused by the shop',
}

/** Why a refund was made (kirana_refunds.reason). */
export const REFUND_REASON_LABELS: Record<string, string> = {
  CANCELLED: 'Order cancelled',
  REJECTED: 'The shop couldn’t take the order',
  MISSING: 'Items the shop didn’t have',
  NOT_PAID_IN_TIME: 'Paid after the time ran out',
  PAID_TWICE: 'Paid twice',
}

export const PAYOUT_STATUSES: PayoutStatus[] = ['FAILED', 'REVERSED', 'SENDING', 'SENT', 'PROCESSED']

export const PAYOUT_LABELS: Record<PayoutStatus, string> = {
  FAILED: 'Failed',
  REVERSED: 'Reversed',
  SENDING: 'Sending',
  SENT: 'Sent',
  PROCESSED: 'Paid',
}

export function isPayoutStatus(s: string | null): s is PayoutStatus {
  return s !== null && (PAYOUT_STATUSES as string[]).includes(s)
}

/** The days the scan numbers can cover (ScanService.stats: 1 to 90). */
export const SCAN_DAYS = [1, 7, 30, 90] as const
