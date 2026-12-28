/**
 * The source imports its neighbours with the .ts extension, because that is what
 * Node's own TypeScript support needs to run it. Declaration files keep those
 * specifiers, and a TypeScript consumer cannot resolve "./policy.ts" from a
 * package that ships only .js and .d.ts. Rewrite the specifiers after the build.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const dir = new URL('../dist/', import.meta.url);
let changed = 0;

for (const name of readdirSync(dir)) {
  if (!name.endsWith('.d.ts')) continue;
  const file = new URL(name, dir);
  const before = readFileSync(file, 'utf8');
  const after = before.replace(/(from\s+['"])(\.\.?\/[^'"]+)\.ts(['"])/g, '$1$2.js$3');
  if (after !== before) {
    writeFileSync(file, after);
    changed += 1;
  }
}

console.log(`dts: rewrote .ts specifiers in ${changed} declaration file(s)`);
