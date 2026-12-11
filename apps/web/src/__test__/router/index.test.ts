import { describe, expect, it } from 'vitest'
import { routeAccess, intendedRoute } from '@/router/access'

describe('session route access', () => {
  it('keeps the intended route across authentication', () => {
    expect(routeAccess({ fullPath: '/repairs/one?q=3', name: 'repair-detail', meta: {} }, null))
      .toEqual({ name: 'login', query: { next: '/repairs/one?q=3' } })
    expect(intendedRoute('/repairs/one?q=3')).toBe('/repairs/one?q=3')
    expect(intendedRoute('//outside.example/')).toBe('/molds')
  })

  it('preserves the local Agent confirmation link through login and password change', () => {
    const fullPath = '/agent/write-proposals/one'
    const route = { name: 'agent-write-proposal', fullPath, meta: {} }
    expect(routeAccess(route, null)).toEqual({ name: 'login', query: { next: fullPath } })
    expect(routeAccess(route, { mustChangePassword: true, permissions: { admin: false } }))
      .toEqual({ name: 'change-password', query: { next: fullPath } })
    expect(intendedRoute(fullPath)).toBe(fullPath)
  })

  it('routes forced password changes before the shell', () => {
    const user = { mustChangePassword: true, permissions: { admin: false } }
    expect(routeAccess({ fullPath: '/molds', name: 'molds', meta: {} }, user))
      .toEqual({ name: 'change-password', query: { next: '/molds' } })
  })
})
