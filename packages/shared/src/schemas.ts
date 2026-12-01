import { z } from 'zod';

export const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
export const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
export const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export const optionalGstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => v === '' || gstinRegex.test(v), {
    message: 'Invalid 15-character GSTIN format (e.g. 27AABCV1234F1Z5)',
  })
  .optional()
  .nullable();

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[0-9]/, 'Password must include a number');

export const birthdaySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid birthday (YYYY-MM-DD)')
  .refine((val) => {
    const [y, m, d] = val.split('-').map(Number);
    if (!y || !m || !d || y < 1900) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
      return false;
    }
    const today = new Date().toISOString().slice(0, 10);
    return val <= today;
  }, 'Enter a valid past birthday date (YYYY-MM-DD)');

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  birthday: birthdaySchema,
  phone: z.string().trim().max(20).optional(),
  password: passwordSchema,
});

export const verifyBirthdaySchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  birthday: birthdaySchema,
});

export const forgotPasswordByBirthdaySchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  birthday: birthdaySchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
  mfaCode: z.string().trim().optional(),
});

export const onboardingBusinessSchema = z.object({
  name: z.string().trim().min(2, 'Business name is required').max(140),
  legalName: z.string().trim().max(180).optional(),
  gstEnabled: z.boolean().default(true),
  gstin: optionalGstinSchema,
  phone: z.string().trim().max(20).optional(),
  email: z.string().trim().email('Invalid business email').optional().or(z.literal('')),
  addressLine1: z.string().trim().max(240).optional(),
  city: z.string().trim().max(80).optional(),
  stateCode: z.string().trim().length(2, 'Select a valid Indian state').default('27'),
  pincode: z.string().trim().max(12).optional(),
  invoicePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(10)
    .regex(/^[A-Z0-9-]+$/, 'Prefix may only contain A-Z, 0-9, and -')
    .default('INV'),
});

export const customerSchema = z.object({
  name: z.string().trim().min(2, 'Customer name is required').max(150),
  companyName: z.string().trim().max(150).optional().nullable(),
  phone: z.string().trim().max(20).optional().nullable(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Invalid email')
    .optional()
    .nullable()
    .or(z.literal('')),
  gstin: optionalGstinSchema,
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || panRegex.test(v), 'Invalid PAN format')
    .optional()
    .nullable(),
  stateCode: z.string().trim().max(2).optional().nullable(),
  billingAddress: z.string().trim().max(400).optional().nullable(),
  shippingAddress: z.string().trim().max(400).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const productSchema = z.object({
  type: z.enum(['PRODUCT', 'SERVICE']).default('PRODUCT'),
  sku: z.string().trim().max(60).optional().nullable(),
  name: z.string().trim().min(2, 'Product/service name is required').max(160),
  description: z.string().trim().max(500).optional().nullable(),
  unit: z.string().trim().min(1).max(30).default('Nos'),
  price: z.coerce.number().min(0, 'Price cannot be negative').max(999999999),
  taxRate: z.coerce.number().min(0, 'Tax rate cannot be negative').max(100, 'Tax rate max 100%'),
  hsnSac: z.string().trim().max(20).optional().nullable(),
  trackStock: z.boolean().default(false),
  stockQuantity: z.coerce.number().min(0).default(0),
  lowStockThreshold: z.coerce.number().min(0).default(5),
});

export const invoiceLineItemSchema = z.object({
  productId: z.string().uuid().optional().nullable(),
  itemName: z.string().trim().min(1, 'Item name is required').max(200),
  itemDescription: z.string().trim().max(500).optional().nullable(),
  sku: z.string().trim().max(60).optional().nullable(),
  hsnSac: z.string().trim().max(20).optional().nullable(),
  unit: z.string().trim().min(1).max(30).default('Nos'),
  quantity: z.coerce.number().finite().positive('Quantity must be > 0').max(9999999),
  unitPrice: z.coerce.number().finite().min(0, 'Unit price cannot be negative').max(999999999),
  discountType: z.enum(['NONE', 'PERCENT', 'FLAT']).default('NONE'),
  discountValue: z.coerce.number().finite().min(0).max(999999999).default(0),
  taxRate: z.coerce.number().finite().min(0).max(100).default(0),
});

export const invoiceUpsertSchema = z.object({
  customerId: z.string().uuid('Select a valid customer'),
  issueDate: z.string().min(1, 'Issue date is required'),
  dueDate: z.string().min(1, 'Due date is required'),
  series: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(10)
    .regex(/^[A-Z0-9-]+$/)
    .optional(),
  placeOfSupplyCode: z.string().trim().length(2, 'Place of supply state code is required'),
  isGstInvoice: z.boolean().default(true),
  taxMode: z.enum(['TAX_EXCLUSIVE', 'TAX_INCLUSIVE']).default('TAX_EXCLUSIVE'),
  invoiceDiscountType: z.enum(['NONE', 'PERCENT', 'FLAT']).default('NONE'),
  invoiceDiscountValue: z.coerce.number().finite().min(0).max(999999999).default(0),
  roundOffEnabled: z.boolean().default(false),
  notes: z.string().trim().max(1000).optional().nullable(),
  terms: z.string().trim().max(1000).optional().nullable(),
  items: z.array(invoiceLineItemSchema).min(1, 'Add at least one line item'),
  idempotencyKey: z.string().trim().max(100).optional(),
});

export const recordPaymentSchema = z.object({
  invoiceId: z.string().uuid('Invoice is required'),
  amount: z.coerce.number().finite().positive('Payment amount must be positive').max(999999999),
  paymentDate: z.string().min(1, 'Payment date is required'),
  method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'OTHER']),
  referenceNumber: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  idempotencyKey: z.string().trim().max(100).optional(),
});

export const reversePaymentSchema = z.object({
  amount: z.coerce.number().finite().positive('Reversal amount must be positive').max(999999999),
  reason: z.string().trim().min(5, 'Provide a clear reason (min 5 characters)').max(400),
  idempotencyKey: z.string().trim().max(100).optional(),
});

export const cancelInvoiceSchema = z.object({
  reason: z.string().trim().min(5, 'Cancellation reason is required (min 5 chars)').max(400),
});

export const creditNoteCreateSchema = z.object({
  reason: z.string().trim().min(5, 'Credit note reason is required').max(400),
  issueDate: z.string().min(1).optional(),
  items: z
    .array(
      z.object({
        itemName: z.string().trim().min(1),
        hsnSac: z.string().trim().max(20).optional().nullable(),
        quantity: z.coerce.number().finite().positive().max(9999999),
        unitPrice: z.coerce.number().finite().positive().max(999999999),
        taxRate: z.coerce.number().finite().min(0).max(100),
      }),
    )
    .min(1, 'Select at least one credit item'),
  idempotencyKey: z.string().trim().max(100).optional(),
});

export const businessSettingsUpdateSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  legalName: z.string().trim().max(180).optional().nullable(),
  gstEnabled: z.boolean().optional(),
  gstin: optionalGstinSchema,
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || panRegex.test(v), 'Invalid PAN format')
    .optional()
    .nullable(),
  phone: z.string().trim().max(20).optional().nullable(),
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
  website: z.string().trim().max(180).optional().nullable(),
  addressLine1: z.string().trim().max(240).optional().nullable(),
  addressLine2: z.string().trim().max(240).optional().nullable(),
  city: z.string().trim().max(80).optional().nullable(),
  stateCode: z.string().trim().length(2).optional(),
  pincode: z.string().trim().max(12).optional().nullable(),
  bankName: z.string().trim().max(120).optional().nullable(),
  bankAccountNumber: z.string().trim().max(40).optional().nullable(),
  bankIfsc: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || ifscRegex.test(v), 'Invalid IFSC code')
    .optional()
    .nullable(),
  bankBranch: z.string().trim().max(120).optional().nullable(),
  upiId: z.string().trim().max(100).optional().nullable(),
  invoicePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(10)
    .regex(/^[A-Z0-9-]+$/)
    .optional(),
  creditNotePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(10)
    .regex(/^[A-Z0-9-]+$/)
    .optional(),
  receiptPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(10)
    .regex(/^[A-Z0-9-]+$/)
    .optional(),
  financialYearRule: z.enum(['APRIL_MARCH', 'CALENDAR']).optional(),
  defaultDueDays: z.coerce.number().int().min(0).max(365).optional(),
  defaultTaxRate: z.coerce.number().min(0).max(100).optional(),
  taxInclusiveDefault: z.boolean().optional(),
  roundOffEnabled: z.boolean().optional(),
  invoiceTemplate: z.enum(['CLASSIC', 'MODERN', 'COMPACT']).optional(),
  defaultTerms: z.string().trim().max(1000).optional().nullable(),
  defaultNotes: z.string().trim().max(1000).optional().nullable(),
});

export const expenseSchema = z.object({
  category: z.string().trim().min(2).max(80),
  vendorName: z.string().trim().max(140).optional().nullable(),
  amount: z.coerce.number().finite().positive('Expense amount must be positive').max(999999999),
  taxAmount: z.coerce.number().finite().min(0).max(999999999).default(0),
  expenseDate: z.string().min(1),
  method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'OTHER']).default('BANK_TRANSFER'),
  reference: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const ticketCreateSchema = z.object({
  subject: z.string().trim().min(4, 'Subject is required').max(180),
  description: z.string().trim().min(10, 'Provide a clear description').max(4000),
  category: z.enum(['GENERAL', 'BILLING', 'GST', 'TECHNICAL', 'ACCOUNT']).default('GENERAL'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
});

export const ticketMessageSchema = z.object({
  body: z.string().trim().min(1, 'Message cannot be empty').max(4000),
  isInternalNote: z.boolean().optional().default(false),
});

export const staffInviteSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email required'),
  roleCode: z.enum(['MANAGER', 'BILLING_STAFF', 'ACCOUNTANT', 'VIEWER']),
});

export const accessRequestCreateSchema = z.object({
  type: z.enum(['SUSPENSION', 'REACTIVATION', 'SENSITIVE_SUPPORT_ACCESS']),
  businessId: z.string().uuid(),
  reason: z.string().trim().min(10, 'Detailed reason is required').max(1000),
  durationMinutes: z.coerce.number().int().min(15).max(480).optional(),
});

export const accessDecisionSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  decisionNote: z.string().trim().min(5, 'Decision note is required').max(1000),
});

export const announcementCreateSchema = z.object({
  title: z.string().trim().min(4).max(160),
  body: z.string().trim().min(10).max(2000),
  severity: z.enum(['INFO', 'MAINTENANCE', 'WARNING']).default('INFO'),
  targetScope: z.enum(['ALL_USERS', 'ADMINS', 'BUSINESS']).default('ALL_USERS'),
  targetBusinessId: z.string().uuid().optional().nullable(),
  expiresAt: z.string().optional().nullable(),
});

export const privacyRequestSchema = z.object({
  type: z.enum(['DATA_EXPORT', 'ACCOUNT_CLOSURE']),
  reason: z.string().trim().min(5, 'Reason is required').max(1000),
});

export const FREE_DAILY_BILL_LIMIT = 10;

export const subscriptionConfigSchema = z.object({
  planName: z.string().trim().min(2, 'Plan name is required').max(80).default('Viora Pro'),
  priceInr: z.coerce.number().finite().positive('Price must be greater than 0').max(1_000_000),
  durationDays: z.coerce.number().int().min(1).max(365).default(30),
  upiId: z.string().trim().max(120).optional().nullable(),
});

export const subscriptionPaymentSubmitSchema = z.object({
  utrReference: z
    .string()
    .trim()
    .min(4, 'Valid UTR / transaction reference is required')
    .max(100),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const subscriptionPaymentReviewSchema = z.object({
  decision: z.enum(['VERIFIED', 'REJECTED']),
  reviewNote: z.string().trim().min(3, 'Review note is required').max(500),
});
