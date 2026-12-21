import { type RefObject, useEffect } from 'react'

/** Adds text to what is already there, with a space between the two when one is needed. */
export const spaced = (before: string, text: string): string => (before && !/\s$/.test(before) && !/^[\s.,;:!?)]/.test(text) ? ` ${text}` : text)

/** A field the student opened on purpose, such as a notebook's name, keeps its own text. */
const isOwnField = (element: Element | null): element is HTMLInputElement => element instanceof HTMLInputElement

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
      if (!target || isOwnField(active)) return
      // The browser reports a lost caret a moment late, and the key may already be here.
      if (active === target) return keepCaret()
      if (event.metaKey || event.ctrlKey || event.altKey || (event.key.length !== 1 && event.key !== 'Backspace' && event.key !== 'Enter')) return
      // Space and Return press a button that was reached with Tab.
      if ((event.key === ' ' || event.key === 'Enter') && active instanceof HTMLButtonElement) return
      // Moving the focus now is enough: the key itself then lands in the box.
      focus()
    }

    const paste = (event: ClipboardEvent) => {
      const target = box.current
      if (!target || isOwnField(document.activeElement)) return
      const text = event.clipboardData?.getData('text/plain')
      // Only text has a place here, and the board must never receive a paste.
      event.stopImmediatePropagation()
      event.preventDefault()
      if (!text) return
      focus()
      // Through the editor rather than by setting the value, so undo in the box still works.
      document.execCommand('insertText', false, spaced(target.value.slice(0, target.selectionStart), text.replace(/\s+$/, '')))
    }

    // Pressing a control or the board must not take the keyboard away.
    const mousedown = (event: MouseEvent) => {
      if ((event.target as Element).closest('input, textarea')) return
      event.preventDefault()
      focus()
    }

    // Clicking away from a field finishes it. This comes first, because the click may also close the field's menu.
    const pointerdown = (event: PointerEvent) => {
      const active = document.activeElement
      if (active !== event.target && isOwnField(active)) active.blur()
    }

    // A field that closes gives the keyboard back.
    const focusout = (event: FocusEvent) => {
      if (event.target !== box.current && !event.relatedTarget) focus()
    }

    const focusin = (event: FocusEvent) => {
      if ((event.target as Element).closest('.excalidraw')) focus()
    }

    // Excalidraw clears the text selection at every press, and a right click selects the word under it. Either takes
    // the caret out of the box but leaves the focus there, and whatever is typed then goes nowhere.
    let caret: [number, number] = [0, 0]
    const keepCaret = () => {
      const target = box.current
      if (!target || document.activeElement !== target) return
      if (target.parentElement!.contains(getSelection()!.anchorNode)) caret = [target.selectionStart, target.selectionEnd]
      else target.setSelectionRange(...caret)
    }

    focus()
    window.addEventListener('keydown', keydown, true)
    window.addEventListener('paste', paste, true)
    window.addEventListener('pointerdown', pointerdown, true)
    window.addEventListener('mousedown', mousedown, true)
    window.addEventListener('focusin', focusin)
    window.addEventListener('focusout', focusout)
    document.addEventListener('selectionchange', keepCaret)
    return () => {
      window.removeEventListener('keydown', keydown, true)
      window.removeEventListener('paste', paste, true)
      window.removeEventListener('pointerdown', pointerdown, true)
      window.removeEventListener('mousedown', mousedown, true)
      window.removeEventListener('focusin', focusin)
      window.removeEventListener('focusout', focusout)
      document.removeEventListener('selectionchange', keepCaret)
    }
  }, [box])
}
