// 管理后台固定的 28 个权限点，与后端 PERMISSIONS 一一对应
export const permissionOptions = [
  ['overview:read', '查看数据概览'],
  ['users:read', '查看用户管理'],
  ['template:read', '查看演示模板'],
  ['template:review', '审核演示模板'],
  ['knowledge:read', '查看知识内容'],
  ['knowledge:review', '审核知识内容'],
  ['skin:read', '查看皮肤'],
  ['skin:review', '审核皮肤'],
  ['audit:read', '查看操作记录'],
  ['converter:read', '查看文档转换'],
  ['converter:write', '管理文档转换'],
  ['sms:read', '查看短信服务'],
  ['sms:write', '管理短信配置与测试发送'],
  ['releases:read', '查看版本管理'],
  ['releases:write', '发布和管理版本'],
  ['admins:read', '查看管理员'],
  ['admins:write', '管理管理员'],
  ['roles:read', '查看角色'],
  ['roles:write', '管理角色'],
  ['menus:read', '查看菜单'],
  ['menus:write', '编辑菜单'],
  ['ai:config:view', '查看 AI 配置'],
  ['ai:config:edit', '管理 AI 配置'],
  ['ai:usage:view', '查看 AI 用量'],
  ['vip:plan:manage', '管理 VIP 套餐'],
  ['vip:member:view', '查看 VIP 会员与订单'],
  ['quota:config', '配置额度与权益'],
  ['pay:config:manage', '管理支付配置']
].map(([value, label]) => ({ value, label }))

export const permissionLabel = (value: string): string =>
  permissionOptions.find((item) => item.value === value)?.label || value
