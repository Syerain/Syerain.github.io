// 内容检查：把 slug/文件名/日期/摘要/反斜杠这几类踩过的坑变成构建期硬约束。
import fs from 'node:fs';
import path from 'node:path';
import { splitFrontMatter } from './markdown.mjs';

const EXCERPT_MAX = 160;

/**
 * @param {string} root 仓库根目录
 * @returns {string[]} 错误列表（空数组表示通过）
 */
export function lintContent(root) {
	const errors = [];
	let site = {};
	try {
		site = JSON.parse(fs.readFileSync(path.join(root, 'content/site.json'), 'utf8'));
	} catch {
		errors.push('content/site.json 不存在或不是合法 JSON');
	}
	const catSlugs = new Set((site.categories || []).map((c) => c.slug));

	const checkDir = (relDir, kind) => {
		const dir = path.join(root, relDir);
		let names = [];
		try {
			names = fs.readdirSync(dir).filter((n) => n.endsWith('.md'));
		} catch {
			return;
		}
		for (const name of names) {
			const raw = fs.readFileSync(path.join(dir, name), 'utf8');
			const { data, body } = splitFrontMatter(raw);
			const base = name.replace(/\.md$/, '');
			const at = `${relDir}/${name}`;

			if (String(data.slug || '') !== base) {
				errors.push(`${at}: slug 应等于文件名（${base}）`);
			}

			if (kind === 'post') {
				const date = String(data.date || '').slice(0, 10);
				if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
					errors.push(`${at}: date 缺失或格式不是 YYYY-MM-DD`);
				} else if (!base.startsWith(date)) {
					errors.push(`${at}: 文件名应以日期 ${date} 开头`);
				}
				if (!catSlugs.has(String(data.category || ''))) {
					errors.push(`${at}: category "${data.category}" 不在 site.json 的分类表里`);
				}
				const excerpt = String(data.excerpt || '').trim();
				if (!excerpt) {
					errors.push(`${at}: 缺少 excerpt`);
				} else {
					if ([...excerpt].length > EXCERPT_MAX) {
						errors.push(`${at}: excerpt 超过 ${EXCERPT_MAX} 字`);
					}
					// 半句话截断的典型结尾（中文逗号不算，诗句里常见）
					if (/[：:；;,]$/.test(excerpt)) {
						errors.push(`${at}: excerpt 像被截断（以 "${excerpt.slice(-1)}" 结尾）`);
					}
				}
				if (data.cover) {
					const cover = path.join(root, 'content/covers', String(data.cover));
					if (!fs.existsSync(cover)) errors.push(`${at}: cover "${data.cover}" 不存在`);
				}
			}

			// 正文里的反斜杠：跳过围栏代码块与行内代码，其余一律视为排版错误
			let inFence = false;
			body.split('\n').forEach((line, i) => {
				if (/^\s*```/.test(line)) {
					inFence = !inFence;
					return;
				}
				if (inFence) return;
				if (line.replace(/`[^`]*`/g, '').includes('\\')) {
					errors.push(`${at}:${i + 1}: 正文含反斜杠，条目间隔请用 ⋯`);
				}
			});
		}
	};

	checkDir('content/posts', 'post');
	checkDir('content/pages', 'page');
	return errors;
}
