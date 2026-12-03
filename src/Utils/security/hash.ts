import { hash, compare } from 'bcrypt';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const otpSecret = (): string => {
  // Read lazily because dotenv is loaded after module imports.
  const secret = process.env.OTP_HASH_SECRET;
  if (!secret || !secret.trim()) throw new Error('OTP_HASH_SECRET is required');
  return secret;
};

const otpDigest = (otp: string, nonce: string, secret: string): Buffer =>
  createHmac('sha256', secret).update(`otp:v1:${nonce}:${otp}`, 'utf8').digest();

export const generateOTPHash = async (otp: string): Promise<string> => {
  const secret = otpSecret();
  // Keep each issuance distinct for repository compare-and-swap checks.
  const nonce = randomBytes(16).toString('hex');
  return `hmac-sha256:v1:${nonce}:${otpDigest(otp, nonce, secret).toString('hex')}`;
};

export const compareOTPHash = async (otp: string, stored: string): Promise<boolean> => {
  const secret = otpSecret();
  // Reject legacy bcrypt and malformed records; never fall back to unkeyed hashing.
  const parts = /^hmac-sha256:v1:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(stored);
  if (!parts || parts[0] !== stored) return false;
  return timingSafeEqual(otpDigest(otp, parts[1]!, secret), Buffer.from(parts[2]!, 'hex'));
};

export const generateHash = async (
  plaintext: string,
  saltRounds: number = Number(process.env.SALT_ROUNDS),
): Promise<string> => {
  return await hash(plaintext, saltRounds);
};

export const compareHash = async (plaintext: string, hashedText: string): Promise<boolean> => {
  return await compare(plaintext, hashedText);
};
