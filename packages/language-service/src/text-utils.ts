import type { Position } from 'vscode-languageserver-types';

// ─── Public API ───────────────────────────────────────────────────────────────

export function escapeRegex(value: string): string {
  return value.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
}

export function getWordAt(text: string, position: Position): string {
  const lines = text.split('\n');
  const line = lines[position.line] ?? '';
  const character = position.character;
  const pattern = /[-\w]/;
  let start = character;
  while (start > 0 && pattern.test(line[start - 1])) {
    start--;
  }
  let end = character;
  while (end < line.length && pattern.test(line[end])) {
    end++;
  }
  return line.slice(start, end);
}

export function lineUpTo(text: string, position: Position): string {
  const lines = text.split('\n');
  return (lines[position.line] ?? '').slice(0, position.character);
}
