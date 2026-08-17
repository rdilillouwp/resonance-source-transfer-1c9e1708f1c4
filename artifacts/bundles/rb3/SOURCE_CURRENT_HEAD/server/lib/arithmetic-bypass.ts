const ARITHMETIC_BYPASS_RE = /^[\d\s+\-*/().]+$/;

export function isAtomicBypassCandidate(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 200) return false;
  if (!ARITHMETIC_BYPASS_RE.test(trimmed)) return false;
  if (!/\d/.test(trimmed)) return false;
  return true;
}

type Token = { type: "num"; value: number } | { type: "op"; value: string } | { type: "paren"; value: string };

function tokenizeArithmetic(s: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if ("+-*/".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
    } else if (ch === "(" || ch === ")") {
      tokens.push({ type: "paren", value: ch });
      i++;
    } else if (/[\d.]/.test(ch)) {
      let num = "";
      let dots = 0;
      while (i < s.length && /[\d.]/.test(s[i])) {
        if (s[i] === ".") dots++;
        if (dots > 1) return null;
        num += s[i++];
      }
      const val = Number(num);
      if (isNaN(val)) return null;
      tokens.push({ type: "num", value: val });
    } else {
      return null;
    }
  }
  return tokens.length > 0 ? tokens : null;
}

function parseExpression(tokens: Token[], pos: number): { value: number; pos: number } | null {
  let left = parseTerm(tokens, pos);
  if (!left) return null;
  while (left.pos < tokens.length) {
    const t: Token = tokens[left.pos];
    if (t.type !== "op" || (t.value !== "+" && t.value !== "-")) break;
    const right = parseTerm(tokens, left.pos + 1);
    if (!right) return null;
    left = { value: t.value === "+" ? left.value + right.value : left.value - right.value, pos: right.pos };
  }
  return left;
}

function parseTerm(tokens: Token[], pos: number): { value: number; pos: number } | null {
  let left = parseFactor(tokens, pos);
  if (!left) return null;
  while (left.pos < tokens.length) {
    const t: Token = tokens[left.pos];
    if (t.type !== "op" || (t.value !== "*" && t.value !== "/")) break;
    const right = parseFactor(tokens, left.pos + 1);
    if (!right) return null;
    left = { value: t.value === "*" ? left.value * right.value : left.value / right.value, pos: right.pos };
  }
  return left;
}

function parseFactor(tokens: Token[], pos: number): { value: number; pos: number } | null {
  if (pos >= tokens.length) return null;
  const t = tokens[pos];
  if (t.type === "num") return { value: t.value, pos: pos + 1 };
  if (t.type === "op" && (t.value === "+" || t.value === "-")) {
    const inner = parseFactor(tokens, pos + 1);
    if (!inner) return null;
    return { value: t.value === "-" ? -inner.value : inner.value, pos: inner.pos };
  }
  if (t.type === "paren" && t.value === "(") {
    const inner = parseExpression(tokens, pos + 1);
    if (!inner || inner.pos >= tokens.length) return null;
    const closing = tokens[inner.pos];
    if (closing.type !== "paren" || closing.value !== ")") return null;
    return { value: inner.value, pos: inner.pos + 1 };
  }
  return null;
}

export function safeEvalArithmetic(expr: string): { success: boolean; result?: string } {
  try {
    const tokens = tokenizeArithmetic(expr.replace(/\s+/g, ""));
    if (!tokens) return { success: false };
    const result = parseExpression(tokens, 0);
    if (!result || result.pos !== tokens.length) return { success: false };
    if (!isFinite(result.value)) return { success: false };
    return { success: true, result: String(result.value) };
  } catch (e) {
    console.warn("[arithmetic-bypass] Expression evaluation failed:", e);
    return { success: false };
  }
}
