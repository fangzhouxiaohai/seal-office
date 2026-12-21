import { it, expect } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { EyeButton, EyeDisplay } from './EyeComfort'

it('默认关闭，跨文档同步，重开保留且可还原', () => {
  const ui = <><EyeDisplay/><EyeButton/><EyeButton/></>
  const a = render(ui)
  const buttons = a.getAllByRole('button', {name:'护眼模式'})
  expect(buttons[0].getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(buttons[0])
  expect(buttons[1].getAttribute('aria-pressed')).toBe('true')
  expect(document.documentElement.dataset.eyeComfort).toBe('on')
  a.unmount()
  const b = render(ui)
  expect(b.getAllByRole('button')[0].getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(b.getAllByRole('button')[1])
  expect(document.documentElement.dataset.eyeComfort).toBeUndefined()
})
