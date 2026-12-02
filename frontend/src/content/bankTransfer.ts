export interface BankAccountDetails {
  id: string
  accountName: string
  bankName: string
  branch: string
  branchCode?: string
  transitCode: string
  swiftCode?: string
  accountNumber: string
  accountType: string
  currency: string
}

export const BANK_TRANSFER_REFERENCE_NOTE =
  'Include your BOSS ID and invoice number in the transfer reference so we can match your payment.'

export const BANK_TRANSFER_ACCOUNTS: BankAccountDetails[] = [
  {
    id: 'ncb',
    accountName: 'Package Boss Shipping & Logistics',
    bankName: 'National Commercial Bank',
    branch: 'Constant Spring',
    branchCode: '00033',
    transitCode: '077',
    swiftCode: 'JNCBJMKX',
    accountNumber: '331825271',
    accountType: 'Current',
    currency: 'JMD',
  },
  {
    id: 'scotiabank',
    accountName: 'Package Boss Shipping & Logistics',
    bankName: 'Scotiabank',
    branch: 'Constant Spring Financial Center',
    transitCode: '21725',
    accountNumber: '86584',
    accountType: 'Savings',
    currency: 'JMD',
  },
]

export const BANK_TRANSFER_DETAILS = {
  ...BANK_TRANSFER_ACCOUNTS[0],
  referenceNote: BANK_TRANSFER_REFERENCE_NOTE,
}

export const SENDER_BANKS = [
  { value: 'ncb', label: 'NCB' },
  { value: 'scotiabank', label: 'Scotiabank' },
  { value: 'jmmb', label: 'JMMB' },
  { value: 'sagicor', label: 'Sagicor Bank' },
  { value: 'cibc', label: 'CIBC FirstCaribbean' },
  { value: 'jn_bank', label: 'JN Bank' },
  { value: 'vm_building_society', label: 'Victoria Mutual' },
  { value: 'other', label: 'Other' },
] as const

export type SenderBank = (typeof SENDER_BANKS)[number]['value']

export function senderBankLabel(value?: string | null): string | undefined {
  if (!value) return undefined
  return SENDER_BANKS.find((bank) => bank.value === value)?.label ?? value
}

export function formatBankTransferDetails(shippingId?: string | null): string {
  const lines = BANK_TRANSFER_ACCOUNTS.flatMap((account, index) => {
    const block = [
      index > 0 ? '' : null,
      `Account name: ${account.accountName}`,
      `Bank: ${account.bankName}`,
      `Branch: ${account.branch}`,
      account.branchCode ? `Branch code: ${account.branchCode}` : null,
      `Transit code: ${account.transitCode}`,
      account.swiftCode ? `SWIFT: ${account.swiftCode}` : null,
      `Account number: ${account.accountNumber}`,
      `Account type: ${account.accountType}`,
      `Currency: ${account.currency}`,
    ]
    return block.filter((line): line is string => line != null)
  })
  lines.push('', BANK_TRANSFER_REFERENCE_NOTE)
  if (shippingId) {
    lines.push('', `Your BOSS ID: ${shippingId}`)
  }
  return lines.join('\n')
}
