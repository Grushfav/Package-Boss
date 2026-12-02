import {
  Check,
  CheckCircle2,
  Copy,
  FileUp,
  Image as ImageIcon,
  Landmark,
  X,
} from 'lucide-react'
import { useEffect, useState, type DragEvent } from 'react'
import { getErrorMessage } from '../../api/client'
import {
  fetchMyBankTransferProofs,
  submitBankTransferProof,
} from '../../api/bankTransferProofs'
import { DELIVERY_FEE_SUMMARY, fetchPaymentTotal } from '../../api/deliveryRequests'
import { fetchMyPackagePage } from '../../api/packages'
import {
  BANK_TRANSFER_ACCOUNTS,
  BANK_TRANSFER_REFERENCE_NOTE,
  SENDER_BANKS,
  type BankAccountDetails,
  type SenderBank,
} from '../../content/bankTransfer'
import { useAuth } from '../../context/AuthContext'
import { useCustomerData } from '../../context/CustomerDataContext'
import { MULTI_PACKAGE_HANDLING_NOTE } from '../../lib/checkoutHandling'
import { formatAppDateTime } from '../../lib/datetime'
import { DELIVERY_FEE_JMD } from '../../lib/deliveryFees'
import { formatJmd, sumJmd } from '../../lib/money'
import { packageEligibleForPayment } from '../../lib/packageBilling'
import { uploadBankTransferProof } from '../../lib/uploadBankTransferProof'
import type { BankTransferProof, Package } from '../../types'
import { Button } from '../ui/Button'

const PROOF_STATUS_STYLE: Record<BankTransferProof['status'], string> = {
  pending: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  in_progress: 'bg-sky-500/15 text-sky-600 dark:text-sky-300',
  confirmed: 'bg-boss-green/15 text-emerald-700 dark:text-boss-green',
  rejected: 'bg-red-500/15 text-red-600 dark:text-red-300',
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatProofDate(iso: string): string {
  return formatAppDateTime(iso, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: undefined,
  })
}

function StepHeader({
  step,
  title,
  description,
}: {
  step: number
  title: string
  description: string
}) {
  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden
        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-boss-gold/15 text-xs font-bold text-boss-gold"
      >
        {step}
      </span>
      <div className="min-w-0">
        <h2 className="font-bold text-foreground">{title}</h2>
        <p className="mt-0.5 text-sm text-muted">{description}</p>
      </div>
    </div>
  )
}

function DetailField({
  label,
  value,
  mono = false,
  fullWidth = false,
  copyKey,
  copiedKey,
  onCopy,
}: {
  label: string
  value?: string
  mono?: boolean
  fullWidth?: boolean
  copyKey?: string
  copiedKey?: string | null
  onCopy?: (key: string, text: string) => void
}) {
  if (!value) return null
  const isCopied = Boolean(copyKey && copiedKey === copyKey)

  return (
    <div className={fullWidth ? 'sm:col-span-2' : undefined}>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</dt>
      <dd className="mt-1 flex items-center gap-2">
        <span
          className={`text-sm font-semibold text-foreground ${mono ? 'font-mono tracking-wide' : ''}`}
        >
          {value}
        </span>
        {copyKey && onCopy && (
          <button
            type="button"
            onClick={() => onCopy(copyKey, value)}
            aria-label={`Copy ${label.toLowerCase()}`}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-muted transition hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-boss-gold"
          >
            {isCopied ? (
              <>
                <Check className="h-3 w-3 text-boss-green" aria-hidden />
                <span className="text-boss-green">Copied</span>
              </>
            ) : (
              <Copy className="h-3 w-3" aria-hidden />
            )}
          </button>
        )}
      </dd>
    </div>
  )
}

function BankAccountSelector({
  selected,
  onSelect,
}: {
  selected: BankAccountDetails
  onSelect: (account: BankAccountDetails) => void
}) {
  return (
    <div
      role="tablist"
      aria-label="Package Boss bank accounts"
      className="mt-5 grid gap-2.5 sm:grid-cols-2"
    >
      {BANK_TRANSFER_ACCOUNTS.map((account) => {
        const active = account.id === selected.id
        return (
          <button
            key={account.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(account)}
            className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-boss-gold ${
              active
                ? 'border-boss-gold/60 bg-boss-gold/[0.08] shadow-sm'
                : 'border-border bg-background/40 hover:border-foreground/20 hover:bg-foreground/[0.03]'
            }`}
          >
            <span
              className={`mt-0.5 rounded-lg p-2 ${
                active ? 'bg-boss-gold/15 text-boss-gold' : 'bg-foreground/[0.06] text-muted'
              }`}
            >
              <Landmark className="h-4 w-4" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-bold text-foreground">
                  {account.bankName}
                </span>
                {active && (
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-boss-gold text-black">
                    <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden />
                  </span>
                )}
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                {account.accountType} · {account.currency}
              </span>
              <span className="mt-0.5 block truncate text-xs text-muted/80">{account.branch}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

function RecentProofsSection({ proofs }: { proofs: BankTransferProof[] }) {
  if (proofs.length === 0) return null

  return (
    <section
      aria-label="Recent transfer uploads"
      className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-bold text-foreground">Recent uploads</h2>
        <span className="text-xs text-muted">Latest {Math.min(proofs.length, 5)}</span>
      </div>
      <ul className="mt-4 divide-y divide-border">
        {proofs.slice(0, 5).map((proof) => (
          <li
            key={proof.id}
            className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  {proof.amount_jmd != null ? formatJmd(proof.amount_jmd) : 'Transfer proof'}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                    PROOF_STATUS_STYLE[proof.status] ?? 'bg-foreground/[0.08] text-muted'
                  }`}
                >
                  {proof.status_label}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted">
                {[
                  proof.sender_bank_label ? `From ${proof.sender_bank_label}` : null,
                  proof.transfer_reference ? `Ref ${proof.transfer_reference}` : null,
                  proof.package_count
                    ? `${proof.package_count} package${proof.package_count === 1 ? '' : 's'}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Uploaded receipt'}
              </p>
            </div>
            <time className="shrink-0 text-xs text-muted" dateTime={proof.submitted_at}>
              {formatProofDate(proof.submitted_at)}
            </time>
          </li>
        ))}
      </ul>
    </section>
  )
}

function BankTransferProofUpload({
  onProofCreated,
}: {
  onProofCreated: (proof: BankTransferProof) => void
}) {
  const { packagesRevision } = useCustomerData()
  const [payablePackages, setPayablePackages] = useState<Package[]>([])
  const [payableTotal, setPayableTotal] = useState(0)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [senderBank, setSenderBank] = useState<SenderBank | ''>('')
  const [transferReference, setTransferReference] = useState('')
  const [proofFile, setProofFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [selectedTotal, setSelectedTotal] = useState(0)
  const [deliveryFee, setDeliveryFee] = useState(0)
  const [handlingFee, setHandlingFee] = useState(0)
  const [includeDeliveryFee, setIncludeDeliveryFee] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  useEffect(() => {
    if (!proofFile || !proofFile.type.startsWith('image/')) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(proofFile)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [proofFile])

  useEffect(() => {
    let cancelled = false
    fetchMyPackagePage('payable', 50, 0)
      .then((page) => {
        if (cancelled) return
        const next = page.packages.filter(packageEligibleForPayment)
        const nextIds = new Set(next.map((pkg) => pkg.id))
        setPayablePackages(next)
        setPayableTotal(page.total)
        setSelectedIds((prev) => prev.filter((id) => nextIds.has(id)))
      })
      .catch(() => {
        if (cancelled) return
        setPayablePackages([])
        setPayableTotal(0)
        setSelectedIds([])
      })
    return () => {
      cancelled = true
    }
  }, [packagesRevision])

  useEffect(() => {
    if (selectedIds.length === 0) {
      setSelectedTotal(0)
      setDeliveryFee(0)
      setHandlingFee(0)
      setIncludeDeliveryFee(false)
      return
    }
    fetchPaymentTotal(selectedIds)
      .then((totals) => {
        setSelectedTotal(totals.packages_total_jmd)
        setDeliveryFee(totals.delivery_fee_jmd)
        setHandlingFee(totals.processing_fee_jmd ?? 0)
        setIncludeDeliveryFee(totals.delivery_fee_jmd > 0)
      })
      .catch(() => {
        setSelectedTotal(
          sumJmd(
            payablePackages
              .filter((pkg) => selectedIds.includes(pkg.id))
              .map((pkg) => pkg.total_due_jmd),
          ),
        )
        setDeliveryFee(0)
        setHandlingFee(0)
        setIncludeDeliveryFee(false)
      })
  }, [payablePackages, selectedIds])

  const appliedDeliveryFee = includeDeliveryFee
    ? deliveryFee > 0
      ? deliveryFee
      : DELIVERY_FEE_JMD
    : 0
  const paymentTotal = selectedTotal + handlingFee + appliedDeliveryFee
  const allSelected =
    payablePackages.length > 0 && selectedIds.length === payablePackages.length

  function togglePackage(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id],
    )
  }

  function toggleAllPackages() {
    setSelectedIds(allSelected ? [] : payablePackages.map((pkg) => pkg.id))
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) setProofFile(file)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!proofFile) {
      setError('Please choose a screenshot or photo of your transfer.')
      return
    }
    if (!senderBank) {
      setError('Please select the bank you transferred from.')
      return
    }

    setLoading(true)
    try {
      const proofKey = await uploadBankTransferProof(proofFile)
      const proof = await submitBankTransferProof({
        proof_object_key: proofKey,
        package_ids: selectedIds.length > 0 ? selectedIds : undefined,
        transfer_reference: transferReference.trim() || undefined,
        sender_bank: senderBank,
        amount_jmd: selectedIds.length > 0 ? paymentTotal : undefined,
        include_delivery_fee: selectedIds.length > 0 ? includeDeliveryFee : undefined,
      })
      onProofCreated(proof)
      setProofFile(null)
      setSenderBank('')
      setTransferReference('')
      setSelectedIds([])
      setSubmitted(true)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <section
      aria-label="Upload transfer confirmation"
      className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6"
    >
      <StepHeader
        step={2}
        title="Upload transfer confirmation"
        description="Once you have transferred, send us a screenshot or photo of your receipt."
      />

      {submitted ? (
        <div className="mt-5 rounded-xl border border-boss-green/30 bg-boss-green/[0.08] p-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-boss-green" aria-hidden />
            <div>
              <p className="font-bold text-foreground">Transfer proof received</p>
              <p className="mt-1 text-sm text-muted">
                Our team will review your receipt and match it to your account. You can upload
                another proof anytime if needed.
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-4 !text-xs"
                onClick={() => setSubmitted(false)}
              >
                Upload another proof
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {payablePackages.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                  Packages this payment is for
                </p>
                {payablePackages.length > 1 && (
                  <button
                    type="button"
                    onClick={toggleAllPackages}
                    className="text-xs font-semibold text-boss-gold hover:underline"
                  >
                    {allSelected ? 'Clear selection' : `Select all (${payablePackages.length})`}
                  </button>
                )}
              </div>
              <p className="text-xs text-muted">{MULTI_PACKAGE_HANDLING_NOTE}</p>
              {payableTotal > payablePackages.length && (
                <p className="text-xs text-muted">
                  Showing {payablePackages.length} of {payableTotal} packages ready for payment.
                </p>
              )}

              <div className="max-h-52 space-y-2 overflow-y-auto pr-0.5">
                {payablePackages.map((pkg) => {
                  const checked = selectedIds.includes(pkg.id)
                  return (
                    <label
                      key={pkg.id}
                      className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 transition ${
                        checked
                          ? 'border-boss-gold/55 bg-boss-gold/[0.07]'
                          : 'border-border bg-background/50 hover:border-foreground/20'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePackage(pkg.id)}
                        className="h-4 w-4 rounded border-border accent-boss-gold"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-mono text-sm font-semibold text-foreground">
                          {pkg.tracking_number}
                        </span>
                        {pkg.item_description && (
                          <span className="block truncate text-xs text-muted">
                            {pkg.item_description}
                          </span>
                        )}
                      </span>
                      {pkg.total_due_jmd != null && (
                        <span className="shrink-0 text-sm font-bold tabular-nums text-foreground">
                          {formatJmd(pkg.total_due_jmd)}
                        </span>
                      )}
                    </label>
                  )
                })}
              </div>

              {selectedIds.length > 0 && (
                <div className="rounded-xl border border-border bg-background/60 p-4 text-sm">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-muted">
                      <span>
                        Package{selectedIds.length === 1 ? '' : 's'} ({selectedIds.length})
                      </span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {formatJmd(selectedTotal)}
                      </span>
                    </div>

                    {handlingFee > 0 && (
                      <div className="flex items-center justify-between gap-2 text-muted">
                        <span>Multi-package handling</span>
                        <span className="font-semibold tabular-nums text-foreground">
                          {formatJmd(handlingFee)}
                        </span>
                      </div>
                    )}

                    <label className="flex cursor-pointer items-start justify-between gap-3 pt-1">
                      <span className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={includeDeliveryFee}
                          onChange={(e) => setIncludeDeliveryFee(e.target.checked)}
                          disabled={deliveryFee > 0}
                          className="mt-0.5 h-4 w-4 rounded border-border accent-boss-gold"
                        />
                        <span className="text-xs leading-snug text-muted">
                          <span className="font-semibold text-foreground">
                            Include delivery fee (
                            {formatJmd(deliveryFee > 0 ? deliveryFee : DELIVERY_FEE_JMD)})
                          </span>
                          <span className="mt-0.5 block">
                            {deliveryFee > 0
                              ? 'Required for your active delivery request'
                              : DELIVERY_FEE_SUMMARY}
                          </span>
                        </span>
                      </span>
                      {includeDeliveryFee && (
                        <span className="shrink-0 font-semibold tabular-nums text-foreground">
                          {formatJmd(appliedDeliveryFee)}
                        </span>
                      )}
                    </label>
                  </div>

                  <div className="mt-3 flex items-baseline justify-between gap-2 border-t border-border pt-3">
                    <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                      Total to transfer
                    </span>
                    <span className="text-lg font-black tabular-nums text-boss-gold">
                      {formatJmd(paymentTotal)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="sender-bank"
                className="block text-xs font-semibold uppercase tracking-[0.12em] text-muted"
              >
                Bank you transferred from
              </label>
              <select
                id="sender-bank"
                value={senderBank}
                onChange={(e) => setSenderBank(e.target.value as SenderBank | '')}
                className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground focus:border-boss-gold focus:outline-none focus:ring-1 focus:ring-boss-gold"
              >
                <option value="">Select your bank</option>
                {SENDER_BANKS.map((bank) => (
                  <option key={bank.value} value={bank.value}>
                    {bank.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="transfer-reference"
                className="block text-xs font-semibold uppercase tracking-[0.12em] text-muted"
              >
                Transfer reference (optional)
              </label>
              <input
                id="transfer-reference"
                type="text"
                placeholder="Reference from your bank app"
                value={transferReference}
                onChange={(e) => setTransferReference(e.target.value)}
                className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted/60 focus:border-boss-gold focus:outline-none focus:ring-1 focus:ring-boss-gold"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold uppercase tracking-[0.12em] text-muted">
              Transfer receipt
            </span>

            {proofFile ? (
              <div className="flex items-center gap-3 rounded-xl border border-border bg-background/60 p-3">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Selected transfer receipt preview"
                    className="h-14 w-14 shrink-0 rounded-lg border border-border object-cover"
                  />
                ) : (
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.06] text-muted">
                    <ImageIcon className="h-6 w-6" aria-hidden />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{proofFile.name}</p>
                  <p className="mt-0.5 text-xs text-muted">{formatFileSize(proofFile.size)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setProofFile(null)}
                  aria-label="Remove selected file"
                  className="rounded-lg p-2 text-muted transition hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-boss-gold"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
            ) : (
              <label
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-7 text-center transition ${
                  dragging
                    ? 'border-boss-gold bg-boss-gold/[0.08]'
                    : 'border-border bg-background/40 hover:border-boss-gold/45 hover:bg-foreground/[0.02]'
                }`}
              >
                <span className="rounded-xl bg-foreground/[0.06] p-2.5 text-muted">
                  <FileUp className="h-5 w-5" aria-hidden />
                </span>
                <span className="mt-2.5 text-sm font-semibold text-foreground">
                  Choose a screenshot or drop it here
                </span>
                <span className="mt-0.5 text-xs text-muted">JPEG, PNG, or WebP</span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/*"
                  className="sr-only"
                  onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                />
              </label>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-500 dark:text-red-400"
            >
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <Button type="submit" disabled={loading} className="w-full sm:w-auto">
              {loading ? 'Uploading…' : 'Submit transfer proof'}
            </Button>
          </div>
        </form>
      )}
    </section>
  )
}

export function BankTransferDetailsContent() {
  const { user } = useAuth()
  const [selectedAccount, setSelectedAccount] = useState<BankAccountDetails>(
    BANK_TRANSFER_ACCOUNTS[0],
  )
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [recentProofs, setRecentProofs] = useState<BankTransferProof[]>([])

  useEffect(() => {
    let cancelled = false
    fetchMyBankTransferProofs()
      .then((proofs) => {
        if (!cancelled) setRecentProofs(proofs)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 2000)
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }

  const accountNumberKey = `account-${selectedAccount.id}`
  const accountNumberCopied = copiedKey === accountNumberKey
  const bossIdCopied = copiedKey === 'boss-id'

  return (
    <div className="space-y-5">
      <section
        aria-label="Package Boss bank accounts"
        className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6"
      >
        <StepHeader
          step={1}
          title="Choose an account & transfer"
          description="Pick whichever bank works best for you. Both accounts accept JMD transfers."
        />

        <BankAccountSelector selected={selectedAccount} onSelect={setSelectedAccount} />

        <div
          role="tabpanel"
          aria-label={`${selectedAccount.bankName} details`}
          className="mt-4 rounded-xl border border-border bg-background/60 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                Account number
              </p>
              <p className="mt-1 font-mono text-2xl font-black tracking-wider tabular-nums text-foreground">
                {selectedAccount.accountNumber}
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyText(accountNumberKey, selectedAccount.accountNumber)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-boss-gold ${
                accountNumberCopied
                  ? 'bg-boss-green/15 text-boss-green'
                  : 'bg-boss-gold text-black hover:bg-boss-gold-dim'
              }`}
            >
              {accountNumberCopied ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden />
                  Copy account number
                </>
              )}
            </button>
          </div>

          <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3.5 sm:grid-cols-2">
            <DetailField label="Account name" value={selectedAccount.accountName} fullWidth />
            <DetailField label="Bank" value={selectedAccount.bankName} />
            <DetailField label="Branch" value={selectedAccount.branch} />
            <DetailField
              label="Transit code"
              value={selectedAccount.transitCode}
              mono
              copyKey={`transit-${selectedAccount.id}`}
              copiedKey={copiedKey}
              onCopy={copyText}
            />
            <DetailField
              label="Branch code"
              value={selectedAccount.branchCode}
              mono
              copyKey={`branch-${selectedAccount.id}`}
              copiedKey={copiedKey}
              onCopy={copyText}
            />
            <DetailField
              label="SWIFT code"
              value={selectedAccount.swiftCode}
              mono
              copyKey={`swift-${selectedAccount.id}`}
              copiedKey={copiedKey}
              onCopy={copyText}
            />
            <DetailField label="Account type" value={selectedAccount.accountType} />
            <DetailField label="Currency" value={selectedAccount.currency} />
          </dl>
        </div>

        {user?.shipping_id ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-boss-gold/30 bg-boss-gold/[0.06] px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-boss-gold">
                Transfer reference
              </p>
              <p className="mt-0.5 text-xs text-muted">{BANK_TRANSFER_REFERENCE_NOTE}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-background/80 px-2.5 py-1 font-mono text-sm font-bold text-boss-gold">
                {user.shipping_id}
              </span>
              <button
                type="button"
                onClick={() => copyText('boss-id', user.shipping_id)}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground transition hover:border-boss-gold/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-boss-gold"
              >
                {bossIdCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-boss-green" aria-hidden />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden />
                    Copy ID
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-xs text-muted">{BANK_TRANSFER_REFERENCE_NOTE}</p>
        )}
      </section>

      <BankTransferProofUpload
        onProofCreated={(proof) => setRecentProofs((prev) => [proof, ...prev])}
      />

      <RecentProofsSection proofs={recentProofs} />
    </div>
  )
}

export function BankTransferDetailsModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-border bg-background p-5 shadow-xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-boss-gold">
              Payments
            </p>
            <h2 className="mt-0.5 text-xl font-black tracking-tight text-foreground">
              Bank transfer
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted hover:bg-card hover:text-foreground"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <BankTransferDetailsContent />
      </div>
    </div>
  )
}

export const bankTransferGridCardClassName =
  'w-full rounded-xl border border-boss-gold/30 bg-card p-4 text-left text-sm font-semibold shadow-sm shadow-boss-gold/15 transition-colors hover:border-boss-gold/50 hover:shadow-md hover:shadow-boss-gold/25'
