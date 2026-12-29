import { and, desc, eq, isNull } from 'drizzle-orm'
import { db } from '../db/index.js'
import { otpChallenges } from '../db/schema/index.js'
import { AppError } from '../lib/errors.js'
import { generateOtpCode, hashToken } from '../lib/deliveryCrypto.js'
import { sendEmail } from './emailService.js'
import { config } from '../config.js'

const OTP_TTL_MS = 10 * 60 * 1000

export async function requestOtp(destination: string, purpose: string, channel: 'email' | 'phone' = 'email') {
  const code = generateOtpCode()
  const [row] = await db
    .insert(otpChallenges)
    .values({
      channel,
      destination: destination.trim().toLowerCase(),
      purpose,
      codeHash: hashToken(code),
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    })
    .returning()

  if (channel === 'email') {
    if (config.emailProvider === 'console') {
      console.info(`OTP for ${destination} (${purpose}): ${code}`)
    } else {
      await sendEmail({
        to: destination,
        subject: 'Your Package Boss verification code',
        text: `Your verification code is ${code}. It expires in 10 minutes.`,
      })
    }
  } else {
    console.info(`OTP for phone ${destination} (${purpose}): ${code}`)
  }

  return {
    challenge_id: row!.id,
    expires_at: row!.expiresAt.toISOString(),
    debug_code: config.emailProvider === 'console' ? code : undefined,
  }
}

export async function verifyOtp(challengeId: string, code: string, purpose: string) {
  const [row] = await db.select().from(otpChallenges).where(eq(otpChallenges.id, challengeId)).limit(1)
  if (!row || row.purpose !== purpose) throw new AppError('Verification code is invalid.')
  if (row.consumedAt) throw new AppError('Verification code was already used.')
  if (row.expiresAt.getTime() < Date.now()) throw new AppError('Verification code has expired.')
  if (row.attempts >= 5) throw new AppError('Too many incorrect attempts. Request a new code.')
  const matches = row.codeHash === hashToken(code.trim())
  await db
    .update(otpChallenges)
    .set({ attempts: row.attempts + 1, consumedAt: matches ? new Date() : row.consumedAt })
    .where(eq(otpChallenges.id, row.id))
  if (!matches) throw new AppError('Verification code is incorrect.')
  return row
}

export async function latestOpenOtp(destination: string, purpose: string) {
  const [row] = await db
    .select()
    .from(otpChallenges)
    .where(
      and(
        eq(otpChallenges.destination, destination.trim().toLowerCase()),
        eq(otpChallenges.purpose, purpose),
        isNull(otpChallenges.consumedAt),
      ),
    )
    .orderBy(desc(otpChallenges.createdAt))
    .limit(1)
  return row ?? null
}
