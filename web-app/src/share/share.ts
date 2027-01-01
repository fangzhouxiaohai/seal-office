import { fromBase64, fromBase64Url, toBase64Url, unseal, utf8Bytes, utf8Text } from '../lib/crypto';

export type ShareDocKind = 'word' | 'sheet' | 'ppt' | 'pdf';
export type SharePermission = 'ro' | 'rw';

export interface SharePayload {
  v: 1;
  n: string;
  k: string;
  i: string;
  /** 文档类型（新链接提供；旧链接回退到扩展名判断） */
  t?: ShareDocKind;
  /** 原文件名（含扩展名，仅用于下载与类型判断，不在标题中显示扩展名） */
  f?: string;
  /** 分享权限：ro 仅查看（默认），rw 可编辑（可下载并转存为自己的副本） */
  p?: SharePermission;
}

export interface ParsedShareToken {
  id: string;
  access: string;
  payloadEncoded: string;
  payload: SharePayload;
}

export interface ShareTokenInput {
  id: string;
  access: string;
  payload: SharePayload;
}

export function encodeSharePayload(payload: SharePayload): string {
  return toBase64Url(utf8Bytes(JSON.stringify(payload)));
}

export function encodeShareToken({ id, access, payload }: ShareTokenInput): string {
  return toBase64Url(utf8Bytes(JSON.stringify({ id, a: access, k: encodeSharePayload(payload) })));
}

export function parseShareToken(token: string): ParsedShareToken {
  let outer: unknown;
  try {
    outer = JSON.parse(utf8Text(fromBase64Url(token)));
  } catch {
    throw new Error('分享链接无效或已被截断');
  }
  const box = outer as Record<string, unknown> | null;
  if (!box || typeof box.id !== 'string' || typeof box.a !== 'string' || typeof box.k !== 'string') {
    throw new Error('分享链接格式不受支持');
  }
  if (!/^[0-9a-f-]{36}$/.test(box.id) || !/^[A-Za-z0-9_-]{43}$/.test(box.a)) {
    throw new Error('分享链接凭证无效');
  }
  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(utf8Text(fromBase64Url(box.k)));
  } catch {
    throw new Error('分享链接内容已损坏');
  }
  const inside = parsedPayload as Record<string, unknown> | null;
  if (!inside || inside.v !== 1 || typeof inside.k !== 'string' || typeof inside.i !== 'string') {
    throw new Error('分享链接版本不受支持');
  }
  const t = inside.t === 'word' || inside.t === 'sheet' || inside.t === 'ppt' || inside.t === 'pdf'
    ? inside.t
    : undefined;
  const p: SharePermission | undefined = inside.p === 'rw' ? 'rw' : inside.p === 'ro' ? 'ro' : undefined;
  const payload: SharePayload = {
    v: 1,
    n: typeof inside.n === 'string' ? inside.n : '未命名文件',
    k: inside.k,
    i: inside.i,
    ...(t ? { t } : {}),
    ...(typeof inside.f === 'string' && inside.f ? { f: inside.f } : {}),
    ...(p ? { p } : {}),
  };
  return { id: box.id, access: box.a, payloadEncoded: box.k, payload };
}

export function payloadKeyLength(payload: SharePayload): number {
  try {
    return fromBase64Url(payload.k).byteLength;
  } catch {
    return 0;
  }
}

export async function deriveShareWrapKey(code: string, linkId: string): Promise<Uint8Array> {
  const base = await crypto.subtle.importKey('raw', utf8Bytes(code) as unknown as BufferSource, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: utf8Bytes('seal-share-link:' + linkId) as unknown as BufferSource, iterations: 100000, hash: 'SHA-256' },
    base,
    256,
  );
  return new Uint8Array(bits);
}

export async function unwrapShareFileKey(payload: SharePayload, linkId: string, code: string): Promise<Uint8Array> {
  const keyBytes = fromBase64Url(payload.k);
  if (keyBytes.byteLength === 32) return keyBytes;
  if (keyBytes.byteLength !== 60) throw new Error('链接中的密钥信息不完整，请向分享者索取新链接');
  if (!code || !/^\d{4,8}$/.test(code)) throw new Error('请输入 4–8 位数字访问码');
  const wrapKey = await deriveShareWrapKey(code, linkId);
  try {
    return await unseal(wrapKey, keyBytes, 'seal-share-link:' + linkId);
  } catch {
    throw new Error('访问码不正确，请重新输入');
  }
}

export function decodeBase64(value: string): Uint8Array {
  return fromBase64(value);
}