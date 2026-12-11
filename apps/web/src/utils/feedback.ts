type Kind = 'success' | 'error'
let notify: (kind: Kind, message: string) => void = () => undefined

export function setFeedback(handler: typeof notify) {
  notify = handler
}

export function feedback(kind: Kind, message: string) {
  notify(kind, message)
}
