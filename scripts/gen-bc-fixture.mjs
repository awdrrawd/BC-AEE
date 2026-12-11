#!/usr/bin/env node
// Regenerates scripts/fixtures/bc-item-runtime.js: the Bondage Club functions that serialize, compress, validate
// and restore item properties, copied unchanged from a BC source tree so the VM tests run the real game code.
//
//   node scripts/gen-bc-fixture.mjs --bc-dir <BC source>            rewrite the fixture
//   node scripts/gen-bc-fixture.mjs --bc-dir <BC source> --check    only compare (exit 1 = fixture differs from BC)
//
// Nothing is hand-edited: functions are cut out by name with acorn, so the text between two markers is exactly
// the BC source. Each section records the SHA256 of the whole source file (informational) and of the excerpt
// (what --check and check-bc-compat.mjs compare). After a BC upgrade: rerun, read the diff, run `npm test`.
// Exit codes: 0 = written / in sync, 1 = fixture differs from BC, 2 = usage or parse problem.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parse} from 'acorn';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const DEFAULT_FIXTURE = path.join(ROOT, 'scripts', 'fixtures', 'bc-item-runtime.js');

// PropertyData entries the tests need (AEE reads/writes these natively). `PropertyDataEntry.copyFrom("X", ...)`
// sources are pulled in automatically, so the list only names what the tests touch.
export const PROPERTY_ENTRIES = [
  'Effect', 'Opacity', 'TypeRecord', 'LockedBy', 'LockMemberNumber', 'LockMemberName', 'LockMessage', 'RemoveTimer', 'ShowTimer',
  'RemoveItem', 'OverrideHeight', 'Text', 'Rotation', 'ScaleX', 'ScaleY', 'TranslationX', 'TranslationY',
  'LayerRotation', 'LayerScaleX', 'LayerScaleY', 'LayerTranslationX', 'LayerTranslationY',
];

// Order matters: later sections may use earlier ones when the fixture runs, and `let`/`const` cannot be hoisted.
export const SECTIONS = [
  {file: 'Common.js', names: [
    'CommonAssign', 'CommonMax', 'CommonMin', 'CommonObjectFlip', 'CommonFromEntries', 'CommonFilterMap',
    'CommonArraysEqual', 'CommonKeys', 'CommonEntries', 'CommonIsObject', 'CommonIsArray', 'CommonCloneDeep',
    'CommonArrayConcatDedupe', 'CommonPick', 'CommonCapitalize', 'CommonCallFunctionByNameWarn',
  ]},
  {file: 'Property.js', names: ['PropertyAssign', 'PropertyDataEntry', '_PropertyDataArraysDefaults'],
    propertyData: PROPERTY_ENTRIES},
  {file: 'Item.js', names: [
    'AppearanceItem', 'ItemPropertiesDummy', 'ItemPropertiesGetBundleProperties', 'ItemPropertiesCompress',
    'ItemPropertiesUnion', 'ItemPropertiesValidationStatus', 'ItemPropertiesValidate',
    'ItemPropertiesMergeValidationOutputs', 'ItemPropertiesDecompress',
  ]},
  {file: 'ExtendedItem.js', names: [
    'ExtendedArchetype', 'ExtendedItemInitPropertyIgnore', 'ExtendedItemGatherOptions', 'ExtendedItemCreateCallback',
    'ExtendedItemCreateCallbacks', 'ExtendedItemParseScriptHooks', 'ExtendedItemInit',
  ]},
  {file: 'Validation.js', names: ['ValidationSanitizeProperties']},
  {file: 'Server.js', names: ['ServerBundledItemToAppearanceItem', 'ServerBundledItemFromAppearanceItem']},
  {file: 'NoArch.js', names: ['NoArch']},
];

const sha256 = text => createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex');

function bcBase(bcDir) {
  const base = fs.existsSync(path.join(bcDir, 'Scripts')) ? bcDir : path.join(bcDir, 'BondageClub');
  if (!fs.existsSync(path.join(base, 'Scripts'))) throw new Error(`No Scripts/ found under ${bcDir}`);
  return base;
}

function declarationsOf(program) {
  const byName = new Map();
  for (const node of program.body) {
    if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') byName.set(node.id.name, node);
    else if (node.type === 'VariableDeclaration') {
      for (const declaration of node.declarations) if (declaration.id.type === 'Identifier') byName.set(declaration.id.name, node);
    }
  }
  return byName;
}

/** `var PropertyData = {...}` entries as {name -> source text of "Name: new PropertyDataEntry(...)"}. */
function propertyDataEntries(text, node) {
  const object = node.declarations[0].init;
  if (object?.type !== 'ObjectExpression') throw new Error('PropertyData is no longer an object literal');
  return new Map(object.properties.filter(p => p.key).map(p => [p.key.name ?? p.key.value, text.slice(p.start, p.end)]));
}

function withDependencies(wanted, entries) {
  const result = [];
  const seen = new Set();
  const visit = name => {
    if (seen.has(name)) return;
    seen.add(name);
    const source = entries.get(name);
    if (source === undefined) throw new Error(`PropertyData has no entry '${name}'`);
    // copyFrom("Source", ...) builds on another entry, which therefore has to exist first.
    const parent = /PropertyDataEntry\.copyFrom\(\s*["'](\w+)["']/.exec(source)?.[1];
    if (parent) visit(parent);
    result.push([name, source]);
  };
  wanted.forEach(visit);
  return result;
}

export function buildFixture(bcDir) {
  const base = bcBase(bcDir);
  const gameText = fs.readFileSync(path.join(base, 'Scripts/Game.js'), 'utf8');
  const gameVersion = /var\s+GameVersion\s*=\s*["']([^"']+)["']/.exec(gameText)?.[1] ?? 'unknown';
  const sections = [];
  for (const spec of SECTIONS) {
    const text = fs.readFileSync(path.join(base, 'Scripts', spec.file), 'utf8').replaceAll('\r\n', '\n');
    let program;
    try {
      program = parse(text, {ecmaVersion: 'latest', sourceType: 'script', locations: false});
    } catch (error) {
      throw new Error(`Cannot parse ${spec.file}: ${error.message}`);
    }
    const declarations = declarationsOf(program);
    const parts = [];
    for (const name of spec.names) {
      const node = declarations.get(name);
      if (!node) throw new Error(`${spec.file}: '${name}' is no longer a top-level declaration`);
      parts.push(text.slice(node.start, node.end));
    }
    if (spec.propertyData) {
      const node = declarations.get('PropertyData');
      if (!node) throw new Error(`${spec.file}: 'PropertyData' is gone`);
      const entries = withDependencies(spec.propertyData, propertyDataEntries(text, node));
      // Mirrors the BC declaration, restricted to the entries above.
      parts.push(`var PropertyData = {\n${entries.map(([, source]) => `\t${source},`).join('\n')}\n};`);
    }
    // The only edit made to BC code: lint directives are dropped (they name rules this project's ESLint lacks).
    const excerpt = parts.join('\n\n').replace(/^[ \t]*\/\/ eslint-[^\n]*\n/gm, '').replace(/[ \t]*\/\/ eslint-[^\n]*$/gm, '');
    sections.push({file: spec.file, fileHash: sha256(text), excerptHash: sha256(excerpt), excerpt});
  }
  return {gameVersion, sections};
}

function gitCommit(directory) {
  try {
    return execFileSync('git', ['-C', directory, 'rev-parse', 'HEAD'], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();
  } catch {
    return /[0-9a-f]{40}/.exec(path.basename(directory))?.[0];
  }
}

export function renderFixture({gameVersion, sections}, commit) {
  const header = [
    `// Function excerpts from the Bondage Club ${gameVersion} source${commit ? ` (commit ${commit})` : ''}.`,
    '// GENERATED by scripts/gen-bc-fixture.mjs - do not edit; rerun the script after a BC upgrade.',
    '// Executable code is cut out unchanged by name (PropertyData is limited to the entries AEE touches); only eslint directive comments are removed.',
    '// Source: https://gitgud.io/BondageProjects/Bondage-College (Scripts/*).',
    '// Executed in a VM by test-free-draw-property-roundtrip.mjs; UI/asset registries are stubbed there.',
    '',
  ];
  const body = sections.map(({file, fileHash, excerptHash, excerpt}) =>
    `// ${file} SHA256 ${fileHash}\n// ${file} excerpt SHA256 ${excerptHash}\n${excerpt}\n`);
  return `${[...header, ...body].join('\n')}`;
}

/** Excerpt hashes recorded in a fixture file, by source file name. */
export function readFixtureHashes(text) {
  return Object.fromEntries([...text.matchAll(/^\/\/ (\S+\.js) excerpt SHA256 ([0-9a-f]{64})$/gm)].map(m => [m[1], m[2]]));
}

/** The fixture's sections as written: {file, recorded excerpt hash, hash of the excerpt text actually in the file}. */
export function parseFixtureSections(text) {
  const pattern = /^\/\/ (\S+\.js) SHA256 [0-9a-f]{64}\n\/\/ \1 excerpt SHA256 ([0-9a-f]{64})\n/gm;
  const heads = [...text.matchAll(pattern)];
  return heads.map((head, index) => {
    const end = index + 1 < heads.length ? heads[index + 1].index : text.length;
    const excerpt = text.slice(head.index + head[0].length, end).replace(/\n+$/, '');
    return {file: head[1], recorded: head[2], actual: sha256(excerpt)};
  });
}

export const FIXTURE_GAME_VERSION = text => /^\/\/ Function excerpts from the Bondage Club (\S+) source/m.exec(text)?.[1];

/** Source files whose excerpt differs from the committed fixture (empty = in sync). */
export function fixtureDrift(bcDir, fixturePath = DEFAULT_FIXTURE) {
  if (!fs.existsSync(fixturePath)) return {missing: true, stale: [], gameVersion: undefined};
  const text = fs.readFileSync(fixturePath, 'utf8');
  const recorded = readFixtureHashes(text);
  const current = buildFixture(bcDir);
  const stale = current.sections.filter(section => recorded[section.file] !== section.excerptHash).map(section => section.file);
  return {missing: false, stale, gameVersion: FIXTURE_GAME_VERSION(text), bcGameVersion: current.gameVersion};
}

function parseArguments(argv) {
  const options = {bcDir: process.env.BC_DIR, out: DEFAULT_FIXTURE, check: false};
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (flag === '--bc-dir') options.bcDir = argv[++index];
    else if (flag === '--out') options.out = path.resolve(argv[++index]);
    else if (flag === '--check') options.check = true;
    else throw new Error(`Unknown argument ${flag}`);
  }
  if (!options.bcDir) throw new Error('Pass --bc-dir <path to the BC source> or set BC_DIR.');
  options.bcDir = path.resolve(options.bcDir);
  return options;
}

export function main(argv) {
  let options;
  try {
    options = parseArguments(argv);
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  try {
    if (options.check) {
      const drift = fixtureDrift(options.bcDir, options.out);
      if (drift.missing) { console.error(`No fixture at ${options.out}; create it by running without --check.`); return 2; }
      if (!drift.stale.length) { console.log(`Fixture matches BC ${drift.bcGameVersion}.`); return 0; }
      console.log(`Fixture (${drift.gameVersion}) differs from BC ${drift.bcGameVersion} in: ${drift.stale.join(', ')}. Regenerate it and review the diff.`);
      return 1;
    }
    const fixture = buildFixture(options.bcDir);
    fs.mkdirSync(path.dirname(options.out), {recursive: true});
    fs.writeFileSync(options.out, renderFixture(fixture, gitCommit(options.bcDir)));
    console.log(`Wrote ${path.relative(ROOT, options.out)} from BC ${fixture.gameVersion}: ${fixture.sections.length} sections.`);
    return 0;
  } catch (error) {
    console.error(error.message);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
