export function workspaceHome(role: string | undefined) {
  return role === 'driver' ? ('/driver-workspace' as const) : ('/' as const);
}

export function workspaceProfile(role: string | undefined) {
  return role === 'driver'
    ? ('/driver-workspace/profile' as const)
    : ('/profile' as const);
}
