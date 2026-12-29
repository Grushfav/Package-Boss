import { CreditCard, Landmark } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { getErrorMessage } from '../../api/client'
import { fetchPaymentTotal } from '../../api/deliveryRequests'
import { fetchMyPackagePage } from '../../api/packages'
import {
  chargeSavedCard,
  completeCardSetup,
  confirmPaymentAttempt,
  createCheckoutSession,
  deleteSavedCard,
  fetchPaymentConfig,
  fetchSavedCards,
  startCardSetup,
  verifyCardSetup,
  type DimePublicConfig,
  type SavedCard,
} from '../../api/payments'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { formatJmd } from '../../lib/money'
import { mountDimeCard, mountDimePayment, type DimeWidget } from '../../lib/dimeSdk'
import type { Package, PaymentTotalSummary } from '../../types'

export function DashboardPayPage() {
  const widgetRef = useRef<DimeWidget | null>(null)
  const [config, setConfig] = useState<DimePublicConfig | null>(null)
  const [packages, setPackages] = useState<Package[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [quote, setQuote] = useState<PaymentTotalSummary | null>(null)
  const [cards, setCards] = useState<SavedCard[]>([])
  const [selectedCardId, setSelectedCardId] = useState<string>('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [paying, setPaying] = useState(false)
  const [savingCard, setSavingCard] = useState(false)
  const [consent, setConsent] = useState(false)
  const [setupRequestId, setSetupRequestId] = useState<string | null>(null)
  const [needsVerification, setNeedsVerification] = useState(false)
  const [verificationValue, setVerificationValue] = useState('')
  const [widgetOpen, setWidgetOpen] = useState(false)

  const selectedPackages = useMemo(
    () => packages.filter((pkg) => selected.includes(pkg.id)),
    [packages, selected],
  )

  function closeWidget() {
    widgetRef.current?.destroy?.()
    widgetRef.current = null
    setWidgetOpen(false)
  }

  async function reloadCards() {
    setCards(await fetchSavedCards())
  }

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setError('')
      try {
        const [paymentConfig, page, saved] = await Promise.all([
          fetchPaymentConfig(),
          fetchMyPackagePage('payable', 50, 0),
          fetchSavedCards().catch(() => [] as SavedCard[]),
        ])
        if (cancelled) return
        setConfig(paymentConfig)
        setPackages(page.packages)
        setSelected(page.packages.map((pkg) => pkg.id))
        setCards(saved)
        if (saved[0]) setSelectedCardId(saved[0].id)
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
      widgetRef.current?.destroy?.()
    }
  }, [])

  useEffect(() => {
    if (!selected.length) {
      setQuote(null)
      return
    }
    let cancelled = false
    fetchPaymentTotal(selected)
      .then((totals) => {
        if (!cancelled) setQuote(totals)
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [selected])

  function togglePackage(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    )
  }

  async function handleConfirm(attemptId: string) {
    for (let i = 0; i < 8; i += 1) {
      try {
        const attempt = await confirmPaymentAttempt(attemptId)
        if (attempt.status === 'paid') {
          setNotice('Payment confirmed. Your packages are marked paid.')
          const page = await fetchMyPackagePage('payable', 50, 0)
          setPackages(page.packages)
          setSelected(page.packages.map((pkg) => pkg.id))
          return
        }
      } catch {
        await new Promise((resolve) => window.setTimeout(resolve, 1500))
      }
    }
    setError('Payment is still being confirmed. Refresh this page in a moment.')
  }

  async function payWithNewCard() {
    if (!selected.length) {
      setError('Select at least one package to pay.')
      return
    }
    setPaying(true)
    setError('')
    setNotice('')
    closeWidget()
    try {
      const session = await createCheckoutSession(selected)
      if (session.paid) {
        setNotice('These packages are already paid.')
        return
      }
      if (!session.sdk) throw new Error('Checkout could not be started.')
      setWidgetOpen(true)
      widgetRef.current = await mountDimePayment({
        mountId: 'dimepay-widget',
        client_id: session.sdk.client_id,
        order_id: session.sdk.order_id,
        data: session.sdk.data,
        total: session.sdk.total,
        currency: session.sdk.currency,
        test: session.sdk.test,
        onSuccess: () => {
          closeWidget()
          void handleConfirm(session.attempt.id)
        },
        onFailed: (failure) => {
          setError(failure.error?.message || 'The card payment failed.')
        },
        onError: () => {
          setError('The payment form could not be completed. Please try again.')
        },
        onCancel: () => {
          closeWidget()
          setNotice('Checkout cancelled.')
        },
      })
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setPaying(false)
    }
  }

  async function payWithSavedCard() {
    if (!selectedCardId) {
      setError('Choose a saved card.')
      return
    }
    setPaying(true)
    setError('')
    setNotice('')
    try {
      const result = await chargeSavedCard(selected, selectedCardId)
      if (result.paid) {
        setNotice('Payment confirmed. Your packages are marked paid.')
        const page = await fetchMyPackagePage('payable', 50, 0)
        setPackages(page.packages)
        setSelected(page.packages.map((pkg) => pkg.id))
      }
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setPaying(false)
    }
  }

  async function beginSaveCard() {
    if (!consent) {
      setError('Confirm that you want to save this card for future payments.')
      return
    }
    setSavingCard(true)
    setError('')
    setNotice('')
    closeWidget()
    try {
      const setup = await startCardSetup()
      setSetupRequestId(setup.request_id)
      setNeedsVerification(false)
      setWidgetOpen(true)
      widgetRef.current = await mountDimeCard({
        mountId: 'dimepay-widget',
        client_id: setup.client_id,
        card_request_token: setup.card_request_token,
        test: setup.test,
        onSuccess: () => {
          closeWidget()
          void finishCardSetup(setup.request_id)
        },
        onFailed: () => setError('Card setup failed. Please try again.'),
        onError: () => setError('The card form could not be completed.'),
        onCancel: () => {
          closeWidget()
          setNotice('Card setup cancelled.')
        },
      })
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSavingCard(false)
    }
  }

  async function finishCardSetup(requestId: string) {
    try {
      const result = await completeCardSetup(requestId)
      if (result.status === 'SUCCESS' && result.card) {
        setNeedsVerification(false)
        setSetupRequestId(null)
        await reloadCards()
        setSelectedCardId(result.card.id)
        setNotice('Card saved for future payments.')
        return
      }
      if (result.status === 'VERIFICATION') {
        setNeedsVerification(true)
        setNotice(
          result.sandbox_verification_hint
            ? `Enter the verification amount from the statement. Sandbox value: ${result.sandbox_verification_hint}.`
            : 'Enter the verification amount from your card statement.',
        )
        return
      }
      setNotice('Card setup is still processing. Try again in a moment.')
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  async function submitVerification() {
    if (!setupRequestId) return
    const value = Number(verificationValue)
    if (!Number.isFinite(value)) {
      setError('Enter the verification amount.')
      return
    }
    setSavingCard(true)
    setError('')
    try {
      const result = await verifyCardSetup(setupRequestId, value)
      setNeedsVerification(false)
      setSetupRequestId(null)
      setVerificationValue('')
      await reloadCards()
      setSelectedCardId(result.card.id)
      setNotice('Card saved for future payments.')
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSavingCard(false)
    }
  }

  async function removeCard(cardId: string) {
    setError('')
    try {
      await deleteSavedCard(cardId)
      const next = cards.filter((card) => card.id !== cardId)
      setCards(next)
      if (selectedCardId === cardId) setSelectedCardId(next[0]?.id ?? '')
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  if (loading) {
    return <p className="text-sm text-muted">Loading payment options...</p>
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-boss-gold">Payments</p>
        <h1 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">Pay online</h1>
        <p className="mt-1 text-sm text-muted">
          Pay package bills with a card through Dime Pay. You can also save a card for later
          purchases.
        </p>
      </header>

      {!config?.enabled && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Online card payments are not configured on this server yet.
        </div>
      )}

      {config?.test && (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-200">
          Sandbox mode is on. Use a Dime Pay test card. No real money is charged.
        </div>
      )}

      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="text-sm font-bold uppercase tracking-wider text-muted">Packages due</h2>
        {packages.length === 0 ? (
          <p className="mt-3 text-sm text-muted">You have no package bills ready for payment.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {packages.map((pkg) => (
              <li key={pkg.id}>
                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-sm">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selected.includes(pkg.id)}
                      onChange={() => togglePackage(pkg.id)}
                    />
                    <span className="font-mono text-boss-gold">{pkg.tracking_number}</span>
                  </span>
                  <span className="font-semibold">{formatJmd(pkg.total_due_jmd)}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {quote && selectedPackages.length > 0 && (
          <dl className="mt-4 space-y-1 text-sm">
            <div className="flex justify-between text-muted">
              <dt>Packages</dt>
              <dd>{formatJmd(quote.packages_total_jmd)}</dd>
            </div>
            {quote.delivery_fee_jmd > 0 && (
              <div className="flex justify-between text-muted">
                <dt>Delivery fee</dt>
                <dd>{formatJmd(quote.delivery_fee_jmd)}</dd>
              </div>
            )}
            {quote.processing_fee_jmd > 0 && (
              <div className="flex justify-between text-muted">
                <dt>Handling fee</dt>
                <dd>{formatJmd(quote.processing_fee_jmd)}</dd>
              </div>
            )}
            <div className="flex justify-between border-t border-border pt-2 text-base font-black">
              <dt>Total</dt>
              <dd>{formatJmd(quote.total_jmd)}</dd>
            </div>
          </dl>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="text-sm font-bold uppercase tracking-wider text-muted">Saved cards</h2>
        {cards.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No saved cards yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {cards.map((card) => (
              <li
                key={card.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-sm"
              >
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="saved-card"
                    checked={selectedCardId === card.id}
                    onChange={() => setSelectedCardId(card.id)}
                  />
                  <CreditCard className="h-4 w-4 text-boss-gold" />
                  <span>
                    {(card.brand || 'Card').toUpperCase()} ···· {card.last_four || '****'}
                    {card.expiry ? ` · ${card.expiry}` : ''}
                  </span>
                </label>
                <button
                  type="button"
                  className="text-xs font-semibold text-muted hover:text-red-400"
                  onClick={() => void removeCard(card.id)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={!config?.enabled || paying || !selected.length || !selectedCardId}
            onClick={() => void payWithSavedCard()}
          >
            {paying ? 'Processing…' : 'Pay with saved card'}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!config?.enabled || paying || !selected.length}
            onClick={() => void payWithNewCard()}
          >
            Pay with a new card
          </Button>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="text-sm font-bold uppercase tracking-wider text-muted">Save a card</h2>
        <p className="mt-2 text-sm text-muted">
          Card details are entered on Dime Pay’s secure form. Package Boss stores only the card
          brand and last four digits.
        </p>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
            className="mt-1"
          />
          <span>I agree to save this card for future Package Boss payments.</span>
        </label>
        <div className="mt-4">
          <Button
            type="button"
            variant="outline"
            disabled={!config?.enabled || savingCard}
            onClick={() => void beginSaveCard()}
          >
            {savingCard ? 'Starting…' : 'Add a card'}
          </Button>
        </div>
        {needsVerification && (
          <div className="mt-4 space-y-3">
            <Input
              label="Verification amount"
              inputMode="decimal"
              value={verificationValue}
              onChange={(event) => setVerificationValue(event.target.value)}
            />
            <Button type="button" disabled={savingCard} onClick={() => void submitVerification()}>
              Verify card
            </Button>
          </div>
        )}
      </section>

      <div
        id="dimepay-widget"
        className={`min-h-[420px] overflow-hidden rounded-2xl border border-border bg-white ${
          widgetOpen ? 'block' : 'hidden'
        }`}
      />

      {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>}
      {notice && (
        <p className="rounded-lg bg-boss-green/10 px-3 py-2 text-sm text-emerald-300">{notice}</p>
      )}

      <p className="text-sm text-muted">
        Prefer a bank transfer?{' '}
        <Link to="/dashboard/bank-transfer" className="font-semibold text-boss-gold">
          <Landmark className="mr-1 inline h-4 w-4" />
          View bank transfer details
        </Link>
      </p>
    </div>
  )
}
