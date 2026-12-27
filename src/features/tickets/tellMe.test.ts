import { mapUrl, placeOf } from './tellMe'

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
