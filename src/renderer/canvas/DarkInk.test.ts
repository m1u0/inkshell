import { expect, test } from 'vitest'
import { DARK_INK } from './DarkInk'

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
const dark = (hex: string) => DARK_INK.slice(0, 3).map((row) => rgb(hex).reduce((sum, channel, i) => sum + channel * row[i]!, row[4]))

test.each([
  ['ink', '#1e222b', '#ecedef'],
  ['blue', '#2b5cc4', '#8fb2ff'],
  ['red', '#b9382f', '#ff9c92']
])('board %s turns into its dark color', (_, from, to) => {
  dark(from).forEach((channel, i) => expect(Math.abs(channel - rgb(to)[i]!)).toBeLessThan(0.012))
})
