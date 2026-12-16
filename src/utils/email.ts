const EMAIL_PARTS = /^[^\s@]+@[^\s@]+$/

export function isValidEmail(email: string): boolean {
  const atSign = email.indexOf('@')
  const dot = email.indexOf('.', atSign + 2)
  return dot !== -1 && dot < email.length - 1 && EMAIL_PARTS.test(email)
}
