/**
 * JS/TS/JSX scanning with the TypeScript compiler API (parser only).
 *
 * TypeScript is resolved from the skill's own scripts/node_modules first, then
 * from the target app, then from wherever Node finds it.
 */
import { createRequire } from 'node:module';
import path from 'node:path';

let ts;
export function loadTypeScript(targetDir) {
  if (ts) return ts;
  const candidates = [
    path.join(import.meta.dirname, '..', 'package.json'),
    path.join(targetDir, 'package.json'),
    import.meta.filename,
  ];
  for (const from of candidates) {
    try {
      ts = createRequire(from)('typescript');
      return ts;
    } catch {
      // next
    }
  }
  throw new Error(
    `typescript not found. Run: npm install --prefix ${path.join(import.meta.dirname, '..')}`
  );
}

const TEST_FILE = /(\.(test|spec)\.[cm]?[jt]sx?$)|(^|\/)__tests__\//;
export const isTestFile = (file) => TEST_FILE.test(file);

function scriptKind(file) {
  const ext = path.extname(file);
  return (
    {
      '.tsx': ts.ScriptKind.TSX,
      '.ts': ts.ScriptKind.TS,
      '.jsx': ts.ScriptKind.JSX,
    }[ext] ?? ts.ScriptKind.JSX // .js may contain JSX
  );
}

/**
 * @returns {{
 *   imports: {source, imported, local, line}[],
 *   elements: {tag, local, member, line, attrs, childrenText, selfClosing}[],
 *   calls: {callee, arg, line}[],   // f('string', …) with an identifier callee
 *   tests: {name, line, text, jsx: string[]}[],
 * }}
 */
export function scanJs(file, code) {
  const sf = ts.createSourceFile(
    file,
    code,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(file)
  );
  const lineOf = (node) =>
    sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const imports = [];
  const elements = [];
  const tests = [];
  const calls = [];

  function staticOf(expr) {
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr))
      return { literal: expr.text };
    if (ts.isNumericLiteral(expr)) return { literal: Number(expr.text) };
    if (expr.kind === ts.SyntaxKind.TrueKeyword) return { literal: true };
    if (expr.kind === ts.SyntaxKind.FalseKeyword) return { literal: false };
    return { dynamic: true };
  }

  function attrsOf(attributes) {
    const out = [];
    for (const a of attributes.properties) {
      if (!ts.isJsxAttribute(a)) continue;
      const name = a.name.getText(sf);
      let value = null;
      let identifier = null;
      let entries = null;
      // Static value, the same shape the skill's transforms use (v12-utils
      // staticValue): { bare, literal } | { literal } | { dynamic }.
      let stat = { bare: true, literal: true };
      if (a.initializer) {
        stat = { dynamic: true };
        if (ts.isStringLiteral(a.initializer)) {
          value = a.initializer.text;
          stat = { literal: value };
        } else if (
          ts.isJsxExpression(a.initializer) &&
          a.initializer.expression
        ) {
          const expr = a.initializer.expression;
          value = expr.getText(sf);
          if (ts.isIdentifier(expr)) identifier = expr.text;
          // Object literal entries: { key, line, static } ({ dynamic } for spreads/computed keys).
          if (ts.isObjectLiteralExpression(expr))
            entries = expr.properties.map((p) =>
              ts.isPropertyAssignment(p) &&
              (ts.isStringLiteral(p.name) || ts.isIdentifier(p.name))
                ? {
                    key: p.name.text,
                    line: lineOf(p),
                    static: staticOf(p.initializer),
                  }
                : { key: null, line: lineOf(p), static: { dynamic: true } }
            );
          else if (ts.isPropertyAccessExpression(expr))
            identifier = expr.name.text;
          if (
            ts.isStringLiteral(expr) ||
            ts.isNoSubstitutionTemplateLiteral(expr)
          )
            stat = { literal: expr.text };
          else if (ts.isNumericLiteral(expr))
            stat = { literal: Number(expr.text) };
          else if (expr.kind === ts.SyntaxKind.TrueKeyword)
            stat = { literal: true };
          else if (expr.kind === ts.SyntaxKind.FalseKeyword)
            stat = { literal: false };
        }
      }
      out.push({
        name,
        line: lineOf(a),
        value,
        identifier,
        entries,
        static: stat,
        jsx:
          !!a.initializer &&
          ts.isJsxExpression(a.initializer) &&
          !!a.initializer.expression &&
          (ts.isJsxElement(a.initializer.expression) ||
            ts.isJsxSelfClosingElement(a.initializer.expression) ||
            ts.isJsxFragment(a.initializer.expression)),
      });
    }
    return out;
  }

  function element(node, opening, childrenText, selfClosing) {
    const tag = opening.tagName.getText(sf);
    const [local, ...rest] = tag.split('.');
    elements.push({
      tag,
      local,
      member: rest.join('.') || null,
      line: lineOf(node),
      attrs: attrsOf(opening.attributes),
      childrenText,
      selfClosing,
    });
  }

  function testName(call) {
    const callee = call.expression;
    const base = ts.isPropertyAccessExpression(callee)
      ? callee.expression.getText(sf)
      : callee.getText(sf);
    if (!['it', 'test'].includes(base)) return null;
    const [first] = call.arguments;
    return first && ts.isStringLiteralLike(first) ? first.text : null;
  }

  function visit(node) {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const source = node.moduleSpecifier.text;
      const clause = node.importClause;
      const line = lineOf(node);
      if (!clause) imports.push({ source, imported: null, local: null, line });
      else {
        if (clause.name)
          imports.push({
            source,
            imported: 'default',
            local: clause.name.text,
            line,
          });
        const b = clause.namedBindings;
        if (b && ts.isNamespaceImport(b))
          imports.push({ source, imported: '*', local: b.name.text, line });
        if (b && ts.isNamedImports(b))
          for (const s of b.elements)
            imports.push({
              source,
              imported: (s.propertyName ?? s.name).text,
              local: s.name.text,
              line: lineOf(s),
            });
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'require' &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      imports.push({
        source: node.arguments[0].text,
        imported: null,
        local: null,
        line: lineOf(node),
      });
    } else if (ts.isJsxElement(node)) {
      const children = node.children
        .map((c) => c.getText(sf))
        .join('')
        .trim();
      element(node, node.openingElement, children, false);
    } else if (ts.isJsxSelfClosingElement(node)) {
      element(node, node, '', true);
    } else if (ts.isCallExpression(node)) {
      const [first] = node.arguments;
      if (
        ts.isIdentifier(node.expression) &&
        first &&
        ts.isStringLiteral(first)
      )
        calls.push({
          callee: node.expression.text,
          arg: first.text,
          line: lineOf(node),
        });
      const name = testName(node);
      if (name) {
        const jsx = new Set();
        const walk = (n) => {
          if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n))
            jsx.add(n.tagName.getText(sf).split('.')[0]);
          ts.forEachChild(n, walk);
        };
        walk(node);
        tests.push({
          name,
          line: lineOf(node),
          text: node.getText(sf),
          jsx: [...jsx],
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return { imports, elements, calls, tests };
}
