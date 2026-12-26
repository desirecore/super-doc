/**
 * Copyright (C) 2021 Tencent.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import glob from 'glob';
import ts from 'typescript';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, relative, resolve } from 'path';

const declarationRoot = resolve('dist/types');
const publicTypesRoot = resolve('types');
const publicDeclarationRoot = resolve(declarationRoot, 'public');
const sourceRoot = resolve('src');

// Map both generated declarations and hand-written source declarations to their published locations.
// Keep the hand-written files in the checkout untouched so repeated builds use the same source.
const generated = glob.sync('dist/types/**/*.d.ts', { ignore: 'dist/types/public/**' }).map((path) => {
  const file = resolve(path);
  return [resolve(sourceRoot, relative(declarationRoot, file)), file];
});
const publicDeclarations = glob.sync('types/*.d.ts').map((path) => {
  const source = resolve(path);
  return [source, resolve(publicDeclarationRoot, relative(publicTypesRoot, source))];
});
const destinations = new Map([...generated, ...publicDeclarations]);
const published = new Set(destinations.values());

function resolveDeclaration(request, directory) {
  const target = resolve(directory, request.replace(/\.js$/, ''));
  for (const candidate of [`${target}.d.ts`, resolve(target, 'index.d.ts')]) {
    if (destinations.has(candidate)) return destinations.get(candidate);
    if (published.has(candidate)) return candidate;
  }
  return undefined;
}

function normalizeDeclarationImports(source, sourceFile, outputFile) {
  const parsed = ts.createSourceFile(outputFile, source, ts.ScriptTarget.Latest, true);
  const edits = [];
  const outputDirectory = dirname(outputFile);

  function update(specifier) {
    if (!specifier || !ts.isStringLiteral(specifier)) return;

    const request = specifier.text;
    let target;
    if (request.startsWith('~types/')) {
      target = resolveDeclaration(request.slice('~types/'.length), publicTypesRoot);
    } else if (request.startsWith('@/')) {
      target = resolveDeclaration(request.slice(2), sourceRoot);
    } else if (/^\.\.?(?:\/|$)/.test(request)) {
      target = resolveDeclaration(request, dirname(sourceFile)) || resolveDeclaration(request, outputDirectory);
    }
    if (!target) return;

    const path = relative(outputDirectory, target.replace(/\.d\.ts$/, '.js')).replace(/\\/g, '/');
    const replacement = path.startsWith('.') ? path : `./${path}`;
    if (replacement !== request) {
      edits.push({ start: specifier.getStart(parsed) + 1, end: specifier.end - 1, replacement });
    }
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) update(node.moduleSpecifier);
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) update(node.argument.literal);
    ts.forEachChild(node, visit);
  }

  visit(parsed);
  for (const { start, end, replacement } of edits.reverse()) {
    source = source.slice(0, start) + replacement + source.slice(end);
  }
  return source;
}

mkdirSync(publicDeclarationRoot, { recursive: true });
for (const [sourceFile, outputFile] of destinations) {
  const isPublicDeclaration = dirname(sourceFile) === publicTypesRoot;
  const source = readFileSync(isPublicDeclaration ? sourceFile : outputFile, 'utf8');
  const updated = normalizeDeclarationImports(source, sourceFile, outputFile);
  writeFileSync(outputFile, updated);
}

const entry = resolve(declarationRoot, 'index.d.ts');
const cherryOptionsExport = 'export type { CherryOptions } from "./public/cherry.js";';
const entryContent = readFileSync(entry, 'utf8');
if (!entryContent.includes(cherryOptionsExport)) {
  writeFileSync(entry, `${cherryOptionsExport}\n${entryContent}`);
}

// Standalone addons are built as UMD and ESM files. Reuse the editor's declaration
// for each addon so its base class has the same declaration identity as customSyntax.
for (const file of glob.sync('addons/**/*-plugin.d.ts', { cwd: declarationRoot })) {
  const output = resolve('dist', file);
  const path = relative(dirname(output), resolve(declarationRoot, file))
    .replace(/\\/g, '/')
    .replace(/\.d\.ts$/, '.js');
  const shim = `export { default } from "${path}";\n`;
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, shim);
  writeFileSync(output.replace(/\.d\.ts$/, '.esm.d.ts'), shim);
}
