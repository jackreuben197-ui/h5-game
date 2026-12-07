// Login attempts can overlap. Resume background previews only after the last attempt ends.
let authenticationDepth = 0

export function beginAccountAuthentication(): () => void {
  authenticationDepth += 1
  let finished = false
  return () => {
    if (finished) return
    finished = true
    authenticationDepth -= 1
  }
}

export function isAccountAuthenticationActive(): boolean {
  return authenticationDepth > 0
}

export function shouldPauseSessionPreview(token: string): boolean {
  return !token.trim() && isAccountAuthenticationActive()
}
