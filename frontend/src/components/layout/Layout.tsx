import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { SiteAnnouncementBanner } from '../announcements/SiteAnnouncementBanner'
import { InstallPrompt } from '../pwa/InstallPrompt'
import { Footer } from './Footer'
import { Header } from './Header'

export function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const customerApp =
    pathname.startsWith('/dashboard') || pathname.startsWith('/courier') || pathname.startsWith('/bearer')
  const staffApp = pathname.startsWith('/admin') || pathname.startsWith('/warehouse')

  return (
    <div className="flex min-h-screen flex-col print:block print:min-h-0">
      {!customerApp && <Header className="no-print" />}
      <SiteAnnouncementBanner />
      <main className="flex-1 print:min-h-0">{children}</main>
      {!customerApp && !staffApp && <Footer className="no-print" />}
      <InstallPrompt />
    </div>
  )
}
