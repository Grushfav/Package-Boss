import {
  Bell,
  BellRing,
  CreditCard,
  DollarSign,
  Headset,
  Landmark,
  LayoutDashboard,
  LogOut,
  Package,
  Truck,
  User,
  Wallet,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { fetchCommerce } from '../../api/commerce'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { BusinessAccountBadge } from '../account/BusinessAccountBadge'
import { CustomerOnboardingTour } from '../onboarding/CustomerOnboardingTour'
import { ShareAppButton } from '../share/ShareAppButton'
import { ThemeToggle } from '../ui/ThemeToggle'
import { useCustomerData } from '../../context/CustomerDataContext'
import { useAuth } from '../../context/AuthContext'
import { COMPANY_PHONE_DISPLAY, COMPANY_PHONE_TEL } from '../../content/legal'
import { getHomeRoute } from '../../lib/routing'

function NavBadge({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <span className="ml-auto rounded-full bg-black px-1.5 py-0.5 text-[10px] font-bold text-boss-gold">
      {count > 99 ? '99+' : count}
    </span>
  )
}

const navClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${
    isActive
      ? 'bg-boss-gold text-black shadow-md shadow-boss-gold/30'
      : 'text-muted hover:bg-foreground/5 hover:text-foreground'
  }`

export function CustomerDashboardLayout() {
  const { user, logout } = useAuth()
  const location = useLocation()
  const { preAlerts, invoiceActionCount } = useCustomerData()
  const isCustomer = !user?.role || user.role === 'customer'
  const justSignedUp = Boolean(
    location.state && typeof location.state === 'object' && 'shipping_address' in location.state,
  )

  const preAlertCount = preAlerts.filter((a) => a.status === 'pending').length
  const actionCount = invoiceActionCount
  const [unread, setUnread] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    if (!isCustomer) return
    void fetchCommerce()
      .then((summary) => setUnread(summary.unread_notifications))
      .catch(() => {})
  }, [isCustomer, location.pathname])

  if (!isCustomer) {
    return <Navigate to={getHomeRoute(user?.role)} replace />
  }

  const initials = `${user?.first_name?.[0] ?? ''}${user?.last_name?.[0] ?? ''}`.toUpperCase() || 'PB'

  const navItems = [
    { to: '/dashboard', end: true, icon: LayoutDashboard, label: 'Dashboard', shortLabel: 'Home' },
    { to: '/dashboard/profile', icon: User, label: 'Profile', shortLabel: 'Profile' },
    {
      to: '/dashboard/pre-alerts',
      icon: Bell,
      label: 'Pre-alerts',
      shortLabel: 'Alerts',
      badge: preAlertCount,
    },
    {
      to: '/dashboard/packages',
      icon: Package,
      label: 'Packages',
      shortLabel: 'Packages',
      badge: actionCount,
    },
    { to: '/dashboard/local-delivery', icon: Truck, label: 'Local delivery', shortLabel: 'Deliver' },
    { to: '/dashboard/wallet', icon: Wallet, label: 'Wallet / Points', shortLabel: 'Wallet' },
    { to: '/dashboard/rates', icon: DollarSign, label: 'Rates', shortLabel: 'Rates' },
    { to: '/dashboard/pay', icon: CreditCard, label: 'Pay online', shortLabel: 'Pay' },
    {
      to: '/dashboard/bank-transfer',
      icon: Landmark,
      label: 'Bank transfer',
      shortLabel: 'Transfer',
    },
    {
      to: '/dashboard/notifications',
      icon: BellRing,
      label: 'Notifications',
      shortLabel: 'Notify',
      badge: unread,
    },
  ]

  return (
    <div className="flex min-h-screen bg-background">
      <CustomerOnboardingTour justSignedUp={justSignedUp} />
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-border bg-card/40 px-3 py-5 lg:flex">
        <div className="mb-6 flex items-center gap-3 px-2">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-boss-gold text-sm font-black text-black">
            {initials}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold">Hi, {user?.first_name}</p>
            <p className="text-xs text-muted">Customer</p>
          </div>
        </div>
        <BusinessAccountBadge user={user} className="mb-4 ml-2" />
        <nav className="flex flex-col gap-1">
          {navItems.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={navClass}>
              <item.icon className="h-4 w-4 shrink-0" strokeWidth={2} />
              <span>{item.label}</span>
              {item.badge != null && item.badge > 0 && <NavBadge count={item.badge} />}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto space-y-3 pt-6">
          <div className="rounded-2xl border border-border bg-background/80 p-4">
            <div className="flex items-center gap-2 text-sm font-bold">
              <Headset className="h-4 w-4 text-boss-gold" />
              Need help?
            </div>
            <p className="mt-1 text-xs text-muted">Our support team is here for you.</p>
            <a
              href={`tel:${COMPANY_PHONE_TEL}`}
              className="mt-3 inline-flex rounded-full bg-boss-gold px-3 py-1.5 text-xs font-bold text-black"
            >
              {COMPANY_PHONE_DISPLAY}
            </a>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-border bg-background/85 px-3 py-2.5 backdrop-blur-xl sm:gap-3 sm:px-4 lg:px-8">
          <Link to="/dashboard" className="flex min-w-0 flex-1 items-center gap-2">
            <img src="/logo.svg" alt="" className="h-8 w-auto shrink-0 sm:h-12" aria-hidden />
            <span className="whitespace-nowrap text-sm font-black italic tracking-tight sm:text-lg">
              <span className="text-foreground">PACKAGE </span>
              <span className="text-boss-gold">BOSS</span>
            </span>
          </Link>
          <ThemeToggle />
          <ShareAppButton variant="icon" />
          <NavLink
            to="/dashboard/notifications"
            className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground"
            aria-label="Notifications"
          >
            <Bell className="h-4 w-4" />
            {unread > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                {unread > 9 ? '9+' : unread}
              </span>
            )}
          </NavLink>
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              className="flex shrink-0 items-center gap-2 rounded-full border border-border bg-card py-1 pl-1 pr-1 sm:pr-3"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-boss-gold text-xs font-black text-black">
                {initials}
              </span>
              <span className="hidden text-left sm:block">
                <span className="block text-xs font-bold leading-none">{user?.first_name}</span>
                <span className="mt-0.5 block font-mono text-[10px] text-boss-gold">{user?.shipping_id}</span>
              </span>
            </button>
            {menuOpen && (
              <div className="absolute right-0 mt-2 w-44 rounded-xl border border-border bg-card p-1 shadow-xl">
                <NavLink
                  to="/dashboard/profile"
                  onClick={() => setMenuOpen(false)}
                  className="block rounded-lg px-3 py-2 text-sm font-semibold hover:bg-foreground/5"
                >
                  Profile
                </NavLink>
                <button
                  type="button"
                  onClick={logout}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-foreground/5"
                >
                  <LogOut className="h-4 w-4" />
                  Log out
                </button>
              </div>
            )}
          </div>
        </header>

        <div className="flex-1 px-4 py-6 pb-24 lg:px-8 lg:py-8 lg:pb-10">
          <Outlet />
        </div>
      </div>

      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-background/95 backdrop-blur lg:hidden">
        <div className="flex w-full gap-1 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `relative flex min-h-14 min-w-[4.5rem] shrink-0 flex-col items-center justify-center gap-0.5 px-2 py-2 text-center text-[11px] font-semibold ${
                isActive ? 'text-boss-gold' : 'text-muted'
              }`
            }
          >
            <item.icon className="h-5 w-5" strokeWidth={2} />
            {item.shortLabel}
            {item.badge != null && item.badge > 0 && (
              <span className="absolute right-3 top-1.5 h-2 w-2 rounded-full bg-boss-gold" />
            )}
          </NavLink>
        ))}
        </div>
      </nav>
    </div>
  )
}
