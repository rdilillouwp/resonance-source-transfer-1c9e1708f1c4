export function normalizeMoneyAmounts(text: string): number[] {
  const values: number[] = [];
  const seen = new Set<number>();
  const push = (raw: string, multiplier: number): void => {
    const n = Number(raw.replace(/,/g, ""));
    if (!Number.isFinite(n) || n <= 0) return;
    const value = Math.round(n * multiplier);
    if (seen.has(value)) return;
    seen.add(value);
    values.push(value);
  };

  const moneyPattern =
    /\$?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|m|b|thousand|million|billion)\b|\$\s*(\d[\d,]*(?:\.\d+)?)/gi;
  let match: RegExpExecArray | null;
  while ((match = moneyPattern.exec(text)) !== null) {
    if (match[1] && match[2]) {
      const suffix = match[2].toLowerCase();
      const multiplier =
        suffix === "k" || suffix === "thousand" ? 1_000
        : suffix === "m" || suffix === "million" ? 1_000_000
        : 1_000_000_000;
      push(match[1], multiplier);
    } else if (match[3]) {
      push(match[3], 1);
    }
  }

  return values;
}

export function formatUsd(value: number): string {
  return `$${Math.round(value).toLocaleString("en-US")}`;
}
