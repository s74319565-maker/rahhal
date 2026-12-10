// Lists every module the app loads from src/main.js (static imports, transitively).
// Used by the build and by a test that keeps index.html's modulepreload links in sync.
import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

export function moduleGraph(root, entry = 'src/main.js') {
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = readFileSync(join(root, file), 'utf8');
    for (const m of src.matchAll(/^\s*import\s[^'"]*?['"](\.{1,2}\/[^'"]+)['"]/gm)) {
      walk(relative(root, resolve(join(root, dirname(file)), m[1])).split('\\').join('/'));
    }
  };
  walk(entry);
  return [...seen];
}
