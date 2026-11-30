import { useEffect, useRef, useState } from 'react'
import { Button, Checkbox, Input, Segmented } from 'antd'
import { CloudAccount, cloudCall } from './CloudProvider'

// 2.8.0 方案 A：“账号安全”为独立卡片（每段一个主操作，保存按钮靠右），“注销账号”移入独立危险区，
// 与保存操作分开。只调整排版与控件形态，登录、改密、注销的业务流程、接口与校验不变。
export function AccountSecurity({ account, onChanged }: {account:CloudAccount;onChanged:()=>Promise<void>}) {
  const en=document.documentElement.lang==='en-US',t=(zh:string,english:string)=>en?english:zh
  const [open,setOpen]=useState(false),[proof,setProof]=useState<'password'|'sms'>(account.hasPassword?'password':'sms')
  const [current,setCurrent]=useState(''),[password,setPassword]=useState(''),[repeat,setRepeat]=useState(''),[code,setCode]=useState('')
  const [cooldown,setCooldown]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),pending=useRef(false)
  const [deleting,setDeleting]=useState(false),[deletionCode,setDeletionCode]=useState(''),[confirmation,setConfirmation]=useState(''),[acknowledged,setAcknowledged]=useState(false)
  const [feedbackArea,setFeedbackArea]=useState<'password'|'deletion'>('password'),feedback=useRef<HTMLParagraphElement>(null)
  useEffect(()=>{if(!cooldown)return;const timer=setTimeout(()=>setCooldown(value=>value-1),1000);return()=>clearTimeout(timer)},[cooldown])
  useEffect(()=>{if(error&&!busy){feedback.current?.scrollIntoView?.({block:'nearest'});feedback.current?.focus({preventScroll:true})}},[error,busy,feedbackArea])
  const run=async(task:()=>Promise<void>,area:'password'|'deletion'='password')=>{if(pending.current)return;pending.current=true;setFeedbackArea(area);setBusy(true);setError('');setNotice('');try{await task()}catch(e){setError(e instanceof Error?e.message:t('账号操作未完成','The account action was not completed'))}finally{await onChanged().catch(()=>{});pending.current=false;setBusy(false)}}
  const reset=()=>{setCurrent('');setPassword('');setRepeat('');setCode('');setError('');setNotice('')}
  return <>
  <section className="seal-account-security seal-account-card" aria-label={t('账号安全','Account security')}>
    <div className="seal-account-card__head">
      <div>
        <h3>{t('账号安全','Account security')}</h3>
        <p className="seal-account-card__hint">{t('登录密码与云空间恢复密钥独立。设置或重设密码不会改变云文件的加密密钥。','Your sign-in password and cloud recovery key are independent. Setting or resetting the password does not change encrypted cloud files.')}</p>
      </div>
      <Button disabled={busy} aria-expanded={open} aria-controls="seal-password-settings" onClick={()=>{setOpen(!open);reset()}}>{account.hasPassword?t('修改登录密码','Change sign-in password'):t('设置登录密码','Set sign-in password')}</Button>
    </div>
    {open&&<form id="seal-password-settings" method="post" aria-label={t('设置登录密码','Set sign-in password')} onSubmit={event=>{event.preventDefault();setFeedbackArea('password');if(password!==repeat){setError(t('两次输入的新密码不一致','The new passwords do not match'));return}if([...password].length<15||[...password].length>128){setError(t('新密码须为 15–128 个字符','The new password must contain 15–128 characters'));return}void run(async()=>{await cloudCall('setPassword',{password,...(proof==='sms'?{code}:{currentPassword:current})});reset();setNotice(t('密码已更新，其他设备已退出登录。云文件的加密密钥保持不变。','Password updated. Other devices have been signed out. Encrypted cloud files are unchanged.'))})}}>
      {account.hasPassword&&<div className="seal-account-field">
        <span className="seal-account-field__label" id="seal-security-proof">{t('身份验证方式','Verification method')}</span>
        <Segmented aria-labelledby="seal-security-proof" value={proof} disabled={busy} onChange={value=>{setProof(value as 'password'|'sms');setCurrent('');setCode('');setError('')}} options={[{label:t('当前密码','Current password'),value:'password'},{label:t('短信验证码','SMS code'),value:'sms'}]}/>
      </div>}
      {proof==='password'&&account.hasPassword
        ?<p className="seal-account-field"><label htmlFor="seal-security-current">{t('当前登录密码','Current sign-in password')}</label><Input.Password id="seal-security-current" name="current-password" autoComplete="current-password" required value={current} disabled={busy} onChange={event=>setCurrent(event.target.value)}/></p>
        :<p className="seal-account-field"><label htmlFor="seal-security-code">{t('验证绑定手机','Verify phone')} {account.phone}</label><span className="seal-account-field__row"><Input id="seal-security-code" name="code" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6} value={code} disabled={busy} onChange={event=>setCode(event.target.value.replace(/\D/g,''))}/><Button disabled={busy||cooldown>0} onClick={()=>void run(async()=>{await cloudCall('code',{purpose:'password'});setCooldown(60);setNotice(t('验证码已发送到绑定手机','Verification code sent to your phone'))})}>{cooldown?`${cooldown} ${t('秒后重试','seconds before retrying')}`:t('获取账号安全验证码','Get account security code')}</Button></span></p>}
      <p className="seal-account-field"><label htmlFor="seal-security-new">{t('新登录密码','New sign-in password')}</label><Input.Password id="seal-security-new" name="new-password" autoComplete="new-password" aria-describedby="seal-security-password-help" required maxLength={256} value={password} disabled={busy} onChange={event=>{setPassword(event.target.value);setError('')}}/></p>
      <p className="seal-account-field__help" id="seal-security-password-help">{t('15–128 个字符，支持中文、空格和符号。修改后其他设备需要重新登录。','15–128 characters. Chinese, spaces, and symbols are supported. Other devices must sign in again after the change.')}</p>
      <p className="seal-account-field"><label htmlFor="seal-security-repeat">{t('再次输入新密码','Repeat new sign-in password')}</label><Input.Password id="seal-security-repeat" name="confirm-password" autoComplete="new-password" required maxLength={256} value={repeat} disabled={busy} onChange={event=>{setRepeat(event.target.value);setError('')}}/></p>
      <div className="seal-account-card__actions"><Button type="primary" htmlType="submit" loading={busy}>{t('保存登录密码','Save sign-in password')}</Button></div>
    </form>}
    {feedbackArea==='password'&&<>{error&&<p ref={feedback} tabIndex={-1} role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}</>}
  </section>
  <section className="seal-danger-zone" aria-label={t('危险操作','Danger zone')}>
    <div className="seal-danger-zone__head">
      <div>
        <h3>{t('注销账号','Delete account')}</h3>
        <p>{t('永久删除账号、云文件、旧内容与团队空间，不可恢复','Permanently delete your account, cloud files, previous content, and team spaces. This cannot be undone.')}</p>
      </div>
      <Button danger disabled={busy} aria-expanded={deleting} onClick={()=>{setDeleting(!deleting);setDeletionCode('');setConfirmation('');setAcknowledged(false);setError('');setNotice('')}}>{t('注销账号','Delete account')}</Button>
    </div>
    {deleting&&<form method="post" aria-label={t('永久注销账号','Permanently delete account')} onSubmit={event=>{event.preventDefault();setFeedbackArea('deletion');if(!acknowledged||confirmation!=='永久注销海豹办公账号'){setError(t('请阅读注销范围并输入完整确认文字','Read the deletion scope and enter the full confirmation text'));return}void run(async()=>{await cloudCall('deleteAccount',{code:deletionCode,confirm:confirmation})},'deletion')}}>
      <h4>{t('永久删除账号及云数据','Permanently delete account and cloud data')}</h4><p>{t('注销会删除个人云空间的文件、旧内容、回收站、公开内容、共享、标签、设备会话，以及你拥有的团队空间及其文件，并清理服务器保留的对应备份。此操作完成后无法恢复。','Deletion removes your personal cloud files, previous content, recycle bin, public content, shares, tags, device sessions, and team spaces you own, including retained backups. This cannot be undone.')}</p><p>{t('你加入的其他人拥有的团队文档，以及他人已下载的副本仍由其持有人管理。本机文档会保留；请先同步或导出待同步文件。','Team documents owned by others and copies already downloaded remain under their owners. Local documents stay on this device. Sync or export pending files first.')}</p>
      <p className="seal-account-field"><label htmlFor="seal-delete-code">{t('验证绑定手机','Verify phone')} {account.phone}</label><span className="seal-account-field__row"><Input id="seal-delete-code" name="deletion-code" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6} value={deletionCode} disabled={busy} onChange={event=>setDeletionCode(event.target.value.replace(/\D/g,''))}/><Button disabled={busy||cooldown>0} onClick={()=>void run(async()=>{await cloudCall('code',{purpose:'delete-account'});setCooldown(60);setNotice(t('注销验证码已发送到绑定手机','Deletion code sent to your phone'))},'deletion')}>{cooldown?`${cooldown} ${t('秒后重试','seconds before retrying')}`:t('获取注销验证码','Get deletion code')}</Button></span></p>
      <p className="seal-account-field"><label htmlFor="seal-delete-confirm">{t('输入“永久注销海豹办公账号”','Type “永久注销海豹办公账号”')}</label><Input id="seal-delete-confirm" name="confirmation" autoComplete="off" required value={confirmation} disabled={busy} onChange={event=>{setConfirmation(event.target.value);setError('')}}/></p>
      <p><Checkbox checked={acknowledged} disabled={busy} onChange={event=>setAcknowledged(event.target.checked)}>{t('我已保存需要的文件，理解上述删除范围及不可恢复的后果','I saved the files I need and understand the deletion scope and that it cannot be undone.')}</Checkbox></p>
      <div className="seal-account-card__actions"><Button danger type="primary" htmlType="submit" loading={busy} disabled={!acknowledged||confirmation!=='永久注销海豹办公账号'}>{t('永久注销并删除云数据','Permanently delete account and cloud data')}</Button></div>
      {feedbackArea==='deletion'&&<>{error&&<p ref={feedback} tabIndex={-1} role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}</>}
    </form>}
  </section>
  </>
}
