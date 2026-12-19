/** At most this many digits before the decimals: more is a slip. */
const MAX_DIGITS = 9;

/**
 * The line in a task's notes that says what a bill came to, "Amount (AED): 412",
 * which the user can change in Google Tasks.
 */
export class AmountLine {
  write(currency: string, amount: number): string {
    return `Amount (${currency}): ${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  }

  /** The line as it stands in the notes; null when it is gone. */
  find(notes: string | undefined): string | null {
    return notes?.match(/^[^\S\n]*amount\b.*$/im)?.[0].trim() ?? null;
  }

  /**
   * The amount on the line: "1,250.50", "1250.5", "AED 1250"; null when it is
   * anything else. Never a guess: "430,50" could be read two ways, and another
   * currency is another amount.
   */
  read(line: string | null, currency: string): number | null {
    const typed = line?.split(':').slice(1).join(':').trim();
    if (!typed) return null;
    const symbol = new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
      .formatToParts(0)
      .find((part) => part.type === 'currency')!.value;
    let number = typed.toUpperCase();
    for (const unit of [currency, symbol.toUpperCase()]) {
      if (number.startsWith(unit)) number = number.slice(unit.length).trim();
      else if (number.endsWith(unit)) number = number.slice(0, -unit.length).trim();
    }
    // Thousands in threes, or the Indian way: 1,25,000.
    if (!/^(\d+|\d{1,3}(,\d{2,3})*,\d{3})(\.\d{1,2})?$/.test(number)) return null;
    const plain = number.replaceAll(',', '');
    const amount = Number(plain);
    return amount > 0 && plain.split('.')[0].length <= MAX_DIGITS ? amount : null;
  }
}
