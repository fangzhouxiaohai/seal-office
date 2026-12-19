import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import AboutDialog from './AboutDialog'
import logo from '../assets/logo.png'

it('关于页与发布程序使用相同的完整图标', () => {
  render(<AboutDialog />)
  expect(screen.getByRole('img', { name: '海豹办公' }).getAttribute('src')).toBe(logo)
  expect(readFileSync('renderer/src/assets/logo.png').equals(readFileSync('build/icon.png'))).toBe(true)
})
