import md from './serious-photos.md?raw'
import { procedurePage } from './procedure'

describe('the written procedure', () => {
  // In CI a page that differs from the text fails; `npx vitest run -u procedure` writes it again
  it('public/procedure.html is made from the text', async () => {
    await expect(procedurePage(md)).toMatchFileSnapshot('../../../public/procedure.html')
  })

  it('every word and every unconfirmed mark is on the page', () => {
    const page = new DOMParser().parseFromString(procedurePage(md), 'text/html')
    const words = (s: string) => s.split(/\s+/).filter(Boolean)
    const source = md.replaceAll('**', '').replace(/^#+ |^\d+\. /gm, '')
    const shown = [...page.querySelectorAll('main > h1, main > h2, main > p:not(.note), main li')].map((e) => e.textContent).join(' ')
    expect(words(shown)).toEqual(words(source))
    expect(shown.split('(?)')).toHaveLength(md.split('(?)').length)
  })
})
