# Google Tasks reminders: product spec

Status: approved and built, both steps of "Delivery".

## Goal

Get reminded, outside recr, of the payments you have to make yourself. Each one
becomes a task in Google Tasks, which also shows in Google Calendar. Ticking
the task marks the charge paid in recr.

## What becomes a task

- Only charges that **you pay**: bills, transfers, and any subscription set to
  "I pay it". Autopay never creates a task.
- Only charges due in the **next 30 days**, the same ones as "You pay" in
  Coming up. Later charges get a task once they come within 30 days.
- One task per charge, so a weekly payment has four or five.
- A charge that is already late when you connect gets a task dated today.

## What a task looks like

Tasks live in their own list called "recr". recr does not read or change your
other lists.

> **Pay DEWA, due 17 Feb**
> 15 February, all day
>
> Amount (AED): 412
> Last bill. Change it if this one is different, then tick the task.
> Open in recr: (link)

- The task is dated 2 days before the charge is due; the title has the real date.
- The amount is in the payment's own currency.
- A fixed payment shows its amount as plain text: there is nothing to edit.
- Google lets apps set a task's date, but not a time or an alert. Whether your
  phone alerts you depends on your Google settings.

## From Google Tasks to recr

| You do this in Google Tasks | recr does this |
|---|---|
| Tick the task | Marks the charge paid, with the amount in the task |
| Change the amount, then tick | Posts the bill with that amount, marked paid |
| Change the amount, don't tick | Saves the amount; the charge stays due |
| Tick without changing a last-bill amount | Marks it paid, labelled "amount not confirmed" |
| Tick with an amount recr can't read | Same: last bill's amount, "amount not confirmed" |
| Change the amount after recr has seen the tick | Nothing: correct it in recr |
| Untick the task | Makes the charge due again |
| Delete the task | Nothing: the charge stays due, and the task is not recreated |
| Change the title or date | Nothing: the due date in recr does not move |

An amount can be written as `412`, `1,250.50` or `AED 412`, on its line or
instead of the whole description. recr does not guess:
`430,50`, another currency or a sum like `400 + 30` count as unreadable.

recr checks for changes every 6 hours, when you open the app, and when you
press Sync now.

## From recr to Google Tasks

| This happens in recr | The task |
|---|---|
| Charge marked paid, in the app or by an assistant | Is ticked |
| Undo | Is unticked |
| Bill saved as "Not paid yet" | Shows the real amount, without "Last bill" |
| Name, amount or date changed | Is updated |
| Switched to autopay, ended or deleted | Open tasks are removed |
| Switched to "I pay it" | Is created for charges in the next 30 days |

If both sides change the same charge between two checks, recr wins.

## Where the app changes

**Settings: new "Google Tasks" section**, between Display currency and AI access.
- Not connected: one line on what it does, and **Connect Google Tasks**.
- Connected: the Google account, when it last synced, **Sync now** and
  **Disconnect** (two clicks, like Delete).
- Disconnecting asks nothing more: open recr tasks are removed from Google, and
  everything in recr stays.
- Google no longer lets us in: "Connection lost" and **Reconnect**.

**Overview**
- The list, the numbers and the icons stay as they are.
- A note above Coming up, only when there is something to do: "DEWA was marked
  paid with last month's amount. Check it", or "Google Tasks is disconnected.
  Reconnect".

**A payment's page**
- The due box gets a small line, "In your Google Tasks", linking to the task.
- A charge paid with an unconfirmed amount shows "amount not confirmed" in the
  list of bills, with **Confirm** and a way to correct the amount.

**Add and edit form**
- Once connected, the hint under "I pay it" adds "and is in your Google Tasks".
  No new fields.

**Assistants (MCP)**
- No new tools. What an assistant marks paid is ticked in Google too, and
  `list_bills` says when an amount is not confirmed.

**No change:** sign-in, the Subscriptions list, spend totals and categories.
Signing in with Google does not connect Tasks: that is always a separate
choice. People who sign in with email can connect too.

## Privacy

Google has no permission for a single list, so its consent screen says recr can
see and edit **all** your tasks. recr only uses its own list. Access is stored
encrypted and deleted when you disconnect. Until Google has reviewed the app,
people connecting see an "unverified app" warning.

## Not in this version

- Reminder emails, or alerts at a set time.
- Adding a new payment from Google Tasks.
- Choosing which payments become tasks, other than You pay / Autopay.

## Delivery

1. Connect, create tasks, and sync ticks both ways. Ticking uses the last
   bill's amount, labelled "not confirmed".
2. Read amounts typed in the task.

## Decided

- "Next month" is the next 30 days, to match Coming up.
- The task is dated 2 days before the due date, all day.
