// WebCrypto 云空间加密：与旧客户端 main/cloud/crypto.js 的密文布局一致。
// 密文布局 iv(12) || tag(16) || ciphertext；WebCrypto 需要 ciphertext || tag。
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function utf8Bytes(text: string): Uint8Array {
  return encoder.encode(text);
}

export function utf8Text(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function fromBase64Url(value: string): Uint8Array {
  const text = value.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '');
  return fromBase64(text + '==='.slice((text.length + 3) % 4));
}

export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

export function randomId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
}

export function randomBase64Url(byteLength: number): string {
  return toBase64Url(randomBytes(byteLength));
}

function webCryptoCipher(sealed: Uint8Array): Uint8Array {
  const result = new Uint8Array(sealed.length - 12);
  result.set(sealed.subarray(28), 0);
  result.set(sealed.subarray(12, 28), sealed.length - 28);
  return result;
}

async function importAesKey(raw: Uint8Array, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  if (raw.byteLength !== 32) throw new Error('加密密钥长度无效');
  return crypto.subtle.importKey('raw', raw as unknown as BufferSource, 'AES-GCM', false, [usage]);
}

export async function seal(key: Uint8Array, plain: Uint8Array, context: string): Promise<Uint8Array> {
  const iv = randomBytes(12);
  const cryptoKey = await importAesKey(key, 'encrypt');
  const encrypted = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource, additionalData: encoder.encode(context) as unknown as BufferSource, tagLength: 128 },
    cryptoKey,
    plain as unknown as BufferSource,
  ));
  const ciphertext = encrypted.subarray(0, encrypted.length - 16);
  const tag = encrypted.subarray(encrypted.length - 16);
  const output = new Uint8Array(12 + 16 + ciphertext.length);
  output.set(iv, 0);
  output.set(tag, 12);
  output.set(ciphertext, 28);
  return output;
}

export async function unseal(key: Uint8Array, sealed: Uint8Array, context: string): Promise<Uint8Array> {
  if (sealed.length < 28) throw new Error('加密文件不完整');
  const iv = sealed.subarray(0, 12);
  const cryptoKey = await importAesKey(key, 'decrypt');
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource, additionalData: encoder.encode(context) as unknown as BufferSource, tagLength: 128 },
      cryptoKey,
      webCryptoCipher(sealed) as unknown as BufferSource,
    );
    return new Uint8Array(plain);
  } catch {
    throw new Error('解密失败：密钥不正确或加密文件已损坏');
  }
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}
