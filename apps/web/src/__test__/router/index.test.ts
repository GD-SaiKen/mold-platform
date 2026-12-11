import { describe, expect, it } from 'vitest'
import { routeAccess, intendedRoute } from '@/router/access'

describe('session route access', () => {
  it('keeps the intended route across authentication', () => {
    expect(routeAccess({ fullPath: '/repairs/one?q=3', name: 'repair-detail', meta: {} }, null))
      .toEqual({ name: 'login', query: { next: '/repairs/one?q=3' } })
    expect(intendedRoute('/repairs/one?q=3')).toBe('/repairs/one?q=3')
    expect(intendedRoute('//outside.example/')).toBe('/molds')
  })

  it('routes forced password changes before the shell', () => {
    const user = { mustChangePassword: true, permissions: { admin: false } }
    expect(routeAccess({ fullPath: '/molds', name: 'molds', meta: {} }, user))
      .toEqual({ name: 'change-password', query: { next: '/molds' } })
  })
})
