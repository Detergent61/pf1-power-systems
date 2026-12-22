import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
// Extract exact shipped sources for integration tests; .references is not packaged.
const system = process.argv[2] ?? `${process.env.LOCALAPPDATA}/FoundryVTT/Data/systems/pf1`;
const manifest = JSON.parse(readFileSync(path.join(system, 'system.json'), 'utf8'));
if (!manifest.version.startsWith('12.')) throw new Error('Select an installed PF1 v12 system.');
const map = JSON.parse(readFileSync(path.join(system, 'pf1.mjs.map'), 'utf8'));
const destination = '.references/pf1-v12';
for (let index = 0; index < map.sources.length; index++) {
  const source = map.sources[index].replace(/^.*?module\//, 'module/');
  if (!source.startsWith('module/') || !map.sourcesContent[index]) continue;
  const target = path.resolve(destination, source);
  if (!target.startsWith(path.resolve(destination) + path.sep)) throw new Error('Source path escapes reference directory.');
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, map.sourcesContent[index]);
}
writeFileSync(path.join(destination, 'version.json'), JSON.stringify({ version: manifest.version }, null, 2));
console.log(`Prepared PF1 ${manifest.version} integration references.`);
