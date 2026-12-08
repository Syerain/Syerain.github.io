#!/usr/bin/env node
// 单独跑内容检查：node scripts/lint-content.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintContent } from '../lib/content-lint.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = lintContent(ROOT);

if (errors.length) {
	console.error('内容检查失败：\n' + errors.map((e) => `  ${e}`).join('\n'));
	process.exit(1);
}
console.log('内容检查通过');
