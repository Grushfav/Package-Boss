import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import axios from 'axios'
import { api } from '../api/client'
import { logoutSession } from '../api/auth'
import { getHomeRoute } from '../lib/routing'
import type { User } from '../types'

interface AuthContextValue {
  user: User | null
  isLoading: boolean
  isAuthenticated: boolean
  homeRoute: string
  setSession: (token: string, user: User) => void
  logout: () => void
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const setSession = useCallback((token: string, nextUser: User) => {
    localStorage.setItem('access_token', token)
    setUser(nextUser)
  }, [])

  const logout = useCallback(() => {
    void logoutSession()
    localStorage.removeItem('access_token')
    setUser(null)
  }, [])

  const refreshUser = useCallback(async () => {
    const token = localStorage.getItem('access_token')
    if (!token) {
      setUser(null)
      setIsLoading(false)
      return
    }
    try {
      const { data } = await api.get<{ user: User }>('/me')
      setUser(data.user)
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined
      if (status === 401 || status === 403) {
        localStorage.removeItem('access_token')
        setUser(null)
      }
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    refreshUser()
  }, [refreshUser])

  // Recover session when a token exists but user state was lost (e.g. post-login navigation race).
  useEffect(() => {
    if (!isLoading && !user && localStorage.getItem('access_token')) {
      void refreshUser()
    }
  }, [isLoading, user, refreshUser])

  const lastFocusRefresh = useRef(0)
  useEffect(() => {
    function handleFocus() {
      if (!localStorage.getItem('access_token')) return
      const now = Date.now()
      if (now - lastFocusRefresh.current < 30_000) return
      lastFocusRefresh.current = now
      void refreshUser()
    }
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [refreshUser])

  const homeRoute = getHomeRoute(user?.role)

  const value = useMemo(
    () => ({
      user,
      isLoading,
      isAuthenticated: !!user,
      homeRoute,
      setSession,
      logout,
      refreshUser,
    }),
    [user, isLoading, homeRoute, setSession, logout, refreshUser],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
