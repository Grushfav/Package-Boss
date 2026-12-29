import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { getHomeRoute } from '../../lib/routing'
import { canAccessWarehouse, isAdmin, isBearer, isCourierOwner } from '../../lib/roles'

function LoadingScreen() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center text-muted">
      Loading...
    </div>
  )
}

function loginRedirect(path: string) {
  return `/login?next=${encodeURIComponent(path)}`
}

function hasStoredAccessToken() {
  return !!localStorage.getItem('access_token')
}

/** Wait for AuthContext to catch up after setSession writes localStorage. */
function useAuthGate() {
  const { isAuthenticated, isLoading, user, refreshUser } = useAuth()
  const hasStoredToken = hasStoredAccessToken()
  const isPendingSession = hasStoredToken && !user

  useEffect(() => {
    if (isPendingSession && !isLoading) {
      void refreshUser()
    }
  }, [isPendingSession, isLoading, refreshUser])

  return {
    user,
    isAuthenticated,
    isChecking: isLoading || isPendingSession,
  }
}

export function RequireAuth() {
  const { isAuthenticated, isChecking } = useAuthGate()
  const location = useLocation()

  if (isChecking) return <LoadingScreen />
  if (!isAuthenticated) return <Navigate to={loginRedirect(location.pathname)} replace />
  return <Outlet />
}

export function RequireWarehouse() {
  const { user, isAuthenticated, isChecking } = useAuthGate()
  const location = useLocation()

  if (isChecking) return <LoadingScreen />
  if (!isAuthenticated) return <Navigate to={loginRedirect(location.pathname)} replace />
  if (!canAccessWarehouse(user?.role)) {
    return <Navigate to={getHomeRoute(user?.role)} replace />
  }
  return <Outlet />
}

export function RequireCourier() {
  const { user, isAuthenticated, isChecking } = useAuthGate()
  const location = useLocation()

  if (isChecking) return <LoadingScreen />
  if (!isAuthenticated) return <Navigate to={loginRedirect(location.pathname)} replace />
  if (!isCourierOwner(user?.role) && !isAdmin(user?.role)) {
    return <Navigate to={getHomeRoute(user?.role)} replace />
  }
  return <Outlet />
}

export function RequireBearer() {
  const { user, isAuthenticated, isChecking } = useAuthGate()
  const location = useLocation()

  if (isChecking) return <LoadingScreen />
  if (!isAuthenticated) return <Navigate to={loginRedirect(location.pathname)} replace />
  if (!isBearer(user?.role)) {
    return <Navigate to={getHomeRoute(user?.role)} replace />
  }
  return <Outlet />
}

export function RequireAdmin() {
  const { user, isAuthenticated, isChecking } = useAuthGate()
  const location = useLocation()

  if (isChecking) return <LoadingScreen />
  if (!isAuthenticated) return <Navigate to={loginRedirect(location.pathname)} replace />
  if (!isAdmin(user?.role)) {
    return <Navigate to={getHomeRoute(user?.role)} replace />
  }
  return <Outlet />
}
