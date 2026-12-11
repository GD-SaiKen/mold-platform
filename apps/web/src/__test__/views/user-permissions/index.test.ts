import { describe, expect, it } from 'vitest'
import { routeAccess } from '@/router/access'
import { visibleMenu } from '@/layouts/default-layout/menu'

describe('administrator access', () => {
  const permissionsPage = { fullPath: '/users/permissions', name: 'permissions', meta: { admin: true } }

  it('keeps the permission and password reset page restricted to administrators', () => {
    const user = { mustChangePassword: false, permissions: { admin: false } }
    expect(visibleMenu(false).some((item) => item.path === permissionsPage.fullPath)).toBe(false)
    expect(routeAccess(permissionsPage, user)).toBe('/molds')
    expect(visibleMenu(true).some((item) => item.path === permissionsPage.fullPath)).toBe(true)
    expect(routeAccess(permissionsPage, { ...user, permissions: { admin: true } })).toBe(true)
  })
})
