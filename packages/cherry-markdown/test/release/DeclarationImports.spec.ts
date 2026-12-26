import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Published declaration paths', () => {
  it('resolves aliases, nested imports and hand-written types without modifying source types', () => {
    const directory = mkdtempSync(join(tmpdir(), 'superdoc-types-'));
    const script = resolve(__dirname, '../../build/replacePaths.js');
    const write = (file: string, content: string) => {
      const path = join(directory, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    };
    const read = (file: string) => readFileSync(join(directory, file), 'utf8');

    try {
      write('dist/types/index.d.ts', 'export * from "./core/nested";\n');
      write('dist/types/core/Base.d.ts', 'export declare class Base {}\n');
      write('dist/types/addons/advance/example-plugin.d.ts', 'export { Base as default } from "../../core/Base";\n');
      write(
        'dist/types/core/nested.d.ts',
        'import { Base } from "@/core/Base";\n' +
          'export type Options = import("~types/cherry").CherryOptions;\n' +
          'export type External = import("codemirror").Editor;\n' +
          'export { Base };\n',
      );
      const publicSource = 'import { Base } from "../src/core/Base.js";\nexport type CherryOptions = Base;\n';
      write('types/cherry.d.ts', publicSource);

      execFileSync(process.execPath, [script], { cwd: directory });

      expect(read('types/cherry.d.ts')).toBe(publicSource);
      expect(read('dist/types/public/cherry.d.ts')).toContain('from "../core/Base.js"');
      expect(read('dist/types/index.d.ts')).toContain('export type { CherryOptions } from "./public/cherry.js";');
      expect(read('dist/types/index.d.ts')).toContain('from "./core/nested.js"');
      const nested = read('dist/types/core/nested.d.ts');
      expect(nested).toContain('from "./Base.js"');
      expect(nested).toContain('import("../public/cherry.js")');
      expect(nested).toContain('import("codemirror")');
      expect(read('dist/addons/advance/example-plugin.d.ts')).toBe(
        'export { default } from "../../types/addons/advance/example-plugin.js";\n',
      );
      expect(read('dist/addons/advance/example-plugin.esm.d.ts')).toBe(read('dist/addons/advance/example-plugin.d.ts'));

      execFileSync(process.execPath, [script], { cwd: directory });
      expect(read('dist/types/core/nested.d.ts')).toBe(nested);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
