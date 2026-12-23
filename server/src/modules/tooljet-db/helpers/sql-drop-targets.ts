export interface SqlDropTarget {
  schema?: string;
  name: string;
}

function skipBlockComment(sql: string, start: number): number {
  const delimiters = /\/\*|\*\//g;
  delimiters.lastIndex = start;
  let depth = 1;
  let match: RegExpExecArray;
  while ((match = delimiters.exec(sql))) {
    depth += match[0] === '/*' ? 1 : -1;
    if (!depth) return delimiters.lastIndex;
  }
  return sql.length;
}

// An E'' string goes on, still in escape mode, in a quote on a following line.
const escapeBody = /(?:\\[\s\S]|''|[^'\\])*/.source;
const continuation = /(?:[ \t\f\v]|--[^\r\n]*)*[\r\n](?:[ \t\n\r\f\v]|--[^\r\n]*[\r\n])*/.source;
const sqlTokens = [
  /--[^\r\n]*/.source,
  /\/\*/.source,
  /"(?:[^"]|"")*"/.source,
  `(?<![\\w$\\u0080-\\uffff])[eE]'${escapeBody}'(?:${continuation}'${escapeBody}')*`,
  /'(?:''|[^'])*'/.source,
  /(?<![\w$\u0080-\uffff])(\$(?:[a-zA-Z_\u0080-\uffff][\w\u0080-\uffff]*)?\$)[\s\S]*?\1/.source,
].join('|');

export function stripSqlCommentsAndStrings(sql: string): string {
  const tokens = new RegExp(sqlTokens, 'g');
  let result = '';
  let end = 0;
  let match: RegExpExecArray;
  while ((match = tokens.exec(sql))) {
    result += sql.slice(end, match.index);
    if (match[0] === '/*') tokens.lastIndex = skipBlockComment(sql, tokens.lastIndex);
    result += match[0].startsWith('"') ? match[0] : ' ';
    end = tokens.lastIndex;
  }
  return result + sql.slice(end);
}

const identifier = /^(?:"(?:[^"]|"")*"|\{\{[\w.-]+\}\}|[a-zA-Z_\u0080-\uffff][\w$\u0080-\uffff]*)$/;

function identifierName(token: string): string {
  if (token.startsWith('"')) return token.slice(1, -1).replace(/""/g, '"');
  return token.startsWith('{{') ? token : token.toLowerCase();
}

export function findSqlDropTargets(sql: string): SqlDropTarget[] {
  const tokens =
    stripSqlCommentsAndStrings(sql).match(
      /"(?:[^"]|"")*"|\{\{[\w.-]+\}\}|[a-zA-Z_\u0080-\uffff][\w$\u0080-\uffff]*|[^\s]/g
    ) || [];
  const targets: SqlDropTarget[] = [];
  for (let index = 0; index < tokens.length; index++) {
    if (index !== 0 && tokens[index - 1] !== ';') continue;
    if (tokens[index].toUpperCase() !== 'DROP' || tokens[index + 1]?.toUpperCase() !== 'TABLE') continue;
    index += 2;
    if (tokens[index]?.toUpperCase() === 'IF' && tokens[index + 1]?.toUpperCase() === 'EXISTS') index += 2;

    while (identifier.test(tokens[index] || '')) {
      const first = identifierName(tokens[index++]);
      if (tokens[index] === '.' && identifier.test(tokens[index + 1] || '')) {
        targets.push({ schema: first, name: identifierName(tokens[index + 1]) });
        index += 2;
      } else {
        targets.push({ schema: undefined, name: first });
      }
      if (tokens[index] !== ',') break;
      index++;
    }
    index--;
  }
  return targets;
}
