import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getErrorMessage } from '../api/client'
import { registerCourier, requestOtp } from '../api/deliveries'
import { useAuth } from '../context/AuthContext'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'

const PARISHES = [
  'Kingston',
  'St. Andrew',
  'St. Thomas',
  'Portland',
  'St. Mary',
  'St. Ann',
  'Trelawny',
  'St. James',
  'Hanover',
  'Westmoreland',
  'St. Elizabeth',
  'Manchester',
  'Clarendon',
  'St. Catherine',
]

export function CourierSignupPage() {
  const navigate = useNavigate()
  const { setSession } = useAuth()
  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    email: '',
    contact_number: '',
    business_name: '',
    password: '',
    parish: 'Kingston',
  })
  const [otpChannel, setOtpChannel] = useState<'email' | 'phone'>('email')
  const [otp, setOtp] = useState('')
  const [challengeId, setChallengeId] = useState('')
  const [debugCode, setDebugCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function update(key: string, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  async function sendCode() {
    setBusy(true)
    setError('')
    try {
      const result = await requestOtp(
        otpChannel === 'phone'
          ? { phone: form.contact_number, purpose: 'courier_signup' }
          : { email: form.email, purpose: 'courier_signup' },
      )
      setChallengeId(result.challenge_id)
      setDebugCode(result.debug_code ?? '')
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await registerCourier({ ...form, challenge_id: challengeId, otp_code: otp })
      setSession(result.access_token, result.user)
      navigate('/courier', { replace: true })
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-2xl font-black">Courier company signup</h1>
      <p className="mt-2 text-sm text-muted">Register your company, then wait for document review. Drivers join from an invite.</p>
      <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-3">
        {error && <p className="text-sm text-red-400">{error}</p>}
        <Input label="First name" value={form.first_name} onChange={(e) => update('first_name', e.target.value)} required />
        <Input label="Last name" value={form.last_name} onChange={(e) => update('last_name', e.target.value)} required />
        <Input label="Business name" value={form.business_name} onChange={(e) => update('business_name', e.target.value)} required />
        <Input label="Email" type="email" value={form.email} onChange={(e) => update('email', e.target.value)} required />
        <Input label="Phone" value={form.contact_number} onChange={(e) => update('contact_number', e.target.value)} required />
        <label className="block text-sm">
          Parish
          <select
            value={form.parish}
            onChange={(e) => update('parish', e.target.value)}
            className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2"
          >
            {PARISHES.map((parish) => (
              <option key={parish} value={parish}>
                {parish}
              </option>
            ))}
          </select>
        </label>
        <Input label="Password" type="password" value={form.password} onChange={(e) => update('password', e.target.value)} required />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setOtpChannel('email')}
            className={`rounded-full px-3 py-1 text-xs ${otpChannel === 'email' ? 'bg-boss-gold text-black' : 'border border-border'}`}
          >
            Email OTP
          </button>
          <button
            type="button"
            onClick={() => setOtpChannel('phone')}
            className={`rounded-full px-3 py-1 text-xs ${otpChannel === 'phone' ? 'bg-boss-gold text-black' : 'border border-border'}`}
          >
            Phone OTP
          </button>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => void sendCode()} disabled={busy}>
            Send code
          </Button>
          <Input label="OTP" value={otp} onChange={(e) => setOtp(e.target.value)} />
        </div>
        {debugCode && <p className="text-xs text-muted">Dev code: {debugCode}</p>}
        <Button type="submit" disabled={busy || !challengeId} fullWidth>
          Create courier account
        </Button>
      </form>
      <Link to="/login" className="mt-4 inline-block text-sm text-boss-gold">
        Already registered? Sign in
      </Link>
    </div>
  )
}
