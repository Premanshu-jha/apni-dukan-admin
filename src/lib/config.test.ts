import { describe, expect, it } from 'vitest'
import { firstTab } from './config'

describe('the kirana switch', () => {
  it('opens Businesses on Salon while kirana is off, on Kirana once it is on', () => {
    expect(firstTab(false)).toBe('SALON')
    expect(firstTab(true)).toBe('KIRANA')
  })
})
