import { readFileSync } from "node:fs";

/**
 * Moteur de templates Handlebars-like (implémentation pure, sans dépendance).
 *
 * Fonctionnalités :
 * - Variables : {{variable}}, chemins pointés {{a.b.c}}, {{this}} / {{.}}
 * - Non-échappé : {{{variable}}}
 * - Blocs : {{#if}}...{{else}}...{{/if}}, {{#unless}}...{{/unless}}, {{#each}}...{{/each}}
 * - Partials : {{> partialName}}
 * - Helpers intégrés : eq, neq, gt, lt, and, or, not
 * - Sous-expressions : {{#if (eq a b)}}...{{/if}}
 * - Contexte empilé (#each / #if), accès parent via ../
 * - Mode strict optionnel (erreur si variable manquante)
 */

export type HelperFunction = (...args: unknown[]) => unknown;

export interface RenderOptions {
  /** Lance une erreur si une variable/partial manquant est rencontré. */
  strict?: boolean;
}

export type RenderFunction = (
  context?: Record<string, unknown>,
  options?: RenderOptions,
) => string;

interface Frame {
  value: unknown;
  /** Variables locales (@index, @key, @first, @last, etc.) */
  data: Record<string, unknown>;
}

type AstNode =
  | { kind: "text"; value: string }
  | { kind: "var"; path: string; raw: boolean; loc: number }
  | { kind: "partial"; name: string; loc: number }
  | {
      kind: "block";
      name: string;
      args: ArgNode[];
      body: AstNode[];
      inverse: AstNode[];
      loc: number;
      /** Pour les helpers inline (sans corps) : true si triple-mustache. */
      raw?: boolean;
    };

type ArgNode =
  | { kind: "path"; value: string }
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "boolean"; value: boolean }
  | { kind: "null"; value: null }
  | { kind: "undefined"; value: undefined }
  | { kind: "subexpr"; name: string; args: ArgNode[] };

const HTML_ESCAPE_RE = /[&<>"'`=]/g;
const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
  "`": "&#x60;",
  "=": "&#x3D;",
};

function escapeHtml(value: string): string {
  return value.replace(HTML_ESCAPE_RE, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFalsy(value: unknown): boolean {
  if (value === false || value === null || value === undefined) return true;
  if (value === 0) return true;
  if (typeof value === "number" && Number.isNaN(value)) return true;
  if (typeof value === "string" && value.length === 0) return true;
  if (Array.isArray(value) && value.length === 0) return true;
  return false;
}

function toStringValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (typeof value === "symbol") return value.toString();
  if (typeof value === "function") return "";
  // Objets / tableaux : JSON stable pour debug lisible.
  try {
    return JSON.stringify(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

/** Résout un chemin (ex: "a.b.c", "this", ".", "../name", "@index") dans la pile de contextes. */
function resolvePath(path: string, stack: Frame[], strict: boolean, loc: number): unknown {
  const trimmed = path.trim();
  if (trimmed === "" || trimmed === "." || trimmed === "this") {
    return stack[stack.length - 1]?.value;
  }

  // Données locales (@index, @key, @first, @last, @root)
  if (trimmed.startsWith("@")) {
    const key = trimmed.slice(1);
    if (key === "root") {
      return stack[0]?.value;
    }
    for (let i = stack.length - 1; i >= 0; i--) {
      const frame = stack[i];
      if (frame && Object.prototype.hasOwnProperty.call(frame.data, key)) {
        return frame.data[key];
      }
    }
    if (strict) {
      throw new Error(`Variable de donnée inconnue "${trimmed}" à la position ${loc}.`);
    }
    return undefined;
  }

  // Remontée de contexte ../
  let level = stack.length - 1;
  let rest = trimmed;
  while (rest.startsWith("../")) {
    level -= 1;
    rest = rest.slice(3);
  }
  if (rest.startsWith("..")) {
    level -= 1;
    rest = rest.slice(2);
  }
  if (level < 0) level = 0;

  if (rest === "" || rest === "." || rest === "this") {
    return stack[level]?.value;
  }

  const parts = rest.split(".").filter((p) => p.length > 0);
  if (parts.length === 0) {
    return stack[level]?.value;
  }

  // Résolution : on tente d'abord depuis le frame ciblé, puis depuis le sommet
  // (comportement pratique pour les blocs #if qui n'empilent pas de nouveau contexte).
  const startFrames: number[] = [level];
  if (level !== stack.length - 1) startFrames.push(stack.length - 1);

  for (const start of startFrames) {
    const found = resolveFromFrame(parts, stack[start]);
    if (found.found) return found.value;
  }

  // Fallback : recherche depuis le sommet vers la racine (utile pour accéder au parent depuis #each).
  for (let i = stack.length - 1; i >= 0; i--) {
    const found = resolveFromFrame(parts, stack[i]);
    if (found.found) return found.value;
  }

  if (strict) {
    throw new Error(`Variable inconnue "${trimmed}" à la position ${loc}.`);
  }
  return undefined;
}

function resolveFromFrame(
  parts: string[],
  frame: Frame | undefined,
): { found: boolean; value: unknown } {
  if (!frame) return { found: false, value: undefined };
  let current: unknown = frame.value;

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] as string;
    if (part === "this" || part === ".") {
      continue;
    }
    if (current === null || current === undefined) {
      return { found: false, value: undefined };
    }
    if (typeof current !== "object") {
      return { found: false, value: undefined };
    }
    const obj = current as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(obj, part)) {
      // Support Map-like access is not needed; plain objects/arrays only.
      // For arrays, allow numeric index.
      if (Array.isArray(current)) {
        const idx = Number(part);
        if (Number.isInteger(idx) && idx >= 0 && idx < current.length) {
          current = current[idx];
          continue;
        }
      }
      return { found: false, value: undefined };
    }
    current = obj[part];
  }
  return { found: true, value: current };
}

/* ----------------------------- Tokenisation ----------------------------- */

interface TagToken {
  raw: boolean;
  content: string;
  start: number;
  end: number;
}

function readTag(template: string, index: number): TagToken | null {
  if (template[index] !== "{" || template[index + 1] !== "{") return null;

  // Triple mustache {{{ ... }}}
  if (template[index + 2] === "{") {
    const close = template.indexOf("}}}", index + 3);
    if (close === -1) {
      throw new Error(`Tag "{{{" non fermé à la position ${index}.`);
    }
    return {
      raw: true,
      content: template.slice(index + 3, close),
      start: index,
      end: close + 3,
    };
  }

  const close = template.indexOf("}}", index + 2);
  if (close === -1) {
    throw new Error(`Tag "{{" non fermé à la position ${index}.`);
  }
  return {
    raw: false,
    content: template.slice(index + 2, close),
    start: index,
    end: close + 2,
  };
}

/* --------------------------- Parsing des args --------------------------- */

function tokenizeArgs(source: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i] as string;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    // Sous-expression (...)
    if (ch === "(") {
      let depth = 0;
      let start = i;
      let inString: string | null = null;
      while (i < source.length) {
        const c = source[i] as string;
        if (inString) {
          if (c === "\\" && i + 1 < source.length) {
            i += 2;
            continue;
          }
          if (c === inString) inString = null;
          i++;
          continue;
        }
        if (c === '"' || c === "'") {
          inString = c;
          i++;
          continue;
        }
        if (c === "(") depth++;
        if (c === ")") {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
        i++;
      }
      if (depth !== 0) {
        throw new Error(`Sous-expression non fermée dans: ${source}`);
      }
      tokens.push(source.slice(start, i));
      continue;
    }
    // Chaîne "..." ou '...'
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      let buf = quote;
      while (j < source.length) {
        const c = source[j] as string;
        if (c === "\\" && j + 1 < source.length) {
          buf += c + (source[j + 1] as string);
          j += 2;
          continue;
        }
        buf += c;
        j++;
        if (c === quote) break;
      }
      tokens.push(buf);
      i = j;
      continue;
    }
    // Token simple
    let j = i;
    while (j < source.length && !/\s/.test(source[j] as string) && source[j] !== "(" && source[j] !== ")") {
      j++;
    }
    tokens.push(source.slice(i, j));
    i = j;
  }
  return tokens;
}

function parseArg(token: string): ArgNode {
  // Sous-expression
  if (token.startsWith("(") && token.endsWith(")")) {
    const inner = token.slice(1, -1).trim();
    const parts = tokenizeArgs(inner);
    if (parts.length === 0) {
      throw new Error(`Sous-expression vide: ${token}`);
    }
    const [name, ...rest] = parts as [string, ...string[]];
    return { kind: "subexpr", name, args: rest.map(parseArg) };
  }
  // Chaîne
  if (
    (token.startsWith('"') && token.endsWith('"')) ||
    (token.startsWith("'") && token.endsWith("'"))
  ) {
    const raw = token.slice(1, -1);
    // Déséchappement minimal
    const value = raw
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\r")
      .replace(/\\t/g, "\t")
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\\\/g, "\\");
    return { kind: "string", value };
  }
  // Nombre
  if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(token)) {
    return { kind: "number", value: Number(token) };
  }
  // Booléens / null / undefined
  if (token === "true") return { kind: "boolean", value: true };
  if (token === "false") return { kind: "boolean", value: false };
  if (token === "null") return { kind: "null", value: null };
  if (token === "undefined") return { kind: "undefined", value: undefined };
  // Chemin
  return { kind: "path", value: token };
}

function parseArgs(source: string): ArgNode[] {
  return tokenizeArgs(source).map(parseArg);
}

/* ------------------------------- Parsing AST ---------------------------- */

function parseTemplate(template: string): AstNode[] {
  const result = parseUntil(template, 0, null);
  return result.nodes;
}

function parseUntil(
  template: string,
  start: number,
  stopName: string | null,
): { nodes: AstNode[]; end: number; closeName: string | null } {
  const nodes: AstNode[] = [];
  let i = start;

  while (i < template.length) {
    const open = template.indexOf("{{", i);
    if (open === -1) {
      if (i < template.length) {
        nodes.push({ kind: "text", value: template.slice(i) });
      }
      i = template.length;
      break;
    }

    if (open > i) {
      nodes.push({ kind: "text", value: template.slice(i, open) });
    }

    const tag = readTag(template, open);
    if (!tag) {
      // Ne devrait pas arriver, mais on sécurise.
      nodes.push({ kind: "text", value: template.slice(open, open + 2) });
      i = open + 2;
      continue;
    }

    const content = tag.content.trim();

    // Commentaire {{! ... }} ou {{!-- ... --}}
    if (!tag.raw && (content.startsWith("!") || content.startsWith("!--"))) {
      i = tag.end;
      continue;
    }

    // Triple mustache (non-échappé)
    if (tag.raw) {
      const partsRaw = tokenizeArgs(content);
      if (partsRaw.length === 0) {
        i = tag.end;
        continue;
      }
      if (partsRaw.length === 1) {
        nodes.push({ kind: "var", path: partsRaw[0] as string, raw: true, loc: tag.start });
        i = tag.end;
        continue;
      }
      // Helper inline non-échappé : {{{helper arg1 arg2}}}
      const [helperName, ...argTokens] = partsRaw as [string, ...string[]];
      nodes.push({
        kind: "block",
        name: helperName,
        args: argTokens.map(parseArg),
        body: [],
        inverse: [],
        loc: tag.start,
        raw: true,
      });
      i = tag.end;
      continue;
    }

    // Fermeture de bloc {{/name}}
    if (content.startsWith("/")) {
      const name = content.slice(1).trim();
      if (stopName === null) {
        throw new Error(`Balise de fermeture inattendue "{{/${name}}}" à la position ${tag.start}.`);
      }
      if (name !== stopName) {
        throw new Error(
          `Balise de fermeture "{{/${name}}}" inattendue à la position ${tag.start} (attendu "{{/${stopName}}}").`,
        );
      }
      return { nodes, end: tag.end, closeName: name };
    }

    // Else {{else}} ou {{^}}
    if (content === "else" || content === "^" || content.startsWith("else ") || content.startsWith("^ ")) {
      if (stopName === null) {
        throw new Error(`Balise "{{else}}" inattendue à la position ${tag.start}.`);
      }
      // Signalé au parent via closeName spécial.
      // On renvoie les nodes du corps et on laisse le parent parser l'inverse.
      return { nodes, end: tag.start, closeName: "__else__" };
    }

    // Partial {{> name}}
    if (content.startsWith(">")) {
      const name = content.slice(1).trim();
      if (name.length === 0) {
        throw new Error(`Nom de partial manquant à la position ${tag.start}.`);
      }
      nodes.push({ kind: "partial", name, loc: tag.start });
      i = tag.end;
      continue;
    }

    // Bloc ouvrant {{#name ...}}
    if (content.startsWith("#")) {
      const inner = content.slice(1).trim();
      const parts = tokenizeArgs(inner);
      if (parts.length === 0) {
        throw new Error(`Nom de bloc manquant à la position ${tag.start}.`);
      }
      const [name, ...argTokens] = parts as [string, ...string[]];
      const args = argTokens.map(parseArg);

      const bodyResult = parseUntil(template, tag.end, name);
      let inverse: AstNode[] = [];
      let endPos = bodyResult.end;

      if (bodyResult.closeName === "__else__") {
        // Consommer le tag {{else}} lui-même
        const elseTag = readTag(template, bodyResult.end);
        if (!elseTag) {
          throw new Error(`Tag "{{else}}" malformé à la position ${bodyResult.end}.`);
        }
        const inverseResult = parseUntil(template, elseTag.end, name);
        if (inverseResult.closeName !== name) {
          throw new Error(`Bloc "{{#${name}}}" non fermé (fermeture trouvée: "${inverseResult.closeName ?? "EOF"}").`);
        }
        inverse = inverseResult.nodes;
        endPos = inverseResult.end;
      } else if (bodyResult.closeName !== name) {
        throw new Error(`Bloc "{{#${name}}}" non fermé à la fin du template.`);
      }

      nodes.push({ kind: "block", name, args, body: bodyResult.nodes, inverse, loc: tag.start });
      i = endPos;
      continue;
    }

    // Variable / helper inline {{name}} ou {{name arg1 arg2}}
    // Si c'est une expression avec espaces (helper inline), on la traite comme un bloc inline sans corps.
    const parts = tokenizeArgs(content);
    if (parts.length === 0) {
      i = tag.end;
      continue;
    }

    if (parts.length === 1) {
      nodes.push({ kind: "var", path: parts[0] as string, raw: false, loc: tag.start });
      i = tag.end;
      continue;
    }

    // Helper inline : {{helper arg1 arg2}} -> rendu comme sortie échappée du résultat du helper.
    const [helperName, ...argTokens] = parts as [string, ...string[]];
    const args = argTokens.map(parseArg);
    nodes.push({
      kind: "block",
      name: helperName,
      args,
      body: [],
      inverse: [],
      loc: tag.start,
      raw: false,
    });
    i = tag.end;
  }

  if (stopName !== null) {
    // On a atteint la fin du template sans trouver la fermeture.
    // Si on était en train de chercher un else/close pour le parent, on remonte.
    throw new Error(`Bloc "{{#${stopName}}}" non fermé (fin de template atteinte).`);
  }

  return { nodes, end: i, closeName: null };
}

/* ------------------------------ Évaluation ------------------------------ */

interface EvalContext {
  stack: Frame[];
  strict: boolean;
  helpers: Map<string, HelperFunction>;
  partials: Map<string, string>;
  partialCache: Map<string, AstNode[]>;
}

function evalArg(arg: ArgNode, ctx: EvalContext, loc: number): unknown {
  switch (arg.kind) {
    case "string":
      return arg.value;
    case "number":
      return arg.value;
    case "boolean":
      return arg.value;
    case "null":
      return null;
    case "undefined":
      return undefined;
    case "path":
      return resolvePath(arg.value, ctx.stack, ctx.strict, loc);
    case "subexpr": {
      const fn = ctx.helpers.get(arg.name);
      if (!fn) {
        if (ctx.strict) {
          throw new Error(`Helper inconnu "${arg.name}" à la position ${loc}.`);
        }
        return undefined;
      }
      const args = arg.args.map((a) => evalArg(a, ctx, loc));
      return fn(...args);
    }
  }
}

function renderNodes(nodes: AstNode[], ctx: EvalContext): string {
  let out = "";
  for (const node of nodes) {
    out += renderNode(node, ctx);
  }
  return out;
}

function renderNode(node: AstNode, ctx: EvalContext): string {
  switch (node.kind) {
    case "text":
      return node.value;

    case "var": {
      // Inline helper sans args ? Non (géré plus haut). Ici c'est un path simple.
      // Mais on supporte aussi {{helper}} sans args si un helper porte ce nom.
      const helper = ctx.helpers.get(node.path);
      if (helper && !node.path.includes(".") && !node.path.startsWith("@") && !node.path.startsWith("../")) {
        // Un helper sans argument appelé comme {{helper}}.
        // On ne le déclenche que s'il est enregistré explicitement (les built-ins le sont).
        // Mais attention à ne pas masquer une variable du contexte portant le même nom.
        // Priorité : variable du contexte si elle existe, sinon helper.
        const resolved = resolvePath(node.path, ctx.stack, false, node.loc);
        if (resolved !== undefined) {
          const value = toStringValue(resolved);
          return node.raw ? value : escapeHtml(value);
        }
        const result = helper();
        const value = toStringValue(result);
        return node.raw ? value : escapeHtml(value);
      }

      const resolved = resolvePath(node.path, ctx.stack, ctx.strict, node.loc);
      const value = toStringValue(resolved);
      return node.raw ? value : escapeHtml(value);
    }

    case "partial": {
      const tpl = ctx.partials.get(node.name);
      if (tpl === undefined) {
        if (ctx.strict) {
          throw new Error(`Partial inconnu "${node.name}" à la position ${node.loc}.`);
        }
        return "";
      }
      let ast = ctx.partialCache.get(node.name);
      if (!ast) {
        ast = parseTemplate(tpl);
        ctx.partialCache.set(node.name, ast);
      }
      return renderNodes(ast, ctx);
    }

    case "block":
      return renderBlock(node, ctx);
  }
}

function renderBlock(node: AstNode & { kind: "block" }, ctx: EvalContext): string {
  const { name, args, body, inverse, loc } = node;

  // Bloc #each
  if (name === "each") {
    if (args.length < 1) {
      if (ctx.strict) throw new Error(`{{#each}} requiert un argument (position ${loc}).`);
      return "";
    }
    const collection = evalArg(args[0] as ArgNode, ctx, loc);
    if (collection === null || collection === undefined) {
      return renderNodes(inverse, ctx);
    }

    let items: Array<{ key: string | number; value: unknown }> = [];
    if (Array.isArray(collection)) {
      items = collection.map((value, index) => ({ key: index, value }));
    } else if (isObject(collection)) {
      items = Object.keys(collection).map((key) => ({ key, value: collection[key] }));
    } else {
      if (ctx.strict) {
        throw new Error(`{{#each}} attend un tableau ou un objet (position ${loc}).`);
      }
      return renderNodes(inverse, ctx);
    }

    if (items.length === 0) {
      return renderNodes(inverse, ctx);
    }

    let out = "";
    for (let i = 0; i < items.length; i++) {
      const item = items[i] as { key: string | number; value: unknown };
      const frame: Frame = {
        value: item.value,
        data: {
          index: i,
          key: item.key,
          first: i === 0,
          last: i === items.length - 1,
        },
      };
      ctx.stack.push(frame);
      out += renderNodes(body, ctx);
      ctx.stack.pop();
    }
    return out;
  }

  // Bloc #if
  if (name === "if") {
    if (args.length < 1) {
      if (ctx.strict) throw new Error(`{{#if}} requiert un argument (position ${loc}).`);
      return renderNodes(inverse, ctx);
    }
    const condition = evalArg(args[0] as ArgNode, ctx, loc);
    if (!isFalsy(condition)) {
      return renderNodes(body, ctx);
    }
    return renderNodes(inverse, ctx);
  }

  // Bloc #unless
  if (name === "unless") {
    if (args.length < 1) {
      if (ctx.strict) throw new Error(`{{#unless}} requiert un argument (position ${loc}).`);
      return renderNodes(body, ctx);
    }
    const condition = evalArg(args[0] as ArgNode, ctx, loc);
    if (isFalsy(condition)) {
      return renderNodes(body, ctx);
    }
    return renderNodes(inverse, ctx);
  }

  // Bloc #with (bonus utile, ne casse rien) - pousse le contexte
  if (name === "with") {
    if (args.length < 1) {
      if (ctx.strict) throw new Error(`{{#with}} requiert un argument (position ${loc}).`);
      return renderNodes(inverse, ctx);
    }
    const value = evalArg(args[0] as ArgNode, ctx, loc);
    if (isFalsy(value)) {
      return renderNodes(inverse, ctx);
    }
    ctx.stack.push({ value, data: {} });
    const out = renderNodes(body, ctx);
    ctx.stack.pop();
    return out;
  }

  // Helper inline ou block helper personnalisé
  const helper = ctx.helpers.get(name);
  if (helper) {
    const evaluated = args.map((a) => evalArg(a, ctx, loc));

    // Si le bloc a un corps, on fournit une API minimale "block helper".
    if (body.length > 0 || inverse.length > 0) {
      const options = {
        fn: (): string => renderNodes(body, ctx),
        inverse: (): string => renderNodes(inverse, ctx),
        data: currentData(ctx),
      };
      const result = helper(...evaluated, options);
      return toStringValue(result);
    }

    // Helper inline : échappé par défaut, brut si triple-mustache.
    const result = helper(...evaluated);
    const value = toStringValue(result);
    return node.raw ? value : escapeHtml(value);
  }

  // Inconnu : en mode strict on lève, sinon on tente comme vérité/fallback.
  if (ctx.strict) {
    throw new Error(`Bloc/helper inconnu "{{#${name}}}" à la position ${loc}.`);
  }

  // Fallback tolérant : si le nom résout à une valeur truthy, on rend le corps.
  const resolved = resolvePath(name, ctx.stack, false, loc);
  if (!isFalsy(resolved)) {
    // Si c'est un tableau/objet, pas de push automatique (comportement conservateur).
    return renderNodes(body, ctx);
  }
  return renderNodes(inverse, ctx);
}

function currentData(ctx: EvalContext): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  for (const frame of ctx.stack) {
    for (const [k, v] of Object.entries(frame.data)) {
      merged[k] = v;
    }
  }
  return merged;
}

/* --------------------------- API publique ------------------------------- */

const defaultHelpers: Map<string, HelperFunction> = new Map<string, HelperFunction>([
  ["eq", (a: unknown, b: unknown) => a === b],
  ["neq", (a: unknown, b: unknown) => a !== b],
  ["ne", (a: unknown, b: unknown) => a !== b],
  ["gt", (a: unknown, b: unknown) => toNumber(a) > toNumber(b)],
  ["gte", (a: unknown, b: unknown) => toNumber(a) >= toNumber(b)],
  ["lt", (a: unknown, b: unknown) => toNumber(a) < toNumber(b)],
  ["lte", (a: unknown, b: unknown) => toNumber(a) <= toNumber(b)],
  ["and", (...args: unknown[]) => args.every((v) => !isFalsy(v))],
  ["or", (...args: unknown[]) => args.some((v) => !isFalsy(v))],
  ["not", (a: unknown) => isFalsy(a)],
]);

function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  if (typeof value === "boolean") return value ? 1 : 0;
  return NaN;
}

const globalHelpers: Map<string, HelperFunction> = new Map(defaultHelpers);
const globalPartials: Map<string, string> = new Map();
let globalStrict = false;

/**
 * Active/désactive le mode strict global.
 * En mode strict, une variable ou un partial manquant lève une erreur.
 */
export function setStrictMode(strict: boolean): void {
  globalStrict = strict;
}

/**
 * Indique si le mode strict global est activé.
 */
export function isStrictMode(): boolean {
  return globalStrict;
}

/**
 * Enregistre un partial réutilisable via `{{> nom}}`.
 */
export function registerPartial(name: string, template: string): void {
  if (typeof name !== "string" || name.trim().length === 0) {
    throw new Error("Le nom du partial doit être une chaîne non vide.");
  }
  globalPartials.set(name.trim(), template);
}

/**
 * Supprime un partial enregistré. Retourne true s'il existait.
 */
export function unregisterPartial(name: string): boolean {
  return globalPartials.delete(name);
}

/**
 * Enregistre un helper.
 * Le helper reçoit les arguments résolus, et (pour un block helper) un objet
 * options `{ fn, inverse, data }` en dernier paramètre.
 */
export function registerHelper(name: string, fn: HelperFunction): void {
  if (typeof name !== "string" || name.trim().length === 0) {
    throw new Error("Le nom du helper doit être une chaîne non vide.");
  }
  if (typeof fn !== "function") {
    throw new Error("Le helper doit être une fonction.");
  }
  globalHelpers.set(name.trim(), fn);
}

/**
 * Supprime un helper enregistré. Retourne true s'il existait.
 */
export function unregisterHelper(name: string): boolean {
  return globalHelpers.delete(name);
}

/**
 * Réinitialise les helpers et partials globaux (utile pour les tests).
 */
export function resetRegistries(): void {
  globalHelpers.clear();
  for (const [k, v] of defaultHelpers) {
    globalHelpers.set(k, v);
  }
  globalPartials.clear();
  globalStrict = false;
}

/**
 * Compile un template en fonction de rendu réutilisable.
 */
export function compile(template: string): RenderFunction {
  if (typeof template !== "string") {
    throw new Error("Le template doit être une chaîne.");
  }
  const ast = parseTemplate(template);

  return (context: Record<string, unknown> = {}, options?: RenderOptions): string => {
    const strict = options?.strict ?? globalStrict;
    const ctx: EvalContext = {
      stack: [{ value: context, data: {} }],
      strict,
      helpers: globalHelpers,
      partials: globalPartials,
      partialCache: new Map<string, AstNode[]>(),
    };
    return renderNodes(ast, ctx);
  };
}

/**
 * Rend un template avec un contexte donné.
 */
export function render(
  template: string,
  context: Record<string, unknown>,
  options?: RenderOptions,
): string {
  const fn = compile(template);
  return fn(context, options);
}

/** Export par défaut pratique. */
export function renderTemplate(
  templatePath: string,
  context: Record<string, unknown>,
  options?: RenderOptions,
): string {
  const template = readFileSync(templatePath, "utf8");
  return render(template, context, options);
}

export default {
  render,
  renderTemplate,
  compile,
  registerPartial,
  registerHelper,
  unregisterPartial,
  unregisterHelper,
  resetRegistries,
  setStrictMode,
  isStrictMode,
};

