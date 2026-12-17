import ts from 'typescript';

const namePattern = /^[A-Za-z_][A-Za-z0-9_]*$/;
const viteBuiltins = new Set(['MODE', 'DEV', 'PROD', 'BASE_URL', 'SSR']);

export function templateNames(text: string): Set<string> {
  const keys = new Set<string>();
  let quote = '';
  for (const line of text.split(/\r?\n/)) {
    const assignment = quote ? null : /^\s*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*(.*)$/.exec(line);
    if (!quote && !assignment) continue;
    const value = assignment ? assignment[2] : line;
    let start = 0;
    if (assignment) {
      keys.add(assignment[1]);
      if (!['"', "'", '\x60'].includes(value[0])) continue;
      quote = value[0];
      start = 1;
    }
    for (let i = start; i < value.length; i++) {
      if (value[i] === '\\' && quote === '"') i++;
      else if (value[i] === quote) { quote = ''; break; }
    }
  }
  return keys;
}

export function sourceNames(filename: string, text: string) {
  const kind = /\.tsx$/i.test(filename) ? ts.ScriptKind.TSX : /\.ts$/i.test(filename) ? ts.ScriptKind.TS
    : /\.jsx$/i.test(filename) ? ts.ScriptKind.JSX : ts.ScriptKind.JS;
  const source = ts.createSourceFile('project', text, ts.ScriptTarget.Latest, false, kind);
  const names = new Set<string>();
  const builtins = new Set<string>();

  function access(node: ts.Node): { base: ts.Expression; key: string } | undefined {
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name)) {
      return { base: node.expression, key: node.name.text };
    }
    if (ts.isElementAccessExpression(node) && node.argumentExpression
        && (ts.isStringLiteral(node.argumentExpression) || ts.isNoSubstitutionTemplateLiteral(node.argumentExpression))) {
      return { base: node.expression, key: node.argumentExpression.text };
    }
  }
  const nodes: ts.Node[] = [source];
  while (nodes.length) {
    const node = nodes.pop()!;
    const ref = access(node);
    if (ref && namePattern.test(ref.key)) {
      const env = access(ref.base);
      if (env?.key === 'env') {
        if (ts.isMetaProperty(env.base) && env.base.keywordToken === ts.SyntaxKind.ImportKeyword && env.base.name.text === 'meta') {
          (viteBuiltins.has(ref.key) ? builtins : names).add(ref.key);
        } else if (ts.isIdentifier(env.base) && env.base.text === 'process') {
          names.add(ref.key);
        }
      }
    }
    ts.forEachChild(node, child => { nodes.push(child); });
  }
  return { names, builtins };
}
