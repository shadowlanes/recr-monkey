/** At most this many digits before the decimals: more is a slip. */
const MAX_DIGITS = 9;

/**
 * The line in a task's notes that says what a bill came to, "Amount (AED): 412",
 * which the user can change in Google Tasks.
 */
export class AmountLine {
  write(currency: string, amount: number): string {
    return `Amount (${currency}): ${this.format(amount)}`;
  }

  /** "412", "1,250.50" */
  format(amount: number): string {
    const digits = Number.isInteger(amount) ? 0 : 2;
    return amount.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  /**
   * The line as it stands in the notes; null when it is gone. Google selects
   * all of the notes on a click, so typing can leave just the amount: then that
   * is the line.
   */
  find(notes: string | undefined): string | null {
    const line = notes?.match(/^[^\S\n]*amount\b.*$/im)?.[0] ?? notes;
    return line?.trim() || null;
  }

  /**
   * The amount on the line: "1,250.50", "1250.5", "AED 1250"; null when it is
   * anything else. Never a guess: "430,50" could be read two ways, and another
   * currency is another amount.
   */
  read(line: string | null, currency: string): number | null {
    const [, label = '', rest = ''] = line?.match(/^(amount\b[^:]*:)?(.*)$/is) ?? [];
    const typed = rest.trim();
    if (!typed) return null;
    const symbol = new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
      .formatToParts(0)
      .find((part) => part.type === 'currency')!.value;
    const units = [currency, symbol.toUpperCase()];
    const labelled = label.match(/\((.*)\)/)?.[1].trim().toUpperCase();
    if (labelled && !units.includes(labelled)) return null;
    let number = typed.toUpperCase();
    for (const unit of units) {
      if (number.startsWith(unit)) number = number.slice(unit.length).trim();
      else if (number.endsWith(unit)) number = number.slice(0, -unit.length).trim();
    }
    // Thousands in threes, or the Indian way: 1,25,000.
    if (!/^(\d+|[1-9]\d{0,2}(,\d{2,3})*,\d{3})(\.\d{1,2})?$/.test(number)) return null;
    const plain = number.replaceAll(',', '');
    const amount = Number(plain);
    return amount > 0 && plain.split('.')[0].length <= MAX_DIGITS ? amount : null;
  }
}
