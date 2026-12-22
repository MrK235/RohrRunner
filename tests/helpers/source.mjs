// Quelltext für Tests, die einzelne Funktionen aus src/ isoliert ausführen oder Muster prüfen.
// Die Ausgabe hängt nicht von Einrückung und Zeilenumbrüchen ab: Jede Anweisung der obersten
// Ebene steht auf einer eigenen, um zwei Leerzeichen eingerückten Zeile ohne überflüssigen Leerraum.
import { readFileSync } from 'node:fs';
import { tokenizer, parse } from 'acorn';

const options = { ecmaVersion: 'latest', sourceType: 'script' };
const word = /[\p{ID_Continue}$]/u;

export function compact(source) {
  const program = parse(source, options);
  const first = program.body[0];
  const callee = first?.type === 'ExpressionStatement' && first.expression.type === 'CallExpression' ? first.expression.callee : null;
  const body = program.body.length === 1 && callee?.body ? callee.body.body : program.body;
  const statementStarts = new Set(body.map(statement => statement.start));
  let output = '', last = '', inTemplate = false;
  for (const token of tokenizer(source, options)) {
    const text = source.slice(token.start, token.end);
    const template = ['template', '${', '`'].includes(token.type.label);
    if (!text) continue;
    if (statementStarts.has(token.start)) output += '\n  ';
    else if (template || inTemplate) ;
    else if (text === '}' && last === ';') output = output.slice(0, -1);
    else if (word.test(last.at(-1) || '') && word.test(text[0]) || last.at(-1) === text[0] && '+-'.includes(text[0])) output += ' ';
    output += text;
    last = text;
    inTemplate = template;
  }
  return output + '\n';
}

export const compactSource = path => compact(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
