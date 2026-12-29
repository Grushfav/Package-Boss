import { ensureDeliverySchema } from '../src/services/deliverySchema.js'
import { seedDeliveryFoundation } from '../src/services/deliveryFoundationService.js'

await ensureDeliverySchema()
await seedDeliveryFoundation()
console.log('schema-ok')
process.exit(0)
