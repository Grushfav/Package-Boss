import type { LogisticsJob } from '../../types'
import { LogisticsTimeline } from './LogisticsTimeline'

interface LogisticsStatusTrackerProps {
  status: LogisticsJob['status']
  driverName?: string | null
  compact?: boolean
}

export function LogisticsStatusTracker({ status, driverName }: LogisticsStatusTrackerProps) {
  return (
    <div className="mt-4">
      <LogisticsTimeline job={{ status, driver_name: driverName, assigned_clerk_name: driverName }} />
    </div>
  )
}
