import md from './serious-photos.md?raw'
import call from './cannot-sign-in.md?raw'
import { procedurePage } from './procedure'

describe('the written procedure', () => {
  // In CI a page that differs from the text fails; `npx vitest run -u procedure` writes it again
  it('public/procedure.html is made from the text', async () => {
    await expect(procedurePage(md, call)).toMatchFileSnapshot('../../../public/procedure.html')
  })

  it('every word and every unconfirmed mark is on the page', () => {
    const page = new DOMParser().parseFromString(procedurePage(md, call), 'text/html')
    const words = (s: string) => s.split(/\s+/).filter(Boolean)
    const source = `${md}\n${call}`.replaceAll('**', '').replace(/^#+ |^\d+\. /gm, '')
    const shown = [...page.querySelectorAll('main > h1, main > h2, main > p:not(.note):not(:has(a[href="#call"])), main li, #call h2, #call > p')].map((e) => e.textContent).join(' ')
    expect(words(shown)).toEqual(words(source))
    expect(shown.split('(?)')).toHaveLength(md.split('(?)').length)
  })
})
