import { Truck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { BookLogisticsForm } from '../../components/logistics/BookLogisticsForm'
import { IconBadge } from '../../components/ui/IconBadge'

export function BookLogisticsPage() {
  return (
    <div className="space-y-6">
      <div>
        <Link to="/dashboard/logistics" className="text-sm font-semibold text-muted hover:text-foreground">
          ← Back to local delivery
        </Link>
        <div className="mt-4 flex items-start gap-3">
          <IconBadge icon={Truck} size="sm" tone="gold" />
          <div>
            <h1 className="text-xl font-black tracking-tight">Book a local delivery</h1>
            <p className="mt-1 text-sm text-muted">
              Pickup and drop-off anywhere in Jamaica. This is separate from home delivery of your US packages.
            </p>
          </div>
        </div>
      </div>
      <BookLogisticsForm />
    </div>
  )
}
