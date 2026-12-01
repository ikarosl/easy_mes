import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export { isValidIdentityPassword } from '../../domain/identity.js';

const keyLength = 32;
const saltLength = 16;
const cost = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const algorithm = ['scrypt', cost.N, cost.r, cost.p].join('$');
const dummySalt = Buffer.alloc(saltLength);
const dummyKey = Buffer.alloc(keyLength);

export async function hashIdentityPassword(password: string): Promise<string> {
  const salt = randomBytes(saltLength);
  const key = await derivePasswordKey(password, salt);
  return [algorithm, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyIdentityPassword(
  password: string,
  encodedHash: string | undefined,
): Promise<boolean> {
  const hash = readPasswordHash(encodedHash);
  const key = await derivePasswordKey(password, hash?.salt ?? dummySalt);
  const matches = timingSafeEqual(key, hash?.key ?? dummyKey);
  return hash !== undefined && matches;
}

function derivePasswordKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, cost, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function readPasswordHash(
  encodedHash: string | undefined,
): { salt: Buffer; key: Buffer } | undefined {
  if (!encodedHash?.startsWith(algorithm + '$')) return undefined;

  const [saltValue, keyValue, extra] = encodedHash.slice(algorithm.length + 1).split('$');
  if (!saltValue || !keyValue || extra !== undefined) return undefined;

  const salt = Buffer.from(saltValue, 'base64url');
  const key = Buffer.from(keyValue, 'base64url');
  if (
    salt.length !== saltLength ||
    key.length !== keyLength ||
    salt.toString('base64url') !== saltValue ||
    key.toString('base64url') !== keyValue
  )
    return undefined;

  return { salt, key };
}
