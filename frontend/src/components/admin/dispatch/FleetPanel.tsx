import { useState } from 'react'
import {
  inviteInternalDriver,
  reviewAdminCourierOrg,
  reviewAdminKyc,
  settleAdminPayout,
  type BearerProfile,
  type CourierOrg,
} from '../../../api/deliveries'
import { getErrorMessage } from '../../../api/client'
import { ConfirmDialog } from '../../delivery/ConfirmDialog'
import { formatJmdFromCents } from '../../../lib/deliveryUi'

export function FleetPanel({
  orgs,
  kyc,
  drivers,
  payouts,
  onChanged,
}: {
  orgs: CourierOrg[]
  kyc: BearerProfile[]
  drivers: BearerProfile[]
  payouts: Array<Record<string, unknown>>
  onChanged: () => Promise<void>
}) {
  const [error, setError] = useState('')
  const [reason, setReason] = useState('')
  const [invite, setInvite] = useState({ name: '', email: '', phone: '', employee_id: '' })
  const [confirm, setConfirm] = useState<null | { title: string; body: string; run: () => Promise<void> }>(null)
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
      await onChanged()
      setConfirm(null)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-black">Fleet and compliance</h2>
        <p className="mt-1 text-sm text-muted">Review courier companies, driver documents, internal drivers, and payouts.</p>
      </div>
      {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
      <label className="block max-w-xl text-sm">
        Review note
        <input
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Used when rejecting or suspending"
          className="mt-1 min-h-11 w-full rounded-xl border border-border bg-card px-3 text-base"
        />
      </label>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-4">
          <h3 className="font-black">Courier companies</h3>
          {orgs.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No courier companies yet.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {orgs.map((org) => (
                <li key={org.id} className="rounded-xl border border-border p-3">
                  <p className="font-semibold">{org.business_name}</p>
                  <p className="text-sm text-muted">{org.status.replaceAll('_', ' ')}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="min-h-11 rounded-xl bg-boss-gold px-3 text-sm font-bold text-black"
                      onClick={() => void run(() => reviewAdminCourierOrg(org.id, 'approve').then(() => undefined))}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="min-h-11 rounded-xl border border-border px-3 text-sm"
                      onClick={() =>
                        setConfirm({
                          title: `Reject ${org.business_name}?`,
                          body: 'The company will not be able to take jobs until they are approved again.',
                          run: () => reviewAdminCourierOrg(org.id, 'reject', reason || 'Incomplete documents').then(() => undefined),
                        })
                      }
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      className="min-h-11 rounded-xl border border-border px-3 text-sm"
                      onClick={() =>
                        setConfirm({
                          title: `Suspend ${org.business_name}?`,
                          body: 'Drivers from this company will stop receiving new jobs.',
                          run: () => reviewAdminCourierOrg(org.id, 'suspend', reason || 'Suspended').then(() => undefined),
                        })
                      }
                    >
                      Suspend
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-border bg-card p-4">
          <h3 className="font-black">Driver documents</h3>
          {kyc.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No driver documents waiting.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {kyc.map((driver) => (
                <li key={driver.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3">
                  <span className="text-sm">
                    {driver.display_name}
                    {driver.documents?.length ? ` · ${driver.documents.length} documents` : ''}
                  </span>
                  <span className="flex gap-2">
                    <button
                      type="button"
                      className="min-h-11 rounded-xl bg-boss-gold px-3 text-sm font-bold text-black"
                      onClick={() => void run(() => reviewAdminKyc(driver.id, 'approve').then(() => undefined))}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="min-h-11 rounded-xl border border-border px-3 text-sm"
                      onClick={() =>
                        setConfirm({
                          title: `Reject documents for ${driver.display_name}?`,
                          body: 'The driver will need to upload documents again.',
                          run: () => reviewAdminKyc(driver.id, 'reject', reason || 'Documents rejected').then(() => undefined),
                        })
                      }
                    >
                      Reject
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h3 className="font-black">Internal drivers</h3>
        <form
          className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5"
          onSubmit={(event) => {
            event.preventDefault()
            void run(() => inviteInternalDriver({ ...invite, vehicle_type: 'bike' }).then(() => undefined))
          }}
        >
          <input value={invite.name} onChange={(e) => setInvite((p) => ({ ...p, name: e.target.value }))} placeholder="Name" aria-label="Driver name" className="min-h-11 rounded-xl border border-border bg-background px-3 text-base" />
          <input value={invite.email} onChange={(e) => setInvite((p) => ({ ...p, email: e.target.value }))} placeholder="Email" aria-label="Driver email" className="min-h-11 rounded-xl border border-border bg-background px-3 text-base" />
          <input value={invite.phone} onChange={(e) => setInvite((p) => ({ ...p, phone: e.target.value }))} placeholder="Phone" aria-label="Driver phone" className="min-h-11 rounded-xl border border-border bg-background px-3 text-base" />
          <input value={invite.employee_id} onChange={(e) => setInvite((p) => ({ ...p, employee_id: e.target.value }))} placeholder="Employee ID" aria-label="Employee ID" className="min-h-11 rounded-xl border border-border bg-background px-3 text-base" />
          <button type="submit" className="min-h-11 rounded-xl bg-boss-gold text-sm font-bold text-black">
            Invite driver
          </button>
        </form>
        <ul className="mt-3 space-y-1 text-sm">
          {drivers.length === 0 && <li className="text-muted">No internal drivers yet.</li>}
          {drivers.map((driver) => (
            <li key={driver.id}>
              {driver.display_name} · {driver.status} · {driver.employee_id || 'No employee ID'}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h3 className="font-black">Payouts</h3>
        <ul className="mt-3 space-y-2 text-sm">
          {payouts.length === 0 && <li className="text-muted">No payout batches yet.</li>}
          {payouts.map((row) => (
            <li key={String(row.id)} className="flex items-center justify-between gap-3">
              <span>
                {String(row.status)} · {formatJmdFromCents(Number(row.netCents ?? row.net_cents ?? 0))}
              </span>
              {row.status !== 'settled' && (
                <button
                  type="button"
                  className="min-h-11 rounded-xl border border-border px-3 text-sm font-semibold text-boss-gold"
                  onClick={() =>
                    setConfirm({
                      title: 'Settle this payout?',
                      body: 'This marks the courier payout as settled.',
                      run: () => settleAdminPayout(String(row.id)),
                    })
                  }
                >
                  Settle
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title ?? ''}
        body={confirm?.body ?? ''}
        confirmLabel="Confirm"
        danger
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm) void run(confirm.run)
        }}
      />
    </div>
  )
}
