/**
 * 从包内 JS 文本提取工具声明名。
 *
 * 识别工具声明的对象字面量：顶层同时有字符串字面量 `name`、`description` 与至少一个
 * 工具专有字段（`parameters` / `execute` / `handler` / `run` / `buildScript` 等）。
 * 这样既能认直接 `defineTool({...})`，也能认插件自己的包装器（如
 * `t({ name, description, parameters })`），不依赖工具名前缀或某个包的命名习惯。
 * 只作静态兜底：动态拼装的名字由运行时捕获覆盖。
 *
 * @module dsh-prompt-scope/runtime/tool-scan
 */

type TokenKind = "ident" | "string" | "punct" | "other";

interface Token {
  kind: TokenKind;
  value: string;
}

const IDENT_START = /[A-Za-z_$]/;
const IDENT_PART = /[A-Za-z0-9_$]/;
const TOOL_NAME = /^[A-Za-z0-9_]+$/;

/** 工具声明对象才有的字段；普通 `name`/`description` 记录不构成工具声明。 */
const TOOL_SPEC_KEYS = new Set([
  "parameters", "inputSchema", "execute", "buildScript", "output",
]);

/** 这些关键字后面的 `/` 开始正则字面量，而不是除号。 */
const REGEX_KEYWORDS = new Set([
  "return", "typeof", "instanceof", "in", "of", "new", "delete", "void",
  "throw", "case", "do", "else", "yield", "await",
]);

/** 读一个引号/模板字面量；模板含 `${` 时不可作静态名。 */
function readQuoted(text: string, start: number): { value: string; dynamic: boolean; next: number } {
  const quote = text[start]!;
  const content: string[] = [];
  let dynamic = false;
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "\\") {
      const escaped = text[i + 1];
      if (escaped === undefined) break;
      content.push(escaped);
      i += 2;
      continue;
    }
    if (ch === quote) return { value: content.join(""), dynamic, next: i + 1 };
    if (quote === "`" && ch === "$" && text[i + 1] === "{") dynamic = true;
    content.push(ch);
    i += 1;
  }
  return { value: content.join(""), dynamic, next: text.length };
}

/** 前一个 token 是否允许 `/` 开始正则字面量。 */
function canStartRegex(tokens: readonly Token[]): boolean {
  const prev = tokens[tokens.length - 1];
  if (prev === undefined) return true;
  if (prev.kind === "ident") return REGEX_KEYWORDS.has(prev.value);
  if (prev.kind !== "punct") return false;
  return !")]}.".includes(prev.value);
}

/** 跳过正则字面量（含 flags）。 */
function skipRegex(text: string, start: number): number {
  let i = start + 1;
  let inClass = false;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === "\n") return i;
    if (ch === "[") inClass = true;
    else if (ch === "]") inClass = false;
    else if (ch === "/" && !inClass) {
      i += 1;
      while (i < text.length && /[A-Za-z]/.test(text[i]!)) i += 1;
      return i;
    }
    i += 1;
  }
  return i;
}

/** 轻量词法切分：跳过注释、字符串与正则，保留标识符、字符串值与标点。 */
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      const end = text.indexOf("\n", i);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) break;
      i = end + 2;
      continue;
    }
    if (ch === "\"" || ch === "'" || ch === "`") {
      const quoted = readQuoted(text, i);
      tokens.push({ kind: quoted.dynamic ? "other" : "string", value: quoted.value });
      i = quoted.next;
      continue;
    }
    if (ch === "/" && canStartRegex(tokens)) {
      i = skipRegex(text, i);
      tokens.push({ kind: "other", value: "/" });
      continue;
    }
    if (IDENT_START.test(ch)) {
      let j = i + 1;
      while (j < text.length && IDENT_PART.test(text[j]!)) j += 1;
      tokens.push({ kind: "ident", value: text.slice(i, j) });
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < text.length && /[0-9A-Za-z_.]/.test(text[j]!)) j += 1;
      tokens.push({ kind: "other", value: text.slice(i, j) });
      i = j;
      continue;
    }
    tokens.push({ kind: "punct", value: ch });
    i += 1;
  }
  return tokens;
}

/** 读取一个对象字面量的顶层属性，判断它是否像工具声明。 */
function readToolSpec(tokens: readonly Token[], openBrace: number): string | undefined {
  let depth = 0;
  let name: string | undefined;
  let hasDescription = false;
  let hasToolKey = false;
  for (let i = openBrace; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    if (tok.kind === "punct") {
      if (tok.value === "{" || tok.value === "[" || tok.value === "(") depth += 1;
      else if (tok.value === "}" || tok.value === "]" || tok.value === ")") {
        depth -= 1;
        if (depth === 0) break;
      }
      continue;
    }
    if (depth !== 1 || tok.kind !== "ident") continue;
    const before = tokens[i - 1];
    if (before?.value !== "{" && before?.value !== ",") continue;
    if (tok.value === "get" && tokens[i + 1]?.kind === "ident" && tokens[i + 1]!.value === "description") {
      hasDescription = true;
      continue;
    }
    const colon = tokens[i + 1];
    const value = tokens[i + 2];
    if (colon?.value !== ":") continue;
    if (tok.value === "name" && value?.kind === "string" && TOOL_NAME.test(value.value)) name = value.value;
    else if (tok.value === "description" && value?.kind === "string") hasDescription = true;
    else if (TOOL_SPEC_KEYS.has(tok.value)) hasToolKey = true;
  }
  return name !== undefined && hasDescription && hasToolKey ? name : undefined;
}

/**
 * 提取一段 JS 文本里的工具声明名。
 *
 * @param text - 包内 JS 文本。
 * @returns 工具名；动态拼装或非字面量的名字不返回。
 */
export function scanToolNames(text: string): string[] {
  const tokens = tokenize(text);
  const found = new Set<string>();
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i]?.kind !== "punct" || tokens[i]!.value !== "{") continue;
    // 只看作为调用参数或赋值右值的对象字面量，避免逐个解析嵌套对象。
    const before = tokens[i - 1];
    const isCandidate = before?.value === "(" || before?.value === "," || before?.value === "="
      || (before?.kind === "ident" && before.value === "return");
    if (!isCandidate) continue;
    const name = readToolSpec(tokens, i);
    if (name !== undefined) found.add(name);
  }
  return [...found];
}
