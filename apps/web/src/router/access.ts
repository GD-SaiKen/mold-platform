type Route = {
  name: unknown
  fullPath: string
  meta: { public?: boolean; admin?: boolean }
}
type User = { mustChangePassword: boolean; permissions: { admin: boolean } } | null

export function intendedRoute(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return '/molds'
  }
  if (/^\/(login|change-password)(?:[/?#]|$)/.test(value)) return '/molds'
  return value
}

export function routeAccess(route: Route, user: User) {
  if (route.meta.public) return true
  if (!user) return { name: 'login', query: { next: intendedRoute(route.fullPath) } }
  if (user.mustChangePassword && route.name !== 'change-password') {
    return { name: 'change-password', query: { next: intendedRoute(route.fullPath) } }
  }
  if (route.meta.admin && !user.permissions.admin) return '/molds'
  return true
}
