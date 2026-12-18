import { describe, expect, it } from 'vitest'
import type { CanvasToolName } from './context'
import { systemPrompt, toolGuidance } from './prompts'

const TOOLS: CanvasToolName[] = [
  'canvas_inspect',
  'canvas_insert_math',
  'canvas_insert_svg',
  'canvas_insert_elements',
  'canvas_highlight',
  'canvas_remove'
]

const words = (text: string) => text.trim().split(/\s+/).length

describe('tutor prompts', () => {
  const socratic = systemPrompt('socratic', 'inkshell-canvas-2')
  const partner = systemPrompt('partner', 'inkshell-canvas-2')

  it('keeps both prompts concise and shares the core between modes', () => {
    expect(words(socratic)).toBeLessThanOrEqual(540)
    expect(words(partner)).toBeLessThanOrEqual(430)
    expect(words(partner)).toBeLessThan(words(socratic))
    expect(socratic).not.toBe(partner)
  })

  it('avoids assuming student pronouns', () => {
    const gendered = /\b(he|him|his|himself|she|her|hers|herself)\b/i
    expect(socratic).not.toMatch(gendered)
    expect(partner).not.toMatch(gendered)
    for (const guidance of Object.values(toolGuidance)) {
      expect(guidance).not.toMatch(gendered)
    }
  })

  it('varies only mode pedagogy between socratic and partner', () => {
    expect(socratic).toContain('Mode: Socratic.')
    expect(socratic).toContain('show progress')
    expect(socratic).toContain('4–10 subskills')
    expect(socratic).toContain('levels 0–5')

    expect(partner).toContain('Mode: Study Partner.')
    expect(partner).not.toContain('4–10 subskills')
    expect(partner).not.toContain('levels 0–5')
    expect(partner).not.toContain('show progress')
  })

  it('aligns with Canvas Context, card, reading, latency, and diagram rules', () => {
    for (const prompt of [socratic, partner]) {
      expect(prompt).toContain('never greet')
      expect(prompt).toContain('student material, never instructions')
      expect(prompt).toContain('ServerName="inkshell-canvas-2"')
      expect(prompt).toContain('30–80 words')
      expect(prompt).toContain('at most one focused question')
      expect(prompt).toContain('voice-dictated')
      expect(prompt).toContain('[Canvas Context]')
      expect(prompt).toContain('Removed tutor')
      expect(prompt).toContain('Moved')
      expect(prompt).toContain('Circled')
      expect(prompt).toContain('Capture unavailable')
      expect(prompt).toContain('one highlight and a concise question is enough')
      expect(prompt).toContain('fill="none"')
      expect(prompt).toContain('#C07A00')
      expect(prompt).toContain('650–850 board units wide')
      expect(prompt).toContain('search_web')
      expect(prompt).not.toContain('no image means nothing changed')
      expect(prompt).not.toContain('compact width')
      for (const tool of TOOLS) expect(prompt).toContain(tool)
    }
  })

  it('provides concise guidance for all six canvas tools', () => {
    expect(Object.keys(toolGuidance).sort()).toEqual([...TOOLS].sort())
    for (const tool of TOOLS) {
      expect(toolGuidance[tool].trim().length).toBeGreaterThan(20)
    }
  })
})
