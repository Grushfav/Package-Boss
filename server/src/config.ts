import { config as loadEnv } from 'dotenv'
import { resolve } from 'node:path'
import { hyperdriveConnectionString, readEnv } from './cloudflareEnv.js'

const rootEnv = resolve(import.meta.dirname, '../../.env')
loadEnv({ path: rootEnv })
loadEnv()

const INSECURE_SECRET_VALUES = new Set(['', 'dev-secret-change-me', 'change-me-in-production'])

function envBool(key: string, fallback = true): boolean {
  const raw = readEnv(key, fallback ? 'true' : 'false').toLowerCase()
  return !['0', 'false', 'no'].includes(raw)
}

function buildCorsOrigins(): string[] {
  const frontend = readEnv('FRONTEND_URL', 'http://localhost:5173').replace(/\/$/, '')
  const raw = readEnv('CORS_ORIGINS', frontend)
  const origins = new Set(
    raw
      .split(',')
      .map((origin) => origin.trim().replace(/\/$/, ''))
      .filter(Boolean),
  )
  if (frontend) origins.add(frontend)
  return [...origins].sort()
}

export function isProductionEnv(): boolean {
  if (readEnv('NODE_ENV').toLowerCase() === 'production') return true
  const envName = readEnv('FLASK_ENV', readEnv('ENV', 'development')).toLowerCase()
  return envName === 'production'
}

export const config = {
  get port() {
    return parseInt(readEnv('PORT', '5001'), 10)
  },
  get secretKey() {
    return readEnv('SECRET_KEY', 'dev-secret-change-me')
  },
  get databaseUrl() {
    return readEnv('DATABASE_URL', 'sqlite:///package_boss.db')
  },
  get jwtSecretKey() {
    return readEnv('JWT_SECRET_KEY') || readEnv('SECRET_KEY', 'dev-secret-change-me')
  },
  jwtAccessTokenExpiresSec: 60 * 60 * 24,
  get bossIdSeqStart() {
    return parseInt(readEnv('BOSS_ID_SEQ_START', '1000'), 10)
  },
  get frontendUrl() {
    return readEnv('FRONTEND_URL', 'http://localhost:5173').replace(/\/$/, '')
  },
  get corsOrigins() {
    return buildCorsOrigins()
  },
  get warehouseLine1() {
    return readEnv('WAREHOUSE_LINE1', '2201 SW 59th Terrace')
  },
  get warehouseCity() {
    return readEnv('WAREHOUSE_CITY', 'West Park')
  },
  get warehouseState() {
    return readEnv('WAREHOUSE_STATE', 'FL')
  },
  get warehouseZip() {
    return readEnv('WAREHOUSE_ZIP', '33023')
  },
  get warehouseCountry() {
    return readEnv('WAREHOUSE_COUNTRY', 'US')
  },
  get emailProvider() {
    return readEnv('EMAIL_PROVIDER', 'console')
  },
  get emailApiUrl() {
    return readEnv('EMAIL_API_URL').replace(/\/$/, '')
  },
  get emailApiKey() {
    return readEnv('EMAIL_API_KEY')
  },
  get imageUploadUrl() {
    return readEnv('IMAGE_UPLOAD_URL')
  },
  get imageApiKey() {
    return readEnv('IMAGE_API_KEY')
  },
  get imageUploadWorkerUrl() {
    return readEnv('IMAGE_UPLOAD_WORKER_URL').replace(/\/$/, '')
  },
  get imageUploadApiKey() {
    return readEnv('IMAGE_UPLOAD_API_KEY') || readEnv('IMAGE_API_KEY')
  },
  get defaultFromEmail() {
    return readEnv('DEFAULT_FROM_EMAIL', 'info@packagebossja.com')
  },
  get defaultFromName() {
    return readEnv('DEFAULT_FROM_NAME', 'Package Boss')
  },
  get emailLogoUrl() {
    return readEnv('EMAIL_LOGO_URL')
  },
  get whatsappProvider() {
    return readEnv('WHATSAPP_PROVIDER', 'console')
  },
  get whatsappAccessToken() {
    return readEnv('WHATSAPP_ACCESS_TOKEN')
  },
  get whatsappPhoneNumberId() {
    return readEnv('WHATSAPP_PHONE_NUMBER_ID')
  },
  get whatsappApiVersion() {
    return readEnv('WHATSAPP_API_VERSION', 'v21.0')
  },
  get storagePublicUrl() {
    return readEnv('STORAGE_PUBLIC_URL').replace(/\/$/, '')
  },
  get localUploadsEnabled() {
    return envBool('LOCAL_UPLOADS_ENABLED', true)
  },
  get localUploadRoot() {
    return readEnv('LOCAL_UPLOAD_ROOT')
  },
  get adminEmail() {
    return readEnv('ADMIN_EMAIL').toLowerCase()
  },
  get clerkEmail() {
    return (readEnv('CLERK_EMAIL') || readEnv('STAFF_EMAIL')).toLowerCase()
  },
  get googleClientId() {
    return readEnv('GOOGLE_CLIENT_ID')
  },
  get facebookAppId() {
    return readEnv('FACEBOOK_APP_ID')
  },
  get facebookAppSecret() {
    return readEnv('FACEBOOK_APP_SECRET')
  },
}

export function validateProductionConfig(): void {
  if (!isProductionEnv()) return
  const errors: string[] = []
  if (INSECURE_SECRET_VALUES.has(config.secretKey)) {
    errors.push('SECRET_KEY must be set to a secure random value in production')
  }
  if (INSECURE_SECRET_VALUES.has(config.jwtSecretKey)) {
    errors.push('JWT_SECRET_KEY must be set to a secure random value in production')
  } else if (config.jwtSecretKey === config.secretKey) {
    errors.push('JWT_SECRET_KEY must differ from SECRET_KEY in production')
  }
  const databaseUrl = readEnv('DATABASE_URL')
  if (!databaseUrl && !hyperdriveConnectionString()) {
    errors.push('DATABASE_URL or a Hyperdrive binding must be set in production')
  } else if (databaseUrl.toLowerCase().startsWith('sqlite')) {
    errors.push('DATABASE_URL must not use SQLite in production')
  }
  if (errors.length) {
    throw new Error(`Production configuration invalid:\n${errors.map((e) => `  - ${e}`).join('\n')}`)
  }
}
