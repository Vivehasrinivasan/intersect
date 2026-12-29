import { useEffect, useState } from 'react'
import type { Profile } from '../../shared/models'
import { loginOptions, type Field } from '../../shared/sync'

export function SignIn({ field }: { field: Field }) {
  const [error, setError] = useState('')
  const [options, setOptions] = useState<Profile[] | null>()
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  async function loadOptions() {
    setLoading(true)
    setError('')
    try {
      setOptions(await loginOptions())
    } catch (err) {
      setError(err instanceof DOMException && err.name === 'TimeoutError'
        ? 'Sign-in is taking longer than expected. Try again.'
        : err instanceof Error ? err.message : 'Could not load BDM accounts. Try again.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadOptions()
  }, [])

  async function openAccount(code: string, password = '') {
    setError('')
    setSubmitting(true)
    try {
      await field.authenticate(code, password)
      return true
    } catch (err) {
      setError(err instanceof DOMException && err.name === 'TimeoutError'
        ? 'Sign-in is taking longer than expected. Try again.'
        : err instanceof Error ? err.message : 'Could not open the account.')
      return false
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form
      className="signin fields card"
      onSubmit={async (e) => {
        e.preventDefault()
        if (loading || submitting || options !== null) return
        const d = new FormData(e.currentTarget)
        await openAccount(String(d.get('code')), String(d.get('password')))
      }}
    >
      <div className="brand">
        <img src="/mark.svg" alt="" />
        Intersect
      </div>
      <h1>{options ? 'Choose your BDM account' : 'Sign in'}</h1>
      {loading ? <p>Loading sign-in…</p> : options ? (
        <label>
          BDM account
          <select name="code" disabled={submitting} defaultValue="" onChange={async (event) => {
            const select = event.currentTarget
            if (!(await openAccount(select.value))) select.value = ''
          }}>
            <option value="" disabled>Select your name</option>
            {options.map((account) => (
              <option key={account.code} value={account.code}>
                {account.name} · {account.territory}
              </option>
            ))}
          </select>
        </label>
      ) : options === null ? (
        <>
          <label>Account username<input required name="code" autoComplete="username" /></label>
          <label>Password<input type="password" required name="password" autoComplete="current-password" /></label>
        </>
      ) : <button type="button" onClick={loadOptions}>Retry</button>}
      {!loading && options === null && (
        <button className="primary" disabled={submitting}>
          {submitting ? 'Opening…' : 'Sign in'}
        </button>
      )}
      {submitting && options && <p role="status">Opening workspace…</p>}
      {options?.length === 0 && <p>Import BDM assignments to add accounts.</p>}
      <small role="alert">{error || field.error}</small>
    </form>
  )
}
