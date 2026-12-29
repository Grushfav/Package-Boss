export type UserRole = 'customer' | 'clerk' | 'admin' | 'courier_owner' | 'bearer'

export const WAREHOUSE_ROLES: UserRole[] = ['clerk', 'admin']

export function canAccessWarehouse(role?: string): role is 'clerk' | 'admin' {
  return role === 'clerk' || role === 'admin'
}

export function isAdmin(role?: string): role is 'admin' {
  return role === 'admin'
}

export function isCourierOwner(role?: string): role is 'courier_owner' {
  return role === 'courier_owner'
}

export function isBearer(role?: string): role is 'bearer' {
  return role === 'bearer'
}
