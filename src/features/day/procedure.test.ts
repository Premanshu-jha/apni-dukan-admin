import md from './serious-photos.md?raw'
import jobs from './three-jobs.md?raw'
import { procedurePage } from './procedure'

describe('the written procedure', () => {
  // In CI a page that differs from the text fails; `npx vitest run -u procedure` writes it again
  it('public/procedure.html is made from the text', async () => {
    await expect(procedurePage(md, jobs)).toMatchFileSnapshot('../../../public/procedure.html')
  })

  it('every word and every unconfirmed mark is on the page', () => {
    const page = new DOMParser().parseFromString(procedurePage(md, jobs), 'text/html')
    const words = (s: string) => s.split(/\s+/).filter(Boolean)
    const source = `${md}\n${jobs}`.replaceAll('**', '').replace(/^#+ |^\d+\. /gm, '')
    const shown = [...page.querySelectorAll('main > h1, main > h2, main > p:not(.note):not(:has(a[href="#jobs"])), main li, #jobs h2, #jobs h3, #jobs p')].map((e) => e.textContent).join(' ')
    expect(words(shown)).toEqual(words(source))
    expect(shown.split('(?)')).toHaveLength(md.split('(?)').length)
  })
})
