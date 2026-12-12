import { readFileSync } from 'node:fs'
import { render } from '@testing-library/react'
import { expect, it } from 'vitest'
import { App as AntdApp } from 'antd'
import FontPicker from './FontPicker'

const 样式 = ['fonts/fonts.css', 'styles.css', 'styles/flatDesktop.css']
  .map(路径 => readFileSync(__dirname + '/../' + 路径, 'utf8'))
  // 仅载入功能区相关规则，避免测试环境无法解析其他模块使用的现代样式语法。
  .flatMap(文件 => 文件.match(/^\.(?:wps-ribbon-|seal-font-trigger)[^{}]+\{[^{}]*\}/gm) ?? [])
  .join('\n')

it.each(['', 'wps-ribbon-panel--compact'])('功能区 %s 在横排按钮中显示选区字体并随字体切换更新', 模式 => {
  const 控件 = (字体: string) => <AntdApp>
    <style>{样式}</style>
    <div className={'wps-ribbon-panel ' + 模式}><FontPicker currentValue={字体} /></div>
  </AntdApp>
  const { container, rerender } = render(控件('仿宋'))
  const 按钮 = container.querySelector('.seal-font-trigger')!
  const 标签 = 按钮.querySelector('.wps-ribbon-button__value')!
  expect(getComputedStyle(按钮).flexDirection).toBe('row')
  expect(getComputedStyle(标签).display).not.toBe('none')
  expect(标签).toHaveTextContent('仿宋')
  rerender(控件('"Microsoft YaHei", sans-serif'))
  expect(标签).toHaveTextContent('Microsoft YaHei')
})
