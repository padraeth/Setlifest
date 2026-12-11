import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, Delete, History, Sigma, Trash2 } from 'lucide-react';

// ماشین حساب — a precise standard + scientific calculator for the home tab.
// Expressions are evaluated by a small recursive-descent parser (no eval):
// + − × ÷, powers (right-associative), parentheses, implicit multiplication,
// percent (iOS-style: 200 + 10% = 220), factorial via the gamma function,
// trig with DEG/RAD, ln/log, roots, absolute value and modulo. Results are
// shown with Persian digits and thousands separators only after «=» is
// pressed (equation first, then the answer, with no reveal animation so it
// lands instantly); history (opened from the clock icon where the DEG label
// used to sit) and memory persist in localStorage. The history panel shows
// three rows at a time and scrolls for older ones; each row has its own
// trash button. The frame is fixed-size: the display has a set height and
// a long expression wraps and scrolls inside it (auto-scrolling to the
// latest line; drag up inside the display to see the earlier numbers), so
// typing more digits never pushes the keypad down.
// Memory keys belong to the scientific keypad only — the standard keypad
// shows no M keys at all.

type CalcErrorKind = 'div0' | 'domain' | 'overflow' | 'syntax';

class CalcError extends Error {
  kind: CalcErrorKind;
  constructor(kind: CalcErrorKind) {
    super(kind);
    this.kind = kind;
  }
}

type Token =
  | { kind: 'num'; value: number }
  | { kind: 'const'; value: number }
  | { kind: 'op'; value: string }
  | { kind: 'func'; value: string }
  | { kind: 'lparen' }
  | { kind: 'rparen' }
  | { kind: 'postfix'; value: string };

const FUNCTION_NAMES = [
  'asin',
  'acos',
  'atan',
  'sqrt',
  'sin',
  'cos',
  'tan',
  'abs',
  'exp',
  'ln',
  'log'
];

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i] ?? '';
    if (ch === ' ') {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      let dots = 0;
      while (j < input.length && /[0-9.]/.test(input[j] ?? '')) {
        if (input[j] === '.') dots++;
        j++;
      }
      const text = input.slice(i, j);
      if (dots > 1 || text === '.') throw new CalcError('syntax');
      tokens.push({ kind: 'num', value: Number(text) });
      i = j;
      continue;
    }
    if (/[a-z]/.test(ch)) {
      let j = i;
      while (j < input.length && /[a-z]/.test(input[j] ?? '')) j++;
      const word = input.slice(i, j);
      if (FUNCTION_NAMES.includes(word)) tokens.push({ kind: 'func', value: word });
      else if (word === 'mod') tokens.push({ kind: 'op', value: 'mod' });
      else if (word === 'e') tokens.push({ kind: 'const', value: Math.E });
      else if (word === 'pi') tokens.push({ kind: 'const', value: Math.PI });
      else throw new CalcError('syntax');
      i = j;
      continue;
    }
    if (ch === 'π') {
      tokens.push({ kind: 'const', value: Math.PI });
      i++;
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({ kind: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i++;
      continue;
    }
    if (ch === '%' || ch === '!' || ch === '²' || ch === '³') {
      tokens.push({ kind: 'postfix', value: ch });
      i++;
      continue;
    }
    throw new CalcError('syntax');
  }
  return tokens;
}

// Lanczos approximation of the gamma function, so factorial also works
// for non-integers (e.g. 0.5! = √π/2).
function gamma(z: number): number {
  const p = [
    0.9999999999998099, 676.5203681218851, -1259.1392167224028,
    771.3234287776531, -176.6150291621406, 12.507343278686905,
    -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7
  ];
  if (z < 0.5) {
    return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  }
  const zz = z - 1;
  let x = p[0] ?? 0;
  for (let i = 1; i < p.length; i++) x += (p[i] ?? 0) / (zz + i);
  const t = zz + p.length - 1.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, zz + 0.5) * Math.exp(-t) * x;
}

function factorial(x: number): number {
  if (Number.isInteger(x) && x < 0) throw new CalcError('domain');
  if (x > 170) throw new CalcError('overflow');
  return gamma(x + 1);
}

type Value = { v: number; pct?: number };

class Parser {
  private tokens: Token[];
  private pos = 0;
  private deg: boolean;

  constructor(tokens: Token[], deg: boolean) {
    this.tokens = tokens;
    this.deg = deg;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private next(): Token | undefined {
    return this.tokens[this.pos++];
  }

  parse(): number {
    const result = this.parseExpression();
    if (this.pos < this.tokens.length) throw new CalcError('syntax');
    if (Number.isNaN(result.v)) throw new CalcError('domain');
    if (!Number.isFinite(result.v)) throw new CalcError('overflow');
    return result.v;
  }

  private parseExpression(): Value {
    let left = this.parseTerm();
    for (;;) {
      const tok = this.peek();
      if (!tok || tok.kind !== 'op' || (tok.value !== '+' && tok.value !== '-')) {
        return left;
      }
      this.next();
      const right = this.parseTerm();
      if (right.pct !== undefined) {
        // 200 + 10% means 200 plus ten percent of 200.
        const delta = (left.v * right.pct) / 100;
        left = { v: tok.value === '+' ? left.v + delta : left.v - delta };
      } else {
        left = { v: tok.value === '+' ? left.v + right.v : left.v - right.v };
      }
    }
  }

  private parseTerm(): Value {
    let left = this.parseUnary();
    for (;;) {
      const tok = this.peek();
      let op: string | null = null;
      if (
        tok &&
        tok.kind === 'op' &&
        (tok.value === '*' || tok.value === '/' || tok.value === 'mod')
      ) {
        op = tok.value;
        this.next();
      } else if (
        tok &&
        (tok.kind === 'num' ||
          tok.kind === 'const' ||
          tok.kind === 'func' ||
          tok.kind === 'lparen')
      ) {
        op = '*'; // implicit multiplication: 2π, 3(4+1), 2sin(30)
      } else {
        return left;
      }
      const right = this.parseUnary();
      if (op === '*') left = { v: left.v * right.v };
      else if (op === '/') {
        if (right.v === 0) throw new CalcError('div0');
        left = { v: left.v / right.v };
      } else {
        if (right.v === 0) throw new CalcError('div0');
        left = { v: left.v % right.v };
      }
    }
  }

  private parseUnary(): Value {
    const tok = this.peek();
    if (tok && tok.kind === 'op' && (tok.value === '-' || tok.value === '+')) {
      this.next();
      const inner = this.parseUnary();
      if (tok.value === '-') {
        return {
          v: -inner.v,
          pct: inner.pct !== undefined ? -inner.pct : undefined
        };
      }
      return inner;
    }
    return this.parsePower();
  }

  private parsePower(): Value {
    const base = this.parsePostfix();
    const tok = this.peek();
    if (tok && tok.kind === 'op' && tok.value === '^') {
      this.next();
      const exponent = this.parseUnary();
      const result = Math.pow(base.v, exponent.v);
      if (Number.isNaN(result)) throw new CalcError('domain');
      return { v: result };
    }
    return base;
  }

  private parsePostfix(): Value {
    let value = this.parsePrimary();
    for (;;) {
      const tok = this.peek();
      if (!tok || tok.kind !== 'postfix') return value;
      this.next();
      if (tok.value === '%') value = { v: value.v / 100, pct: value.v };
      else if (tok.value === '!') value = { v: factorial(value.v) };
      else if (tok.value === '²') value = { v: value.v * value.v };
      else value = { v: value.v * value.v * value.v };
    }
  }

  private parsePrimary(): Value {
    const tok = this.next();
    if (!tok) throw new CalcError('syntax');
    if (tok.kind === 'num' || tok.kind === 'const') return { v: tok.value };
    if (tok.kind === 'lparen') {
      const inner = this.parseExpression();
      const close = this.next();
      if (!close || close.kind !== 'rparen') throw new CalcError('syntax');
      return { v: inner.v };
    }
    if (tok.kind === 'func') {
      const open = this.next();
      if (!open || open.kind !== 'lparen') throw new CalcError('syntax');
      const arg = this.parseExpression();
      const close = this.next();
      if (!close || close.kind !== 'rparen') throw new CalcError('syntax');
      return { v: this.applyFunction(tok.value, arg.v) };
    }
    throw new CalcError('syntax');
  }

  private applyFunction(name: string, x: number): number {
    const toRad = this.deg ? Math.PI / 180 : 1;
    const fromRad = this.deg ? 180 / Math.PI : 1;
    switch (name) {
      case 'sin':
        return Math.sin(x * toRad);
      case 'cos':
        return Math.cos(x * toRad);
      case 'tan': {
        const cos = Math.cos(x * toRad);
        if (Math.abs(cos) < 1e-15) throw new CalcError('domain');
        return Math.tan(x * toRad);
      }
      case 'asin':
        if (x < -1 || x > 1) throw new CalcError('domain');
        return Math.asin(x) * fromRad;
      case 'acos':
        if (x < -1 || x > 1) throw new CalcError('domain');
        return Math.acos(x) * fromRad;
      case 'atan':
        return Math.atan(x) * fromRad;
      case 'ln':
        if (x <= 0) throw new CalcError('domain');
        return Math.log(x);
      case 'log':
        if (x <= 0) throw new CalcError('domain');
        return Math.log10(x);
      case 'sqrt':
        if (x < 0) throw new CalcError('domain');
        return Math.sqrt(x);
      case 'abs':
        return Math.abs(x);
      case 'exp':
        return Math.exp(x);
      default:
        throw new CalcError('syntax');
    }
  }
}

export function evaluateCalculatorExpression(
  expression: string,
  deg = true
): number {
  return new Parser(tokenize(expression), deg).parse();
}

// Make an in-progress expression evaluable: drop dangling operators or an
// unfinished function, then auto-close open parentheses.
function prepareForEval(expression: string): string {
  let expr = expression;
  for (;;) {
    const trimmed = expr.replace(/(asin|acos|atan|sqrt|sin|cos|tan|abs|exp|ln|log|mod)$/, '');
    if (trimmed !== expr) {
      expr = trimmed;
      continue;
    }
    if (/[+\-*/^(]$/.test(expr)) {
      expr = expr.slice(0, -1);
      continue;
    }
    break;
  }
  const open = (expr.match(/\(/g) ?? []).length;
  const close = (expr.match(/\)/g) ?? []).length;
  if (open > close) expr += ')'.repeat(open - close);
  return expr;
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

function localizeDigits(text: string, isEn: boolean): string {
  if (isEn) return text;
  return text
    .replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)] ?? d)
    .replace(/,/g, '٬')
    .replace(/\./g, '٫')
    .replace(/-/g, '−');
}

function groupIntegerPart(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatCalculatorNumber(value: number, isEn = false): string {
  if (!Number.isFinite(value)) return isEn ? 'Error' : 'خطا';
  const normalized = Object.is(value, -0) ? 0 : value;
  const abs = Math.abs(normalized);
  if (abs !== 0 && (abs >= 1e15 || abs < 1e-9)) {
    const [mantissaRaw = '0', exponentRaw = '0'] = normalized
      .toExponential(10)
      .split('e');
    const mantissa = mantissaRaw.replace(/\.?0+$/, '');
    const exponent = Number(exponentRaw);
    return localizeDigits(`${mantissa}×10^${exponent}`, isEn);
  }
  // 12 significant digits hides binary floating-point noise (0.1 + 0.2 = 0.3)
  // while keeping far more precision than the display needs.
  const rounded = Number(normalized.toPrecision(12));
  const text = String(rounded);
  if (text.includes('e')) return localizeDigits(text.replace('e', '×10^'), isEn);
  const [intPart = '0', decPart] = text.split('.');
  const sign = intPart.startsWith('-') ? '-' : '';
  const grouped = groupIntegerPart(sign ? intPart.slice(1) : intPart);
  return localizeDigits(
    `${sign}${grouped}${decPart ? `.${decPart}` : ''}`,
    isEn
  );
}

function displayExpression(expression: string, isEn: boolean): string {
  const withFunctions = expression.replace(
    /(asin|acos|atan|sqrt|sin|cos|tan|abs|exp|ln|log|mod)(\()?/g,
    (_match, name: string, paren: string | undefined) => {
      const labels: Record<string, string> = {
        asin: 'sin⁻¹',
        acos: 'cos⁻¹',
        atan: 'tan⁻¹',
        sqrt: '√',
        sin: 'sin',
        cos: 'cos',
        tan: 'tan',
        abs: 'abs',
        exp: 'exp',
        ln: 'ln',
        log: 'log',
        mod: ' mod '
      };
      return `${labels[name] ?? name}${paren ?? ''}`;
    }
  );
  const grouped = withFunctions.replace(/\d+\.?\d*|\.\d+/g, (num) => {
    const [intPart = '', decPart] = num.split('.');
    const groupedInt = intPart ? groupIntegerPart(intPart) : '0';
    return decPart !== undefined ? `${groupedInt}.${decPart}` : groupedInt;
  });
  const symbols = grouped
    .replace(/\*/g, '×')
    .replace(/\//g, '÷')
    .replace(/-/g, '−')
    .replace(/\+/g, '+');
  return localizeDigits(symbols, isEn);
}

// A result written back into an expression, safe for the parser even in
// scientific notation.
function numberToExpression(value: number): string {
  const text = String(value);
  if (!text.includes('e')) return text;
  const [mantissa = '0', exponent = '0'] = text.split('e');
  return `(${mantissa}*10^${Number(exponent)})`;
}

type HistoryItem = { id: number | string; expr: string; result: number };

const HISTORY_KEY = 'setlifest_calculator_history_v1';
const MEMORY_KEY = 'setlifest_calculator_memory_v1';

function loadHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is HistoryItem =>
          typeof item === 'object' &&
          item !== null &&
          (typeof (item as HistoryItem).id === 'number' ||
            typeof (item as HistoryItem).id === 'string') &&
          typeof (item as HistoryItem).expr === 'string' &&
          typeof (item as HistoryItem).result === 'number'
      )
      .slice(0, 50);
  } catch {
    return [];
  }
}

function loadMemory(): number {
  try {
    const value = Number(localStorage.getItem(MEMORY_KEY));
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

function CalcButton({
  children,
  ariaLabel,
  onClick,
  variant = 'num',
  className = ''
}: {
  children: ReactNode;
  ariaLabel: string;
  onClick: () => void;
  variant?: 'num' | 'op' | 'action' | 'equal' | 'sci' | 'sciActive';
  className?: string;
}) {
  const styles: Record<string, string> = {
    num: 'h-14 rounded-[18px] bg-[#161B26] border border-white/[0.08] text-white text-[22px] font-bold hover:bg-[#1B2233] shadow-[0_6px_16px_rgba(0,0,0,0.35)]',
    op: 'h-14 rounded-[18px] bg-[#1D4ED8]/15 border border-[#3B82F6]/30 text-[#60A5FA] text-[22px] font-black hover:bg-[#1D4ED8]/25 shadow-[0_6px_16px_rgba(0,0,0,0.35)]',
    action:
      'h-14 rounded-[18px] bg-[#161B26] border border-white/[0.08] text-white/75 text-lg font-black hover:bg-[#1B2233] shadow-[0_6px_16px_rgba(0,0,0,0.35)]',
    equal:
      'h-14 rounded-[18px] bg-[#1D4ED8] border border-[#3B82F6]/60 text-white text-[26px] font-black hover:bg-[#2563EB] shadow-lg shadow-[#1D4ED8]/40',
    sci: 'h-10 rounded-xl bg-white/[0.04] border border-white/[0.07] text-white/80 text-xs font-bold hover:bg-white/[0.09] hover:text-white',
    sciActive:
      'h-10 rounded-xl bg-[#1D4ED8]/20 border border-[#3B82F6]/50 text-[#60A5FA] text-xs font-black'
  };
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      className={`flex items-center justify-center touch-manipulation select-none active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${styles[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

function CalculatorBox({ isEn = false }: { isEn?: boolean }) {
  const [expr, setExpr] = useState('');
  const [evaluated, setEvaluated] = useState(false);
  const [lastResult, setLastResult] = useState<number | null>(null);
  const [errorKind, setErrorKind] = useState<CalcErrorKind | null>(null);
  // Always opens in the standard (non-scientific) mode; the «علمی» button
  // turns the scientific keypad on for this visit only.
  const [scientific, setScientific] = useState(false);
  const [inv, setInv] = useState(false);
  const [deg, setDeg] = useState(true);
  const [history, setHistory] = useState<HistoryItem[]>(loadHistory);
  const [memory, setMemory] = useState<number>(loadMemory);
  const [copied, setCopied] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const copyTimer = useRef<number | null>(null);
  const displayScrollRef = useRef<HTMLDivElement | null>(null);

  const t = (fa: string, en: string) => (isEn ? en : fa);
  const digit = (d: string) => (isEn ? d : (FA_DIGITS[Number(d)] ?? d));

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {
      // storage unavailable; history simply won't persist
    }
  }, [history]);

  useEffect(() => {
    try {
      localStorage.setItem(MEMORY_KEY, String(memory));
    } catch {
      // storage unavailable; memory simply won't persist
    }
  }, [memory]);

  // No live preview: the equation is written first and the answer appears
  // only once «=» is pressed.
  const currentValue = evaluated ? lastResult : null;

  const beginInput = () => {
    setErrorKind(null);
    setCopied(false);
  };

  const endsWithValue = (value: string) => /[0-9.)%!²³πe]$/.test(value);

  const insertDigit = (d: string) => {
    beginInput();
    if (evaluated) {
      setExpr(d);
      setEvaluated(false);
      return;
    }
    setExpr((prev) => {
      if (/[)%!²³πe]$/.test(prev)) return `${prev}*${d}`;
      if (/(^|[+\-*/^(])0$/.test(prev) && d !== '0') return prev.slice(0, -1) + d;
      return prev + d;
    });
  };

  const insertDecimal = () => {
    beginInput();
    if (evaluated) {
      setExpr('0.');
      setEvaluated(false);
      return;
    }
    setExpr((prev) => {
      const segment = prev.split(/[+\-*/^()]/).pop() ?? '';
      if (segment.includes('.')) return prev;
      if (/[)%!²³πe]$/.test(prev)) return `${prev}*0.`;
      if (prev === '' || /[+\-*/^(]$/.test(prev) || prev.endsWith('mod')) {
        return `${prev}0.`;
      }
      return `${prev}.`;
    });
  };

  const insertOperator = (op: string) => {
    beginInput();
    if (evaluated && lastResult !== null) {
      setExpr(numberToExpression(lastResult) + op);
      setEvaluated(false);
      return;
    }
    setExpr((prev) => {
      if (prev === '') return op === '-' ? '-' : prev;
      if (prev.endsWith('(')) return op === '-' ? `${prev}-` : prev;
      if (prev.endsWith('mod')) return prev.slice(0, -3) + op;
      if (/[+\-*/^]$/.test(prev)) {
        if (op === '-' && /[*/^]$/.test(prev)) return `${prev}-`;
        return prev.replace(/[+\-*/^]+$/, '') + op;
      }
      return prev + op;
    });
  };

  const insertMod = () => {
    beginInput();
    if (evaluated && lastResult !== null) {
      setExpr(`${numberToExpression(lastResult)}mod`);
      setEvaluated(false);
      return;
    }
    setExpr((prev) => {
      if (prev === '' || prev.endsWith('(')) return prev;
      if (prev.endsWith('mod')) return prev;
      if (/[+\-*/^]$/.test(prev)) return `${prev.replace(/[+\-*/^]+$/, '')}mod`;
      return `${prev}mod`;
    });
  };

  const insertFunction = (name: string) => {
    beginInput();
    if (evaluated && lastResult !== null) {
      setExpr(`${name}(${numberToExpression(lastResult)})`);
      setEvaluated(false);
      return;
    }
    setExpr((prev) => `${prev}${endsWithValue(prev) ? '*' : ''}${name}(`);
  };

  const insertConstant = (symbol: string) => {
    beginInput();
    if (evaluated) {
      setExpr(symbol);
      setEvaluated(false);
      return;
    }
    setExpr((prev) => `${prev}${endsWithValue(prev) ? '*' : ''}${symbol}`);
  };

  const insertValue = (value: number) => {
    beginInput();
    if (evaluated) {
      setExpr(numberToExpression(value));
      setEvaluated(false);
      return;
    }
    setExpr(
      (prev) =>
        `${prev}${endsWithValue(prev) ? '*' : ''}${numberToExpression(value)}`
    );
  };

  const insertOpenParen = () => {
    beginInput();
    if (evaluated) {
      setExpr('(');
      setEvaluated(false);
      return;
    }
    setExpr((prev) => `${prev}${endsWithValue(prev) ? '*' : ''}(`);
  };

  const insertCloseParen = () => {
    beginInput();
    if (evaluated) return;
    setExpr((prev) => {
      const open = (prev.match(/\(/g) ?? []).length;
      const close = (prev.match(/\)/g) ?? []).length;
      if (open <= close || !endsWithValue(prev)) return prev;
      return `${prev})`;
    });
  };

  const insertPostfix = (postfix: string) => {
    beginInput();
    if (evaluated && lastResult !== null) {
      setExpr(numberToExpression(lastResult) + postfix);
      setEvaluated(false);
      return;
    }
    setExpr((prev) => (endsWithValue(prev) ? prev + postfix : prev));
  };

  const insertReciprocal = () => {
    beginInput();
    if (evaluated && lastResult !== null) {
      setExpr(`${numberToExpression(lastResult)}^(-1)`);
      setEvaluated(false);
      return;
    }
    setExpr((prev) => (endsWithValue(prev) ? `${prev}^(-1)` : prev));
  };

  const toggleSign = () => {
    beginInput();
    if (evaluated && lastResult !== null) {
      setExpr(numberToExpression(-lastResult));
      setLastResult(-lastResult);
      setEvaluated(false);
      return;
    }
    setExpr((prev) => {
      const match = prev.match(/(\d+\.?\d*|\.\d+)$/);
      if (!match) {
        if (prev === '' || /[+\-*/^(]$/.test(prev) || prev.endsWith('mod')) {
          return `${prev}-`;
        }
        const open = (prev.match(/\(/g) ?? []).length;
        const close = (prev.match(/\)/g) ?? []).length;
        return open === close ? `-(${prev})` : prev;
      }
      const number = match[0];
      const before = prev.slice(0, prev.length - number.length);
      if (
        before.endsWith('-') &&
        (before.length === 1 ||
          /[+\-*/^(]$/.test(before.slice(0, -1)) ||
          before.slice(0, -1).endsWith('mod'))
      ) {
        return before.slice(0, -1) + number;
      }
      if (before.endsWith('+')) return `${before.slice(0, -1)}-${number}`;
      return `${before}-${number}`;
    });
  };

  const backspace = () => {
    beginInput();
    setEvaluated(false);
    setExpr((prev) => {
      const funcMatch = prev.match(
        /(asin|acos|atan|sqrt|sin|cos|tan|abs|exp|ln|log)\($/
      );
      if (funcMatch) return prev.slice(0, -funcMatch[0].length);
      if (prev.endsWith('mod')) return prev.slice(0, -3);
      return prev.slice(0, -1);
    });
  };

  const clearAll = () => {
    beginInput();
    setExpr('');
    setEvaluated(false);
  };

  const equals = () => {
    if (!expr || evaluated) return;
    const prepared = prepareForEval(expr);
    if (!prepared) return;
    try {
      const result = evaluateCalculatorExpression(prepared, deg);
      setErrorKind(null);
      setLastResult(result);
      setEvaluated(true);
      setHistory((prev) => {
        if (prev[0] && prev[0].expr === prepared && prev[0].result === result) {
          return prev;
        }
        return [
          {
            // Unique even for two equals in the same millisecond, so a
            // row's trash button only ever deletes that row.
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            expr: prepared,
            result
          },
          ...prev
        ].slice(0, 50);
      });
    } catch (error) {
      setErrorKind(error instanceof CalcError ? error.kind : 'syntax');
    }
  };

  const copyResult = async () => {
    if (currentValue === null) return;
    const text = String(Number(currentValue.toPrecision(12)));
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    setCopied(true);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
  };

  // Physical keyboard support while the calculator is open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      ) {
        return;
      }
      const key = event.key;
      if (/^[0-9]$/.test(key)) insertDigit(key);
      else if (key === '.' || key === ',') insertDecimal();
      else if (key === '+' || key === '-' || key === '*' || key === '/' || key === '^')
        insertOperator(key);
      else if (key === '(') insertOpenParen();
      else if (key === ')') insertCloseParen();
      else if (key === '%' || key === '!') insertPostfix(key);
      else if (key === 'Enter' || key === '=') equals();
      else if (key === 'Backspace' || key === 'Delete') backspace();
      else if (key === 'Escape') clearAll();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const errorMessage =
    errorKind === 'div0'
      ? t('تقسیم بر صفر ممکن نیست.', 'Cannot divide by zero.')
      : errorKind === 'domain'
        ? t('این ورودی خارج از دامنهٔ مجاز است.', 'Input is outside the valid domain.')
        : errorKind === 'overflow'
          ? t('عدد خیلی بزرگ است.', 'The number is too large.')
          : errorKind === 'syntax'
            ? t('عبارت کامل نیست.', 'The expression is incomplete.')
            : null;

  const exprDisplay = expr ? displayExpression(expr, isEn) : digit('0');
  const resultDisplay =
    evaluated && lastResult !== null
      ? formatCalculatorNumber(lastResult, isEn)
      : null;

  // Fixed frame: keep the newest line in view inside the display's own
  // scroll area instead of letting the box grow.
  useEffect(() => {
    const el = displayScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [exprDisplay, resultDisplay, errorMessage]);

  const memoryButtons: { label: string; aria: string; action: () => void }[] = [
    {
      label: 'MC',
      aria: t('پاک کردن حافظه', 'Clear memory'),
      action: () => setMemory(0)
    },
    {
      label: 'MR',
      aria: t('بازیابی حافظه', 'Recall memory'),
      action: () => insertValue(memory)
    },
    {
      label: 'M+',
      aria: t('افزودن به حافظه', 'Add to memory'),
      action: () => {
        if (currentValue !== null) setMemory((prev) => prev + currentValue);
      }
    },
    {
      label: 'M−',
      aria: t('کم کردن از حافظه', 'Subtract from memory'),
      action: () => {
        if (currentValue !== null) setMemory((prev) => prev - currentValue);
      }
    },
    {
      label: 'MS',
      aria: t('ذخیره در حافظه', 'Store in memory'),
      action: () => {
        if (currentValue !== null) setMemory(currentValue);
      }
    }
  ];

  const sciButtons: {
    label: string;
    aria: string;
    action: () => void;
    active?: boolean;
  }[] = [
    inv
      ? {
          label: 'sin⁻¹',
          aria: t('سینوس معکوس', 'Inverse sine'),
          action: () => insertFunction('asin')
        }
      : { label: 'sin', aria: t('سینوس', 'Sine'), action: () => insertFunction('sin') },
    inv
      ? {
          label: 'cos⁻¹',
          aria: t('کسینوس معکوس', 'Inverse cosine'),
          action: () => insertFunction('acos')
        }
      : {
          label: 'cos',
          aria: t('کسینوس', 'Cosine'),
          action: () => insertFunction('cos')
        },
    inv
      ? {
          label: 'tan⁻¹',
          aria: t('تانژانت معکوس', 'Inverse tangent'),
          action: () => insertFunction('atan')
        }
      : {
          label: 'tan',
          aria: t('تانژانت', 'Tangent'),
          action: () => insertFunction('tan')
        },
    inv
      ? {
          label: 'eˣ',
          aria: t('توان e', 'e to the power of x'),
          action: () => insertFunction('exp')
        }
      : {
          label: 'ln',
          aria: t('لگاریتم طبیعی', 'Natural logarithm'),
          action: () => insertFunction('ln')
        },
    inv
      ? {
          label: '10ˣ',
          aria: t('توان ده', '10 to the power of x'),
          action: () => {
            beginInput();
            if (evaluated && lastResult !== null) {
              setExpr(`10^(${numberToExpression(lastResult)})`);
              setEvaluated(false);
              return;
            }
            setExpr((prev) => `${prev}${endsWithValue(prev) ? '*' : ''}10^(`);
          }
        }
      : {
          label: 'log',
          aria: t('لگاریتم دهدهی', 'Logarithm base 10'),
          action: () => insertFunction('log')
        },
    {
      label: '√',
      aria: t('جذر', 'Square root'),
      action: () => insertFunction('sqrt')
    },
    {
      label: 'x²',
      aria: t('مربع', 'Square'),
      action: () => insertPostfix('²')
    },
    {
      label: 'xʸ',
      aria: t('توان', 'Power'),
      action: () => insertOperator('^')
    },
    {
      label: '1/x',
      aria: t('معکوس', 'Reciprocal'),
      action: insertReciprocal
    },
    {
      label: '|x|',
      aria: t('قدر مطلق', 'Absolute value'),
      action: () => insertFunction('abs')
    },
    { label: 'π', aria: t('عدد پی', 'Pi'), action: () => insertConstant('π') },
    { label: 'e', aria: t('عدد اویلر', 'Euler number'), action: () => insertConstant('e') },
    {
      label: 'x!',
      aria: t('فاکتوریل', 'Factorial'),
      action: () => insertPostfix('!')
    },
    { label: 'mod', aria: t('باقی‌ماندهٔ تقسیم', 'Modulo'), action: insertMod },
    {
      label: 'Ans',
      aria: t('پاسخ قبلی', 'Previous answer'),
      action: () => {
        if (lastResult !== null) insertValue(lastResult);
      }
    },
    {
      label: '(',
      aria: t('پرانتز باز', 'Open parenthesis'),
      action: insertOpenParen
    },
    {
      label: ')',
      aria: t('پرانتز بسته', 'Close parenthesis'),
      action: insertCloseParen
    },
    {
      label: 'x³',
      aria: t('مکعب', 'Cube'),
      action: () => insertPostfix('³')
    },
    {
      label: deg ? 'DEG' : 'RAD',
      aria: t('درجه یا رادیان', 'Degrees or radians'),
      action: () => setDeg((prev) => !prev),
      active: true
    },
    {
      label: 'INV',
      aria: t('توابع معکوس', 'Inverse functions'),
      action: () => setInv((prev) => !prev),
      active: inv
    }
  ];

  return (
    <div className="space-y-4">
      <section
        aria-label={t('ماشین حساب', 'Calculator')}
        className="rounded-[26px] p-3.5 sm:p-4 bg-[#0E1118] border border-white/[0.09] shadow-[0_14px_34px_rgba(0,0,0,0.55)]"
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setScientific((prev) => !prev)}
            aria-pressed={scientific}
            aria-label={t('ماشین حساب علمی', 'Scientific calculator')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl text-sm font-black border transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.97] ${
              scientific
                ? 'bg-[#1D4ED8] border-[#3B82F6]/60 text-white shadow-lg shadow-[#1D4ED8]/30'
                : 'bg-[#161B26] border-white/[0.12] text-white/70 hover:text-white'
            }`}
          >
            <Sigma className="w-4 h-4" />
            <span>{t('علمی', 'Scientific')}</span>
          </button>
          <button
            type="button"
            onClick={() => setHistoryOpen((prev) => !prev)}
            aria-expanded={historyOpen}
            aria-label={t('تاریخچهٔ محاسبه‌ها', 'Calculation history')}
            className={`relative w-10 h-10 rounded-2xl border flex items-center justify-center transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.97] ${
              historyOpen
                ? 'bg-[#1D4ED8] border-[#3B82F6]/60 text-white shadow-lg shadow-[#1D4ED8]/30'
                : 'bg-[#161B26] border-white/[0.12] text-white/70 hover:text-white'
            }`}
          >
            <History className="w-5 h-5" />
            {history.length > 0 && !historyOpen && (
              <span className="absolute top-2 end-2 w-1.5 h-1.5 rounded-full bg-[#60A5FA]" />
            )}
          </button>
        </div>


        <div
          className={`grid ${
            historyOpen
              ? 'grid-rows-[1fr] opacity-100 visible mt-4'
              : 'grid-rows-[0fr] opacity-0 invisible'
          }`}
        >
          <div className="overflow-hidden min-h-0">
            <div className="rounded-[24px] bg-[#0A0E16] border border-white/[0.09] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-black text-white">
                  <History className="w-4 h-4 text-[#60A5FA]" />
                  <span>{t('تاریخچه', 'History')}</span>
                </h2>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHistory([])}
                    aria-label={t('پاک کردن تاریخچه', 'Clear history')}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs font-black text-white/60 hover:text-red-400 transition-[transform,background-color,color] duration-100 ease-out active:scale-[0.97]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('پاک کردن', 'Clear')}</span>
                  </button>
                )}
              </div>
              {history.length === 0 ? (
                <p className="mt-3 text-sm font-bold text-white/50">
                  {t(
                    'هنوز محاسبه‌ای ثبت نشده است.',
                    'No calculations yet.'
                  )}
                </p>
              ) : historyOpen ? (
                // Three rows at a time (3 x 76px + gaps); older
                // calculations scroll into view below them.
                <div className="mt-3 space-y-2 max-h-[244px] overflow-y-auto overscroll-contain pe-1">
                  {history.map((item) => (
                    <div key={item.id} className="flex items-stretch gap-2 h-[76px]">
                      <button
                        type="button"
                        onClick={() => {
                          beginInput();
                          setExpr(item.expr);
                          setLastResult(item.result);
                          setEvaluated(true);
                          setHistoryOpen(false);
                        }}
                        aria-label={`${t('استفاده از محاسبه', 'Reuse calculation')} ${displayExpression(item.expr, isEn)} = ${formatCalculatorNumber(item.result, isEn)}`}
                        className="flex-1 min-w-0 rounded-2xl bg-[#161B26] border border-white/[0.07] px-4 py-3 text-right hover:border-[#3B82F6]/40 active:scale-[0.99]"
                      >
                        <span
                          dir="ltr"
                          className="block text-sm font-bold text-white/45 truncate tabular-nums"
                        >
                          {displayExpression(item.expr, isEn)}
                        </span>
                        <span
                          dir="ltr"
                          className="block mt-0.5 text-lg font-black text-white truncate tabular-nums"
                        >
                          = {formatCalculatorNumber(item.result, isEn)}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setHistory((prev) =>
                            prev.filter((x) => x.id !== item.id)
                          )
                        }
                        aria-label={`${t('حذف این محاسبه از تاریخچه', 'Delete this calculation from history')} ${displayExpression(item.expr, isEn)} = ${formatCalculatorNumber(item.result, isEn)}`}
                        className="w-11 shrink-0 rounded-2xl bg-[#161B26] border border-white/[0.07] flex items-center justify-center text-white/45 hover:text-red-400 hover:border-red-400/40 active:scale-[0.97]"
                      >
                        <Trash2 className="w-[18px] h-[18px]" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* Copy sits above the display (bigger, easier to see and tap);
            the memory readout shares the row on the other side. */}
        <div className="mt-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={copyResult}
            disabled={currentValue === null}
            aria-label={t('کپی نتیجه', 'Copy result')}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#161B26] border border-white/[0.12] text-sm font-black text-white/85 hover:text-white hover:border-[#3B82F6]/50 transition-[transform,background-color,color,border-color] duration-100 ease-out active:scale-[0.97] disabled:opacity-30"
          >
            {copied ? (
              <Check className="w-5 h-5 text-emerald-400" />
            ) : (
              <Copy className="w-5 h-5" />
            )}
            <span>
              {copied ? t('کپی شد!', 'Copied!') : t('کپی', 'Copy')}
            </span>
          </button>
          <span
            dir="ltr"
            className="text-[11px] font-bold text-white/35 tabular-nums"
          >
            {scientific && memory !== 0
              ? `M = ${formatCalculatorNumber(memory, isEn)}`
              : ''}
          </span>
        </div>

        <div
          dir="ltr"
          className="mt-2 rounded-[22px] bg-[#0A0E16] border border-white/[0.09] shadow-[inset_0_2px_18px_rgba(0,0,0,0.65)] px-4 pt-3 pb-3 h-[148px] flex flex-col"
        >
          <div
            ref={displayScrollRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <div className="min-h-full flex flex-col justify-end text-right">
            <p
              aria-live="polite"
              className={`break-all leading-tight tabular-nums ${
                resultDisplay
                  ? 'text-lg font-bold text-white/55'
                  : exprDisplay.length > 22
                    ? 'text-[26px] font-black text-white'
                    : 'text-[32px] font-black text-white'
              }`}
            >
              {exprDisplay}
            </p>
            {resultDisplay && (
              <p
                key={`${expr}=${lastResult}`}
                className={`mt-1 break-all leading-tight tabular-nums font-black text-[#60A5FA] ${
                  resultDisplay.length > 18
                    ? 'text-[26px]'
                    : resultDisplay.length > 12
                      ? 'text-[32px]'
                      : 'text-[40px]'
                }`}
              >
                = {resultDisplay}
              </p>
            )}
            {errorMessage && (
              <p
                dir={isEn ? 'ltr' : 'rtl'}
                className="mt-2 text-sm font-bold text-red-400"
              >
                {errorMessage}
              </p>
            )}
            </div>
          </div>
        </div>

        <div
          className={`grid ${
            scientific
              ? 'grid-rows-[1fr] opacity-100 visible'
              : 'grid-rows-[0fr] opacity-0 invisible'
          }`}
        >
          <div className="overflow-hidden min-h-0">
        <div dir="ltr" className="grid grid-cols-5 gap-1.5 mt-3">
          {memoryButtons.map((button) => (
            <CalcButton
              key={button.label}
              ariaLabel={button.aria}
              onClick={button.action}
              variant="sci"
            >
              {button.label}
            </CalcButton>
          ))}
        </div>

          <div dir="ltr" className="grid grid-cols-5 gap-1.5 mt-1.5">
            {sciButtons.map((button) => (
              <CalcButton
                key={button.label}
                ariaLabel={button.aria}
                onClick={button.action}
                variant={button.active ? 'sciActive' : 'sci'}
              >
                {button.label}
              </CalcButton>
            ))}
          </div>
          </div>
        </div>

        <div dir="ltr" className="grid grid-cols-4 gap-2 mt-2.5">
          <CalcButton
            ariaLabel={t('پاک کردن همه', 'Clear all')}
            onClick={clearAll}
            variant="action"
            className="!text-red-400"
          >
            AC
          </CalcButton>
          <CalcButton
            ariaLabel={t('حذف آخرین', 'Backspace')}
            onClick={backspace}
            variant="action"
          >
            <Delete className="w-6 h-6" />
          </CalcButton>
          <CalcButton
            ariaLabel={t('درصد', 'Percent')}
            onClick={() => insertPostfix('%')}
            variant="op"
          >
            %
          </CalcButton>
          <CalcButton
            ariaLabel={t('تقسیم', 'Divide')}
            onClick={() => insertOperator('/')}
            variant="op"
          >
            ÷
          </CalcButton>

          {['7', '8', '9'].map((d) => (
            <CalcButton
              key={d}
              ariaLabel={digit(d)}
              onClick={() => insertDigit(d)}
            >
              {digit(d)}
            </CalcButton>
          ))}
          <CalcButton
            ariaLabel={t('ضرب', 'Multiply')}
            onClick={() => insertOperator('*')}
            variant="op"
          >
            ×
          </CalcButton>

          {['4', '5', '6'].map((d) => (
            <CalcButton
              key={d}
              ariaLabel={digit(d)}
              onClick={() => insertDigit(d)}
            >
              {digit(d)}
            </CalcButton>
          ))}
          <CalcButton
            ariaLabel={t('منها', 'Minus')}
            onClick={() => insertOperator('-')}
            variant="op"
          >
            −
          </CalcButton>

          {['1', '2', '3'].map((d) => (
            <CalcButton
              key={d}
              ariaLabel={digit(d)}
              onClick={() => insertDigit(d)}
            >
              {digit(d)}
            </CalcButton>
          ))}
          <CalcButton
            ariaLabel={t('به‌علاوه', 'Plus')}
            onClick={() => insertOperator('+')}
            variant="op"
          >
            +
          </CalcButton>

          <CalcButton
            ariaLabel={t('تغییر علامت', 'Toggle sign')}
            onClick={toggleSign}
            variant="action"
          >
            ±
          </CalcButton>
          <CalcButton ariaLabel={digit('0')} onClick={() => insertDigit('0')}>
            {digit('0')}
          </CalcButton>
          <CalcButton
            ariaLabel={t('ممیز', 'Decimal point')}
            onClick={insertDecimal}
          >
            {isEn ? '.' : '٫'}
          </CalcButton>
          <CalcButton
            ariaLabel={t('مساوی', 'Equals')}
            onClick={equals}
            variant="equal"
          >
            =
          </CalcButton>
        </div>
      </section>

    </div>
  );
}

// Memoized so the app's once-a-second alarm/timer ticks don't re-render
// the whole keypad while the calculator is open.
export default memo(CalculatorBox);
