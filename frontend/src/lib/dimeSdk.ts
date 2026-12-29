export interface DimeWidget {
  destroy?: () => void
}

export interface DimePaymentResult {
  status?: string
  amount?: number
  currency?: string
  token?: string
}

type InitPaymentOptions = {
  mountId: string
  client_id: string
  order_id: string
  data: string
  total: number
  currency: string
  test: boolean
  origin: string
  styles?: Record<string, string | boolean>
  onReady?: (data: unknown) => void
  onSuccess?: (payment: DimePaymentResult) => void
  onFailed?: (failure: { error?: { message?: string } }) => void
  onError?: (err: unknown) => void
  onCancel?: () => void
}

type InitCardOptions = {
  mountId: string
  client_id: string
  card_request_token: string
  test: boolean
  origin: string
  styles?: Record<string, string | boolean>
  onReady?: (data: unknown) => void
  onSuccess?: (data: unknown) => void
  onFailed?: (err: unknown) => void
  onError?: (err: unknown) => void
  onCancel?: () => void
}

const WIDGET_STYLES = {
  primaryColor: '#EAB308',
  buttonColor: '#EAB308',
  buttonTextColor: '#000000',
  backgroundColor: '#FFFFFF',
  noBorderRadius: false,
}

export async function mountDimePayment(options: Omit<InitPaymentOptions, 'styles' | 'origin'>) {
  const { initPayment } = await import('@dimepay/web-sdk')
  return initPayment({
    ...options,
    origin: window.location.origin,
    styles: WIDGET_STYLES,
  }) as DimeWidget
}

export async function mountDimeCard(options: Omit<InitCardOptions, 'styles' | 'origin'>) {
  const { initCard } = await import('@dimepay/web-sdk')
  return initCard({
    ...options,
    origin: window.location.origin,
    styles: WIDGET_STYLES,
  }) as DimeWidget
}
