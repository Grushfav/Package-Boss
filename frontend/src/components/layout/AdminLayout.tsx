import {
  BarChart3,
  Bike,
  FileText,
  LayoutDashboard,
  Megaphone,
  Truck,
  UserCog,
  Users,
  Warehouse,
} from 'lucide-react'
import { NavLink, Outlet } from 'react-router-dom'

const navClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
    isActive
      ? 'bg-boss-gold/15 text-boss-gold'
      : 'text-muted hover:bg-card hover:text-foreground'
  }`

export function AdminLayout() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col">
      <div className="border-b border-border px-4 py-3">
        <nav
          className="flex gap-1 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          aria-label="Admin navigation"
        >
            <NavLink to="/admin" end className={navClass}>
              <LayoutDashboard className="h-4 w-4" />
              Overview
            </NavLink>
            <NavLink to="/admin/operations" className={navClass}>
              <BarChart3 className="h-4 w-4" />
              Metrics
            </NavLink>
            <NavLink to="/warehouse" end className={navClass}>
              <Warehouse className="h-4 w-4" />
              Warehouse
            </NavLink>
            <NavLink to="/warehouse/customers" className={navClass}>
              <Users className="h-4 w-4" />
              Directory
            </NavLink>
            <NavLink to="/warehouse/requests" className={navClass}>
              <Truck className="h-4 w-4" />
              Home delivery
            </NavLink>
            <NavLink to="/admin/local-delivery" className={navClass}>
              <Bike className="h-4 w-4" />
              Local delivery
            </NavLink>
            <NavLink to="/admin/invoices" className={navClass}>
              <FileText className="h-4 w-4" />
              Invoices
            </NavLink>
            <NavLink to="/admin/clerks" className={navClass}>
              <UserCog className="h-4 w-4" />
              Clerks
            </NavLink>
            <NavLink to="/admin/announcements" className={navClass}>
              <Megaphone className="h-4 w-4" />
              Announcements
            </NavLink>
        </nav>
      </div>
      <Outlet />
    </div>
  )
}
