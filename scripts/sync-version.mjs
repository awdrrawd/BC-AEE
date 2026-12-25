import {readFile, writeFile} from 'node:fs/promises';

const packageJsonPath = new URL('../package.json', import.meta.url);
// loader.user.js has an independent version and is bumped manually only when
// the loader mechanism itself changes.
const readmePaths = ['../README.md', '../README.en.md'].map(path => new URL(path, import.meta.url));

const packageJson = JSON.parse(await readFile(packageJsonPath, 'utf8'));
const version = packageJson.version;

if (typeof version !== 'string' || !version) {
  throw new Error('package.json version must be a non-empty string');
}

async function replaceInFile(path, replacements) {
  const original = await readFile(path, 'utf8');
  let updated = original;

  for (const [pattern, replacement] of replacements) {
    if (!pattern.test(updated)) {
      throw new Error(`Pattern ${pattern} did not match ${path.pathname}`);
    }
    updated = updated.replace(pattern, replacement);
  }

  if (updated !== original) {
    await writeFile(path, updated);
  }
}

for (const readmePath of readmePaths) {
  await replaceInFile(readmePath, [
    [/version-.+?-purple\.svg/g, `version-${version}-purple.svg`],
  ]);
}
