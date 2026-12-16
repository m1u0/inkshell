import { type RefObject, useEffect } from 'react'
import { spaced } from './arrival'

/** A field the student opened on purpose, such as a notebook's name, keeps its own text. */
const isOwnField = (element: Element | null, box: HTMLTextAreaElement): boolean =>
  element !== box && (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) && !element.closest('.excalidraw')

/**
 * Text typed, pasted or dictated anywhere in the window goes into the reply box.
 * The box holds the keyboard; this brings the keyboard back, and catches what arrives before it is back.
 */
export function useTextCapture(box: RefObject<HTMLTextAreaElement | null>): void {
  useEffect(() => {
    const focus = () => box.current?.focus({ preventScroll: true })

    const keydown = (event: KeyboardEvent) => {
      const target = box.current
      const active = document.activeElement
      if (!target || active === target || isOwnField(active, target)) return
      if (event.metaKey || event.ctrlKey || event.altKey || (event.key.length !== 1 && event.key !== 'Backspace' && event.key !== 'Enter')) return
      // Space and Return press a button that was reached with Tab.
      if ((event.key === ' ' || event.key === 'Enter') && active instanceof HTMLButtonElement) return
      // Moving the focus now is enough: the key itself then lands in the box.
      focus()
    }

    const paste = (event: ClipboardEvent) => {
      const target = box.current
      if (!target || isOwnField(document.activeElement, target)) return
      const text = event.clipboardData?.getData('text/plain')
      // Only text has a place here, and the board must never receive a paste.
      event.stopImmediatePropagation()
      event.preventDefault()
      if (!text) return
      focus()
      // Through the editor rather than by setting the value, so undo in the box still works.
      target.dataset.pasted = 'true'
      document.execCommand('insertText', false, spaced(target.value.slice(0, target.selectionStart), text.replace(/\s+$/, '')))
      delete target.dataset.pasted
    }

    // Pressing a control or the board must not take the keyboard away.
    const mousedown = (event: MouseEvent) => {
      const field = (event.target as Element).closest('input, textarea')
      if (field && !field.closest('.excalidraw')) return
      event.preventDefault()
      focus()
    }

    // Clicking away from a field finishes it. This comes first, because the click may also close the field's menu.
    const pointerdown = (event: PointerEvent) => {
      const active = document.activeElement
      if (box.current && active !== event.target && isOwnField(active, box.current)) (active as HTMLElement).blur()
    }

    // A field that closes gives the keyboard back.
    const focusout = (event: FocusEvent) => {
      if (event.target !== box.current && !event.relatedTarget && document.hasFocus()) focus()
    }

    const focusin = (event: FocusEvent) => {
      if ((event.target as Element).closest('.excalidraw')) focus()
    }

    const drop = (event: DragEvent) => event.preventDefault()

    focus()
    window.addEventListener('keydown', keydown, true)
    window.addEventListener('paste', paste, true)
    window.addEventListener('pointerdown', pointerdown, true)
    window.addEventListener('mousedown', mousedown, true)
    window.addEventListener('focusin', focusin)
    window.addEventListener('focusout', focusout)
    window.addEventListener('focus', focus)
    window.addEventListener('dragover', drop, true)
    window.addEventListener('drop', drop, true)
    return () => {
      window.removeEventListener('keydown', keydown, true)
      window.removeEventListener('paste', paste, true)
      window.removeEventListener('pointerdown', pointerdown, true)
      window.removeEventListener('mousedown', mousedown, true)
      window.removeEventListener('focusin', focusin)
      window.removeEventListener('focusout', focusout)
      window.removeEventListener('focus', focus)
      window.removeEventListener('dragover', drop, true)
      window.removeEventListener('drop', drop, true)
    }
  }, [box])
}
