export function escapeHtml(value: unknown) {
  const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
  return String(value ?? '').replace(/[&<>"']/g, (char) => entities[char])
}

export function businessToday() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

export function inputValue(id: string) {
  return document.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('#' + id)?.value.trim() ?? ''
}

type Actions = Record<string, (value: string, extra: string) => void | Promise<void>>

export function bindActions(app: HTMLElement, actions: Actions, onError: (error: unknown) => void) {
  for (const eventName of ['click', 'input', 'change']) {
    app.addEventListener(eventName, (event) => {
      if (!(event.target instanceof Element)) return
      const attribute = 'data-' + eventName
      const element = event.target.closest<HTMLElement>('[' + attribute + ']')
      const name = element?.getAttribute(attribute)
      if (!element || !name || !Object.hasOwn(actions, name)) return
      if (eventName === 'click') event.preventDefault()
      void Promise.resolve().then(() => actions[name](element.dataset.value ?? '', element.dataset.extra ?? '')).catch(onError)
    })
  }
}
