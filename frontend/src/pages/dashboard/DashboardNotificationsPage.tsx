import { NotificationsSection } from '../../components/account/NotificationsSection'
import { MessagesSection } from '../../components/account/MessagesSection'
import { PackageUpdatesSection } from '../../components/account/PackageUpdatesSection'

export function DashboardNotificationsPage() {
  return (
    <>
      <PackageUpdatesSection />
      <MessagesSection />
      <NotificationsSection />
    </>
  )
}
