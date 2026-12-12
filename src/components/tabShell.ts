import { createContext } from 'react'

/** True on the tab screens (the bottom bar's own pages): their top bar (AppHeader) is on, so Page shows its title as a heading. */
export const InTabShell = createContext(false)
