import { z } from 'zod';
import { amountInput, billInput, paidInput, payInput } from '../services/BillService.ts';
import { paymentSourceInput } from '../services/PaymentSourceService.ts';
import { preferencesInput } from '../services/PreferencesService.ts';
import { subscriptionCreate, subscriptionInput, subscriptionPatch } from '../services/SubscriptionService.ts';

const ID_PARAM = { name: 'id', in: 'path', required: true, schema: { type: 'string' } };
const ERRORS = {
  '400': { description: 'Validation failed; error.message says which field' },
  '401': { description: 'Missing or invalid credentials' },
  '403': { description: 'Read-only key used for a write' },
  '404': { description: 'Not found, or not owned by the caller' },
};
// A new row has no id to miss, and deleting takes no body.
const CREATE_ERRORS = { '400': ERRORS['400'], '401': ERRORS['401'], '403': ERRORS['403'] };
const DELETE_ERRORS = { '401': ERRORS['401'], '403': ERRORS['403'], '404': ERRORS['404'] };

/**
 * The REST API's OpenAPI 3 description. Request bodies come straight from
 * the zod schemas the services validate with, so the spec cannot drift from
 * the real rules. Paths and response shapes are written out here: change
 * them together with the controllers.
 */
export class OpenApiDocument {
  readonly #baseUrl: string;

  constructor(baseUrl: string) {
    this.#baseUrl = baseUrl;
  }

  toJSON() {
    return {
      openapi: '3.0.3',
      info: {
        title: 'recr API',
        version: '1.0.0',
        description:
          'Personal subscription tracker. Authenticate with `Authorization: Bearer recr_...` (API key from Settings -> AI access) or an OAuth access token. Every response is `{ data, error }`; on success `error` is null. Each subscription keeps its own billing currency; totals are converted to the user display currency. Read-only keys get 403 on POST/PUT/PATCH/DELETE. Assistants should prefer the MCP endpoint (POST /mcp), which describes its own tools.',
      },
      servers: [{ url: this.#baseUrl }],
      security: [{ bearer: [] }],
      components: {
        securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
        schemas: {
          SubscriptionCreate: this.#schema(subscriptionCreate.zod),
          SubscriptionInput: this.#schema(subscriptionInput.zod),
          Subscription: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              name: { type: 'string' },
              amount: { type: 'number' },
              currency: { type: 'string', example: 'USD' },
              frequency: { type: 'string', enum: ['weekly', 'monthly', '4weeks', 'quarterly', 'yearly'] },
              start_date: { type: 'string', example: '2026-01-15' },
              end_date: {
                type: 'string',
                nullable: true,
                description: 'Nothing is charged on this day or after; null while it runs on',
              },
              payment_source_id: { type: 'string', nullable: true },
              category: { type: 'string', nullable: true },
              kind: { type: 'string', enum: ['subscription', 'bill', 'transfer'] },
              amount_type: {
                type: 'string',
                enum: ['fixed', 'variable'],
                description: 'variable (never a subscription): amount is the latest posted bill',
              },
              autopay: { type: 'boolean', description: 'It charges itself; false: the user pays it and marks it paid' },
              trial_start: {
                type: 'string',
                nullable: true,
                description: 'The day its free trial began; start_date is then the first charge. null: no trial',
              },
              trial_kept: { type: 'boolean', description: 'The user keeps it after the trial' },
              pay_since: { type: 'string', description: 'Charges before this day are not asked about' },
              created_via: { type: 'string', enum: ['web', 'api', 'mcp'] },
            },
          },
          BillInput: this.#schema(billInput.zod),
          PayInput: this.#schema(payInput.zod),
          PaidInput: this.#schema(paidInput.zod),
          AmountInput: this.#schema(amountInput.zod),
          Bill: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              payment_id: { type: 'string' },
              due_date: { type: 'string', example: '2027-01-09' },
              amount: { type: 'number', description: 'Billing currency of the payment' },
              paid: { type: 'boolean', description: 'false: the user still has to pay it' },
              amount_confirmed: {
                type: 'boolean',
                description: "false: ticked in Google Tasks before its bill came in, so amount is the last bill's",
              },
            },
          },
          PaymentSourceInput: this.#schema(paymentSourceInput.zod),
          PaymentSource: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              name: { type: 'string' },
              type: { type: 'string', enum: ['bank_account', 'debit_card', 'credit_card'] },
              identifier: { type: 'string', description: 'Last 4 digits' },
            },
          },
          UpcomingCharges: {
            type: 'object',
            properties: {
              from: { type: 'string' },
              to: { type: 'string' },
              display_currency: { type: 'string' },
              total_in_display_currency: { type: 'number', description: 'Money leaving, transfers included, undecided free trials not' },
              to_pay_in_display_currency: { type: 'number', description: 'The part to pay by hand, late charges included' },
              autopay_in_display_currency: { type: 'number', description: 'The part that charges itself' },
              charges: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    date: { type: 'string' },
                    subscription_id: { type: 'string' },
                    name: { type: 'string' },
                    amount: { type: 'number', description: 'Billing currency' },
                    currency: { type: 'string' },
                    amount_in_display_currency: { type: 'number' },
                    category: { type: 'string', nullable: true },
                    kind: { type: 'string', enum: ['subscription', 'bill', 'transfer'] },
                    amount_type: { type: 'string', enum: ['fixed', 'variable'] },
                    autopay: { type: 'boolean' },
                    estimated: {
                      type: 'boolean',
                      description: 'A variable bill not posted yet: amount is its last bill',
                    },
                    late: { type: 'boolean', description: 'To pay by hand, and its date has passed' },
                    trial: { type: 'boolean', description: 'Charged only if kept after its free trial: in no total' },
                  },
                },
              },
            },
          },
          SpendSummary: {
            type: 'object',
            properties: {
              display_currency: { type: 'string' },
              subscription_count: { type: 'integer', description: 'Every subscription and bill still running' },
              ended_count: { type: 'integer', description: 'Payments that have ended: only in the yearly numbers' },
              bill_count: { type: 'integer' },
              monthly_total: { type: 'number', description: 'Current monthly rate; not yearly_total / 12' },
              yearly_total: { type: 'number', description: 'This calendar year: yearly_charged + yearly_to_come' },
              yearly_charged: { type: 'number', description: 'Charges and posted bills dated before today, this year' },
              yearly_to_come: { type: 'number', description: 'Charges due from today to 31 December, at current prices' },
              year: { type: 'integer', description: 'Calendar year the yearly numbers cover' },
              yearly_breakdown: {
                type: 'object',
                properties: {
                  subscriptions: { type: 'number' },
                  bills: { type: 'number', description: 'Fixed bills (charged and to come) plus variable bills posted this year' },
                  bills_estimated: { type: 'number', description: "Variable bills' charges without a bill, at this year's average" },
                },
              },
              transfers: {
                type: 'object',
                description: 'Transfers still running: not spending, in no other number',
                properties: { count: { type: 'integer' }, monthly_total: { type: 'number' } },
              },
              trials: {
                type: 'object',
                description: 'Free trials not decided on: in no other number',
                properties: { count: { type: 'integer' }, monthly_total_if_kept: { type: 'number' } },
              },
              by_category: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    category: { type: 'string' },
                    monthly_total: { type: 'number' },
                    count: { type: 'integer' },
                  },
                },
              },
              rates_fetched_at: { type: 'string', nullable: true, description: 'null: rough built-in rates' },
            },
          },
        },
      },
      paths: {
        '/api/recurring-payments': {
          get: {
            summary: 'List all subscriptions',
            responses: { '200': this.#ok('Subscriptions', this.#arrayOf('Subscription')), '401': ERRORS['401'] },
          },
          post: {
            summary: 'Add a subscription (start_date defaults to 1 January this year, today for a variable bill; autopay to false)',
            requestBody: this.#jsonBody({ $ref: '#/components/schemas/SubscriptionCreate' }),
            responses: { '200': this.#ok('Created, as a one-item array', this.#arrayOf('Subscription')), ...CREATE_ERRORS },
          },
        },
        '/api/recurring-payments/upcoming': {
          get: {
            summary: 'Charges due in the next N days, in date order, after late ones still to pay',
            parameters: [
              { name: 'days', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 365, default: 30 } },
            ],
            responses: { '200': this.#ok('Charges', { $ref: '#/components/schemas/UpcomingCharges' }), '401': ERRORS['401'] },
          },
        },
        '/api/recurring-payments/summary': {
          get: {
            summary: 'Monthly and yearly spend by category, in the display currency',
            responses: { '200': this.#ok('Summary', { $ref: '#/components/schemas/SpendSummary' }), '401': ERRORS['401'] },
          },
        },
        '/api/recurring-payments/{id}': {
          put: {
            summary: 'Replace a subscription (send every field; an absent end_date, autopay or trial is kept). Set end_date to end it',
            parameters: [ID_PARAM],
            requestBody: this.#jsonBody({ $ref: '#/components/schemas/SubscriptionInput' }),
            responses: { '200': this.#ok('Updated, as a one-item array', this.#arrayOf('Subscription')), ...ERRORS },
          },
          patch: {
            summary: 'Change only the fields sent',
            parameters: [ID_PARAM],
            requestBody: this.#jsonBody(this.#schema(subscriptionPatch.zod)),
            responses: { '200': this.#ok('Updated, as a one-item array', this.#arrayOf('Subscription')), ...ERRORS },
          },
          delete: {
            summary: 'Permanently delete a subscription and its past charges. To cancel one, set end_date instead',
            parameters: [ID_PARAM],
            responses: { '200': this.#ok('Deleted', { nullable: true }), ...DELETE_ERRORS },
          },
        },
        '/api/bills': {
          get: {
            summary: 'List posted bills and the recorded past charges of fixed payments, newest first',
            parameters: [
              { name: 'payment_id', in: 'query', schema: { type: 'string' } },
              { name: 'year', in: 'query', schema: { type: 'integer', minimum: 2000, maximum: 2100 } },
            ],
            responses: { '200': this.#ok('Bills', this.#arrayOf('Bill')), '400': ERRORS['400'], '401': ERRORS['401'] },
          },
          post: {
            summary: "Post a variable bill's amount for a due date (replaces one already posted for that date)",
            requestBody: this.#jsonBody({ $ref: '#/components/schemas/BillInput' }),
            responses: {
              '200': this.#ok('The bill and its payment, amount synced to the latest bill', this.#billAndPayment()),
              ...ERRORS,
            },
          },
        },
        '/api/bills/pay': {
          post: {
            summary: 'Mark a charge paid, for a payment that is not on autopay (default: the oldest not paid)',
            requestBody: this.#jsonBody({ $ref: '#/components/schemas/PayInput' }),
            responses: { '200': this.#ok('The charge and its payment', this.#billAndPayment()), ...ERRORS },
          },
        },
        '/api/bills/{id}': {
          put: {
            summary: "Mark a recorded charge paid or not (a fixed payment's charge still to come is unrecorded again: bill is null)",
            parameters: [ID_PARAM],
            requestBody: this.#jsonBody({ $ref: '#/components/schemas/PaidInput' }),
            responses: { '200': this.#ok('The charge and its payment', this.#billAndPayment(true)), ...ERRORS },
          },
          delete: {
            summary: "Delete a posted bill or recorded charge; a variable bill's amount falls back to its latest remaining bill",
            parameters: [ID_PARAM],
            responses: {
              '200': this.#ok('Deleted', {
                type: 'object',
                properties: { subscription: { $ref: '#/components/schemas/Subscription' } },
              }),
              ...DELETE_ERRORS,
            },
          },
        },
        '/api/bills/{id}/amount': {
          put: {
            summary: 'Correct or confirm the amount of a posted bill',
            parameters: [ID_PARAM],
            requestBody: this.#jsonBody({ $ref: '#/components/schemas/AmountInput' }),
            responses: { '200': this.#ok('The bill and its payment', this.#billAndPayment()), ...ERRORS },
          },
        },
        '/api/payment-sources': {
          get: {
            summary: 'List payment sources',
            responses: { '200': this.#ok('Sources', this.#arrayOf('PaymentSource')), '401': ERRORS['401'] },
          },
          post: {
            summary: 'Add a payment source',
            requestBody: this.#jsonBody({ $ref: '#/components/schemas/PaymentSourceInput' }),
            responses: { '200': this.#ok('Created, as a one-item array', this.#arrayOf('PaymentSource')), ...CREATE_ERRORS },
          },
        },
        '/api/payment-sources/{id}': {
          put: {
            summary: 'Replace a payment source',
            parameters: [ID_PARAM],
            requestBody: this.#jsonBody({ $ref: '#/components/schemas/PaymentSourceInput' }),
            responses: { '200': this.#ok('Updated', this.#arrayOf('PaymentSource')), ...ERRORS },
          },
          delete: {
            summary: 'Delete a payment source; its subscriptions are detached, not deleted',
            parameters: [ID_PARAM],
            responses: { '200': this.#ok('Deleted', { nullable: true }), ...DELETE_ERRORS },
          },
        },
        '/api/preferences': {
          get: {
            summary: 'Get the display currency',
            responses: {
              '200': this.#ok('Preferences', { type: 'object', properties: { display_currency: { type: 'string' } } }),
              '401': ERRORS['401'],
            },
          },
          put: {
            summary: 'Set the display currency',
            requestBody: this.#jsonBody(this.#schema(preferencesInput.zod)),
            responses: { '200': this.#ok('Updated', { type: 'object', properties: { display_currency: { type: 'string' } } }), ...CREATE_ERRORS },
          },
        },
        '/api/rates': {
          get: {
            summary: 'USD-based exchange rates (cached 24h). Public',
            security: [],
            responses: { '200': this.#ok('Rates; fetched_at is null for rough built-in ones', { type: 'object' }) },
          },
        },
      },
    };
  }

  #schema(schema: z.ZodType) {
    return z.toJSONSchema(schema, { io: 'input', target: 'openapi-3.0' });
  }

  #envelope(data: unknown) {
    return {
      type: 'object',
      properties: {
        data,
        error: { nullable: true, type: 'object', properties: { message: { type: 'string' } } },
      },
    };
  }

  #ok(description: string, data: unknown) {
    return { description, content: { 'application/json': { schema: this.#envelope(data) } } };
  }

  #jsonBody(schema: unknown) {
    return { required: true, content: { 'application/json': { schema } } };
  }

  #billAndPayment(nullable = false) {
    const bill = { $ref: '#/components/schemas/Bill' };
    return {
      type: 'object',
      properties: {
        bill: nullable ? { nullable: true, allOf: [bill] } : bill,
        subscription: { $ref: '#/components/schemas/Subscription' },
      },
    };
  }

  #arrayOf(ref: string) {
    return { type: 'array', items: { $ref: `#/components/schemas/${ref}` } };
  }
}
