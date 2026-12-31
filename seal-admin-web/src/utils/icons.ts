import type { Component } from 'vue'
import {
  Brush,
  ChatDotRound,
  Clock,
  CopyDocument,
  CreditCard,
  DataLine,
  Grid,
  MagicStick,
  Medal,
  Monitor,
  Odometer,
  Reading,
  Setting,
  User,
  UserFilled,
  Wallet
} from '@element-plus/icons-vue'

// 后端菜单图标名到 Element Plus 图标的映射
const iconMap: Record<string, Component> = {
  dashboard: Odometer,
  usergroup: User,
  'view-module': Grid,
  book: Reading,
  palette: Brush,
  time: Clock,
  'file-copy': CopyDocument,
  'system-application': Monitor,
  'user-setting': UserFilled,
  message: ChatDotRound,
  'magic-stick': MagicStick,
  'data-line': DataLine,
  medal: Medal,
  wallet: Wallet,
  setting: Setting,
  'credit-card': CreditCard
}

export const menuIcon = (name?: string): Component => iconMap[name || ''] || Monitor
