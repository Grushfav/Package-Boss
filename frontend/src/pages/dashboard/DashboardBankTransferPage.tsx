import { BankTransferDetailsContent } from '../../components/account/BankTransferDetailsCard'

export function DashboardBankTransferPage() {
  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-boss-gold">Payments</p>
        <h1 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">Bank transfer</h1>
        <p className="mt-1 text-sm text-muted">
          Send Jamaican dollars to either Package Boss account, then upload your receipt so we can
          confirm payment.
        </p>
      </header>
      <BankTransferDetailsContent />
    </div>
  )
}
