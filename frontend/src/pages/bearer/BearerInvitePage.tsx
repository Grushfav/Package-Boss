import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { getErrorMessage } from '../../api/client'
import { acceptBearerInvite, previewBearerInvite } from '../../api/deliveries'
import { useAuth } from '../../context/AuthContext'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'

export function BearerInvitePage() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const navigate = useNavigate()
  const { setSession } = useAuth()
  const [preview, setPreview] = useState<{ name: string; email: string; org_name: string } | null>(null)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    void previewBearerInvite(token)
      .then(setPreview)
      .catch((err) => setError(getErrorMessage(err)))
  }, [token])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    try {
      const result = await acceptBearerInvite({ token, password })
      setSession(result.access_token, result.user)
      navigate('/bearer', { replace: true })
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-2xl font-black">Join {preview?.org_name ?? 'the fleet'} as a driver</h1>
      {preview && (
        <p className="mt-2 text-sm text-muted">
          {preview.name} · {preview.email}
        </p>
      )}
      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
      <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-3">
        <Input label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <Button type="submit" fullWidth>
          Set password and continue
        </Button>
      </form>
    </div>
  )
}
