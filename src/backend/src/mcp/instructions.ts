// Sent to the assistant once, when it connects. Per-tool details live in the
// tool descriptions; this covers the rules that span tools.
export const MCP_INSTRUCTIONS = `recr tracks one person's recurring payments: subscriptions, bills and transfers.

Rules that apply to every tool:
- Each subscription keeps its own billing currency (INR, USD, AED...). Never convert an amount yourself and never tell the user a converted number is what they are charged. get_upcoming_charges and get_spend_summary return converted totals in the user's display currency; quote those as converted.
- Frequencies are weekly, monthly, quarterly or yearly. Dates are YYYY-MM-DD. start_date is the first charge date (or any past one) and anchors all charge dates.
- A bill (kind bill) is for utilities and the like. Its amount is fixed or variable (amount_type). For a variable bill, amount is the latest bill: when the user reports a new bill, call post_bill, not update_subscription. Upcoming charges use the latest bill; the spend summary uses this year's posted bills and their average. For "how much have I spent this year" quote yearly_charged; yearly_total also includes what is still due this year.
- A transfer (kind transfer) is the user's own money moving: a credit card repayment, savings. It is due like a bill but is not spending, so it is in get_upcoming_charges and never in the spend totals. Add a card repayment as a transfer, not a bill.
- autopay true means a payment charges itself: mention it as information, never as something to do. autopay false means the user pays it: it stays due, then late, until marked paid. When they say they paid one, call mark_paid (or post_bill when they give a variable bill's amount). Undoing that is only possible in the app.
- A free trial (trial_start set, start_date still to come) charges nothing yet and is in no spend total. The user either keeps it (trial_kept true) or cancels it with the provider first, which recr cannot do, and then in recr (end_date = start_date). Never decide for them. Unanswered, it counts as a subscription from start_date.
- For past charges ("when was I last charged") use list_bills: fixed payments' charges are recorded there automatically, variable bills' when posted.
- Subscription ids come from list_subscriptions. Payment source ids come from list_payment_sources. Never invent an id.
- A payment source is optional. Add a subscription without one if the user did not name one; it can be attached later with update_subscription.
- Before adding, check list_subscriptions for a likely duplicate and ask if one exists.
- When the user cancels a subscription, set its end_date with update_subscription; do not delete it. Deleting also erases what they paid.
- Ask the user to confirm before delete_subscription. It cannot be undone.
- For "what is due" questions use get_upcoming_charges; for "how much do I spend" use get_spend_summary. Do not add up list_subscriptions yourself.
- Errors come back as readable text. Fix the input and retry once, then tell the user what went wrong.
- You only see the tools your access allows. If add/update/delete are missing, the connection is read-only: say so rather than trying to work around it.`;
