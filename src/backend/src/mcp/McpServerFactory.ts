import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { Principal } from '../domain/types.ts';
import type { BillService } from '../services/BillService.ts';
import type { PaymentSourceService } from '../services/PaymentSourceService.ts';
import { ServiceError } from '../services/ServiceError.ts';
import type { SubscriptionService } from '../services/SubscriptionService.ts';
import { MCP_INSTRUCTIONS } from './instructions.ts';

const CATEGORIES =
  'Subscription, Tech, Entertainment, Housing, Utilities, Health, Insurance, Finance, Transport, Other';

const fields = {
  name: z.string().describe('What the payment is for, e.g. "Netflix"'),
  amount: z.number().positive().describe('Amount per charge, in the billing currency'),
  currency: z.string().describe('3-letter ISO currency code, e.g. INR, USD, AED'),
  start_date: z
    .string()
    .describe('YYYY-MM-DD. First charge date (any past charge date works if unknown); anchors charge dates'),
  end_date: z
    .string()
    .nullable()
    .describe('YYYY-MM-DD. Ends it: nothing is charged on this day or after. null resumes it'),
  category: z.string().nullable().describe(`One of: ${CATEGORIES}. null counts as Other`),
  payment_source_id: z
    .string()
    .nullable()
    .describe('Id from list_payment_sources. null detaches the source'),
  id: z.string().describe('Subscription id from list_subscriptions'),
  kind: z
    .enum(['subscription', 'bill', 'transfer'])
    .describe(
      "bill for utilities and similar (electricity, gas, phone, internet); transfer for the user's own money moving (a credit card repayment, savings), which never counts as spending; subscription otherwise",
    ),
  amount_type: z
    .enum(['fixed', 'variable'])
    .describe(
      "Bills and transfers only: fixed if the amount is the same every time, variable if it changes with usage. For a variable bill, amount is the latest bill; post each new one with post_bill",
    ),
  trial_start: z
    .string()
    .nullable()
    .describe(
      'YYYY-MM-DD. Subscriptions only: the day a free trial began. start_date is then the first charge after it, whatever the frequency (30 days free from 2027-01-10, then yearly: 2027-02-09). Use the first charge date the provider gives, if there is one. null: no trial',
    ),
  trial_kept: z.boolean().describe('true once the user decided to keep it after its free trial'),
  autopay: z
    .boolean()
    .describe('true if it charges itself; false if the user has to pay it, so each charge stays due until mark_paid'),
};

/**
 * Builds an MCP server scoped to one authenticated caller (one per request).
 * Tools are thin wrappers over the services; write tools are registered only
 * for callers that can write.
 */
export class McpServerFactory {
  readonly #subscriptions: SubscriptionService;
  readonly #sources: PaymentSourceService;
  readonly #bills: BillService;
  readonly #logger: Logger;

  constructor(subscriptions: SubscriptionService, sources: PaymentSourceService, bills: BillService, logger: Logger) {
    this.#subscriptions = subscriptions;
    this.#sources = sources;
    this.#bills = bills;
    this.#logger = logger;
  }

  create(principal: Principal): McpServer {
    const server = new McpServer(
      { name: 'recr', version: '1.0.0' },
      { instructions: MCP_INSTRUCTIONS },
    );
    this.#registerReadTools(server, principal.userId);
    if (principal.canWrite) this.#registerWriteTools(server, principal.userId);
    return server;
  }

  #registerReadTools(server: McpServer, userId: string): void {
    server.registerTool(
      'list_subscriptions',
      {
        title: 'List subscriptions',
        description:
          "List all of the user's recurring payments (subscriptions, bills and transfers) with their native billing amount, currency, frequency, start date, end date, and whether they are on autopay. One with a trial_start and a start_date still to come is on a free trial. One whose end_date is today or earlier has ended. Use this to find a subscription's id before updating or deleting it.",
        inputSchema: {},
        annotations: { readOnlyHint: true },
      },
      () => this.#run(userId, () => this.#subscriptions.list(userId)),
    );

    server.registerTool(
      'get_upcoming_charges',
      {
        title: 'Upcoming charges',
        description:
          "List every charge due in the next N days (default 30), in date order, with the amount in its billing currency and converted to the user's display currency. Use this for 'what is due next' or 'what do I pay this week'. autopay: false means the user has to pay it themselves: it is listed until marked paid, with late: true once its date passes (late ones come first, whatever the window). autopay: true charges itself, nothing to do. For 'what do I need to pay' use only autopay: false charges and to_pay_in_display_currency. Transfers are listed too, so these totals are money leaving, not spending. estimated: true marks a variable bill not posted yet; its amount is the last bill. trial: true is charged only if the user keeps it after its free trial (its first one falls on the day the trial ends), so it is in no total. Charges already dealt with are in list_bills.",
        inputSchema: {
          days: z.number().int().min(1).max(365).optional().describe('Window in days, default 30'),
        },
        annotations: { readOnlyHint: true },
      },
      ({ days }) => this.#run(userId, () => this.#subscriptions.upcoming(userId, days)),
    );

    server.registerTool(
      'get_spend_summary',
      {
        title: 'Spend summary',
        description:
          "Spend across all subscriptions and bills, converted to the user's display currency. monthly_total (and by_category) is the current monthly rate. yearly_total is this calendar year: yearly_charged (charges so far) plus yearly_to_come (charges still due by 31 December); it is not monthly_total x 12. Variable bills without a bill for a date count at this year's average. yearly_breakdown splits the year into subscriptions, bills, and the estimated part of variable bills. Transfers (card repayments, savings) are not spending: they are only in transfers. Free trials the user has not decided on are only in trials.",
        inputSchema: {},
        annotations: { readOnlyHint: true },
      },
      () => this.#run(userId, () => this.#subscriptions.summary(userId)),
    );

    server.registerTool(
      'list_payment_sources',
      {
        title: 'List payment sources',
        description:
          "List the user's payment sources (cards and bank accounts, identified by name and last 4 digits) that subscriptions can be attached to.",
        inputSchema: {},
        annotations: { readOnlyHint: true },
      },
      () => this.#run(userId, () => this.#sources.list(userId)),
    );

    server.registerTool(
      'list_bills',
      {
        title: 'List bills and past charges',
        description:
          'List charges, newest first, in their billing currency: the posted bills of variable bills, and the past charges of every fixed subscription or bill, recorded automatically once their date passes (earliest: January 2026). paid: false is one the user still has to pay. amount_confirmed: false was ticked in Google Tasks at the amount of the last bill: ask the user for the real one and record it with post_bill for the same due date. Optionally for one subscription id and/or one calendar year.',
        inputSchema: {
          payment_id: fields.id.optional(),
          year: z.number().int().min(2000).max(2100).optional().describe('Calendar year, e.g. 2027'),
        },
        annotations: { readOnlyHint: true },
      },
      (query) => this.#run(userId, () => this.#bills.list(userId, query)),
    );
  }

  #registerWriteTools(server: McpServer, userId: string): void {
    server.registerTool(
      'add_subscription',
      {
        title: 'Add subscription',
        description:
          'Add a recurring payment: a subscription, a bill or a transfer (which has no category). autopay defaults to false (the user pays it); set it to true only when the user says it charges itself. Past charges this year are recorded from start_date; left out, it is 1 January this year (today for a variable bill). For a variable bill, give its latest bill as amount and its due date as start_date. For a free trial, give trial_start and start_date (the first charge); a trial usually charges the card by itself, so ask whether it is on autopay.',
        inputSchema: {
          name: fields.name,
          amount: fields.amount,
          currency: fields.currency,
          // '4weeks' is legacy: editable, but not offered when adding.
          frequency: z.enum(['weekly', 'monthly', 'quarterly', 'yearly']),
          start_date: fields.start_date.optional(),
          category: fields.category.optional(),
          payment_source_id: fields.payment_source_id.optional(),
          kind: fields.kind.optional(),
          amount_type: fields.amount_type.optional(),
          autopay: fields.autopay.optional(),
          trial_start: fields.trial_start.optional(),
          trial_kept: fields.trial_kept.optional(),
        },
        annotations: { readOnlyHint: false, destructiveHint: false },
      },
      (input) => this.#run(userId, () => this.#subscriptions.create(userId, input, 'mcp')),
    );

    server.registerTool(
      'update_subscription',
      {
        title: 'Update subscription',
        description:
          "Change fields on an existing subscription, bill or transfer. Only pass the fields to change. Get the id from list_subscriptions. When the user cancelled or ends one, set end_date (usually its next charge date) rather than deleting it; its past charges stay in the year's spend. For a free trial: trial_kept true when they decide to keep it; when they cancelled it, end_date = its start_date, so nothing is charged. To record a variable bill's new amount, use post_bill instead; changing amount here corrects its latest bill. Setting autopay to true also marks everything still due as paid.",
        inputSchema: {
          id: fields.id,
          name: fields.name.optional(),
          amount: fields.amount.optional(),
          currency: fields.currency.optional(),
          frequency: z.enum(['weekly', 'monthly', '4weeks', 'quarterly', 'yearly']).optional(),
          start_date: fields.start_date.optional(),
          end_date: fields.end_date.optional(),
          category: fields.category.optional(),
          payment_source_id: fields.payment_source_id.optional(),
          kind: fields.kind.optional(),
          amount_type: fields.amount_type.optional(),
          autopay: fields.autopay.optional(),
          trial_start: fields.trial_start.optional(),
          trial_kept: fields.trial_kept.optional(),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      },
      ({ id, ...patch }) => this.#run(userId, () => this.#subscriptions.update(userId, id, patch)),
    );

    server.registerTool(
      'post_bill',
      {
        title: 'Post a bill',
        description:
          "Record the amount of a new bill for a bill or transfer whose amount varies (amount_type variable). amount is in the bill's billing currency. due_date (YYYY-MM-DD) is when the bill is due or was paid; a date before the scheduled charge settles that charge. It defaults to the next charge without a bill. It counts as paid unless paid is false: use that when the bill is in but the user has not paid it. Posting again for the same due date replaces that bill. The bill's amount becomes the bill with the latest due date.",
        inputSchema: {
          payment_id: fields.id,
          amount: z.number().positive().describe('Amount on the bill, in its billing currency'),
          due_date: z.string().optional().describe('YYYY-MM-DD; defaults to the next charge without a bill'),
          paid: z.boolean().optional().describe('Default true. false keeps it due until mark_paid (no effect on autopay)'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      },
      (input) => this.#run(userId, () => this.#bills.post(userId, input)),
    );

    server.registerTool(
      'mark_paid',
      {
        title: 'Mark paid',
        description:
          "Mark a charge paid, for a payment the user makes themselves (autopay false). It leaves the upcoming list. due_date picks the charge, as listed by get_upcoming_charges; left out, it is the oldest one not paid yet, so pass it when several are due. amount is needed only for a variable bill that is not posted yet; otherwise it defaults to the posted bill or the fixed price. Tell the user which due date was marked. Only call it when the user says they paid.",
        inputSchema: {
          payment_id: fields.id,
          due_date: z.string().optional().describe('YYYY-MM-DD; defaults to the oldest charge not paid yet'),
          amount: z.number().positive().optional().describe('What was paid, in the billing currency'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false },
      },
      (input) => this.#run(userId, () => this.#bills.pay(userId, input)),
    );

    server.registerTool(
      'delete_subscription',
      {
        title: 'Delete subscription',
        description:
          'Permanently delete a subscription and its past charges, for one added by mistake. This cannot be undone. If the user cancelled it, set end_date with update_subscription instead. Confirm with the user before calling.',
        inputSchema: { id: fields.id },
        annotations: { readOnlyHint: false, destructiveHint: true },
      },
      ({ id }) =>
        this.#run(userId, async () => {
          await this.#subscriptions.delete(userId, id);
          return { deleted: true, id };
        }),
    );
  }

  /**
   * Returns the action's result as JSON text. Expected failures go back to
   * the model as a readable tool error; anything else is logged and reported
   * generically.
   */
  async #run(userId: string, action: () => Promise<unknown>): Promise<CallToolResult> {
    try {
      // The caller already knows who they are; never echo the owner id.
      const text = JSON.stringify(await action(), (key, value) => (key === 'user_id' ? undefined : value), 2);
      return { content: [{ type: 'text', text }] };
    } catch (error) {
      if (!(error instanceof ServiceError)) this.#logger.error({ err: error, userId }, 'MCP tool failed');
      const message = error instanceof ServiceError ? error.message : 'Internal error';
      return { content: [{ type: 'text', text: message }], isError: true };
    }
  }
}
