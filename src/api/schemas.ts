export const accountSchema = {
  type: 'object',
  additionalProperties: false, // the API must not leak extra fields (e.g. owner)
  required: ['id', 'type', 'balance', 'currency'],
  properties: {
    id: { type: 'string', pattern: '^ACC-\\d{4,}$' },
    type: { enum: ['checking', 'savings'] },
    balance: { type: 'number' },
    currency: { const: 'EUR' },
  },
} as const;

export const transferSchema = {
  type: 'object',
  required: ['id', 'fromAccount', 'toAccount', 'amount', 'balanceAfter', 'at'],
  properties: {
    id: { type: 'string', pattern: '^TX-' },
    fromAccount: { type: 'string' },
    toAccount: { type: 'string' },
    amount: { type: 'number', exclusiveMinimum: 0 },
    balanceAfter: { type: 'number', minimum: 0 },
    description: { type: 'string' },
    at: { type: 'string' },
  },
} as const;

export const transactionPageSchema = {
  type: 'object',
  required: ['total', 'limit', 'offset', 'items'],
  properties: {
    total: { type: 'integer' },
    limit: { type: 'integer' },
    offset: { type: 'integer' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'accountId', 'type', 'amount', 'balanceAfter', 'counterparty', 'at'],
        properties: {
          type: { enum: ['debit', 'credit'] },
          amount: { type: 'number' },
          balanceAfter: { type: 'number' },
        },
      },
    },
  },
} as const;

export const errorSchema = {
  type: 'object',
  required: ['error'],
  properties: { error: { type: 'string', minLength: 1 } },
} as const;
