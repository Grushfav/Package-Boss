import { createHmac, createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { eq } from 'drizzle-orm'
import { config, r2Configured } from '../config.js'
import { db } from '../db/index.js'
import { deliveryUploads, type UserRow } from '../db/schema/index.js'
import { AppError } from '../lib/errors.js'

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
const LOCAL_ROOT = join(process.cwd(), 'uploads', 'delivery')

function hmac(key: Buffer | string, value: string) {
  return createHmac('sha256', key).update(value).digest()
}

function sha256Hex(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

function signingKey(secret: string, dateStamp: string) {
  const kDate = hmac(`AWS4${secret}`, dateStamp)
  const kRegion = hmac(kDate, 'auto')
  const kService = hmac(kRegion, 's3')
  return hmac(kService, 'aws4_request')
}

export async function createDeliveryUpload(user: UserRow, purpose: string, contentType: string) {
  if (!ALLOWED_TYPES.has(contentType)) throw new AppError('Upload a JPG, PNG, WEBP, or PDF file.')
  const objectKey = `delivery/${purpose}/${user.id}/${randomUUID()}`
  const [row] = await db
    .insert(deliveryUploads)
    .values({
      ownerUserId: user.id,
      purpose,
      objectKey,
      contentType,
    })
    .returning()

  if (!r2Configured()) {
    return {
      upload_id: row!.id,
      object_key: objectKey,
      upload_url: `/api/uploads/delivery/${row!.id}`,
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      local: true,
    }
  }

  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const host = `${config.r2AccountId}.r2.cloudflarestorage.com`
  const canonicalUri = `/${config.r2Bucket}/${objectKey}`
  const credential = `${config.r2AccessKeyId}/${dateStamp}/auto/s3/aws4_request`
  const signedHeaders = 'host'
  const query = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': credential,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': '900',
    'X-Amz-SignedHeaders': signedHeaders,
  })
  const canonicalQuery = [...query.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
  const canonicalRequest = ['PUT', canonicalUri, canonicalQuery, `host:${host}\n`, signedHeaders, 'UNSIGNED-PAYLOAD'].join(
    '\n',
  )
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, `${dateStamp}/auto/s3/aws4_request`, sha256Hex(canonicalRequest)].join(
    '\n',
  )
  const signature = createHmac('sha256', signingKey(config.r2SecretAccessKey, dateStamp)).update(stringToSign).digest('hex')
  query.set('X-Amz-Signature', signature)
  return {
    upload_id: row!.id,
    object_key: objectKey,
    upload_url: `https://${host}${canonicalUri}?${query.toString()}`,
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    local: false,
  }
}

export async function completeDeliveryUpload(user: UserRow, uploadId: string) {
  const [row] = await db.select().from(deliveryUploads).where(eq(deliveryUploads.id, uploadId)).limit(1)
  if (!row || row.ownerUserId !== user.id) throw new AppError('Upload not found.', 404)
  await db.update(deliveryUploads).set({ completedAt: new Date() }).where(eq(deliveryUploads.id, row.id))
  return { object_key: row.objectKey }
}

export async function saveLocalDeliveryUpload(user: UserRow, uploadId: string, body: Buffer, contentType: string) {
  const [row] = await db.select().from(deliveryUploads).where(eq(deliveryUploads.id, uploadId)).limit(1)
  if (!row || row.ownerUserId !== user.id) throw new AppError('Upload not found.', 404)
  if (contentType && contentType !== row.contentType) throw new AppError('Upload content type does not match.')
  const filePath = join(LOCAL_ROOT, row.objectKey)
  await mkdir(dirname(filePath), { recursive: true })
  await writeFile(filePath, body)
  await db.update(deliveryUploads).set({ completedAt: new Date() }).where(eq(deliveryUploads.id, row.id))
  return { object_key: row.objectKey }
}

export async function readLocalDeliveryUpload(objectKey: string) {
  if (!objectKey.startsWith('delivery/')) throw new AppError('File not found.', 404)
  try {
    return await readFile(join(LOCAL_ROOT, objectKey))
  } catch {
    throw new AppError('File not found.', 404)
  }
}

export function publicObjectUrl(objectKey: string | null | undefined): string | null {
  if (!objectKey) return null
  if (config.r2PublicUrl) return `${config.r2PublicUrl}/${objectKey}`
  return `/api/uploads/delivery-file?key=${encodeURIComponent(objectKey)}`
}
