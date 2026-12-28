import type { TellMeRequest } from '../../api/types'
import { mapUrl, metresBetween, nearby, placeOf, sinceText } from './tellMe'

it('reads the place from what she wrote, the newest one', () => {
  expect(placeOf('Please tell me when a salon opens near me.\nLocation: 28.627, 77.372')).toEqual({ lat: '28.627', lng: '77.372' })
  expect(placeOf('Location: 28.627, 77.372\n\nAnd here too\nLocation: 17.494,78.520')).toEqual({ lat: '17.494', lng: '78.520' })
})

it('says nothing where there is no place to read', () => {
  expect(placeOf(null)).toBeNull()
  expect(placeOf('Tell me please')).toBeNull()
  expect(placeOf('Rs 99.5, 100.5')).toBeNull()
})

it('opens it on the map', () => {
  expect(mapUrl({ lat: '28.627', lng: '77.372' })).toBe('https://www.google.com/maps/search/?api=1&query=28.627,77.372')
})

it('finds who asked within 5 km, nearest first; told or without a place: not', () => {
  const salon = { latitude: 17.5, longitude: 78.54 }
  const r = (id: string, place: string | null, status: TellMeRequest['status'] = 'WAITING') => ({ id, status, words: place && `Please tell me.\nLocation: ${place}` }) as TellMeRequest
  expect(metresBetween(salon, { latitude: 17.545, longitude: 78.54 })).toBeCloseTo(5004, -1)
  const found = nearby([r('far', '17.546, 78.540'), r('b', '17.530, 78.540'), r('told', '17.500, 78.540', 'RESOLVED'), r('a', '17.501, 78.541', 'OPEN'), r('none', null)], salon)
  expect(found.map((x) => x.request.id)).toEqual(['a', 'b'])
})

it('says what became of a request, also one that needed no answer', () => {
  const at = (t: string) => t
  expect(sinceText({ status: 'OPEN', answeredAt: null, resolvedAt: null }, at)).toBe('')
  expect(sinceText({ status: 'WAITING', answeredAt: null, resolvedAt: null }, at)).toBe('nothing to answer yet')
  expect(sinceText({ status: 'WAITING', answeredAt: 'T', resolvedAt: null }, at)).toBe('answered T')
  expect(sinceText({ status: 'RESOLVED', answeredAt: 'T', resolvedAt: 'U' }, at)).toBe('ended U')
})
