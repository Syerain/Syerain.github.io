#!/usr/bin/env node
// Playwright 截图 + 回归：页面从 sitemap 取，控制台报错/资源 404 会以退出码 1 结束。
// 用法：node scripts/shots.mjs [baseUrl]
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const base = (process.argv[2] || 'http://127.0.0.1:4321/').replace(/\/$/, '');
const OUT = 'docs/shots';

const launch = async () => {
	for (const channel of ['msedge', 'chrome', undefined]) {
		try {
			return await chromium.launch(channel ? { channel } : {});
		} catch (e) {
			console.log(`launch ${channel || 'bundled'} 失败：${e.message.split('\n')[0]}`);
		}
	}
	throw new Error('无法启动任何浏览器');
};

const sitemap = await (await fetch(base + '/sitemap.xml')).text();
// sitemap 是线上绝对地址，换成当前 base（支持 /repo 子路径预览）
const basePath = new URL(base).pathname.replace(/\/$/, '');
const localize = (u) => {
	const p = new URL(u).pathname;
	const rel = basePath && p.startsWith(basePath) ? p.slice(basePath.length) : p;
	return base + rel;
};
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => localize(m[1]));
const pick = (re, fallback) => locs.find((u) => re.test(u)) || fallback;

// 搜索截图用一个真实存在的词
const indexJs = await (await fetch(base + '/assets/js/search-index.js')).text();
let indexData = [];
try {
	indexData = JSON.parse(indexJs.replace(/^window\.TT3_INDEX=/, '').replace(/;\s*$/, ''));
} catch {}
const keyword = String(indexData[0]?.title || '今日').slice(0, 4);

const shots = [
	{ name: 'home', url: base + '/', full: true },
	{ name: 'post', url: pick(/\/\d{4}-\d{2}-\d{2}-/, base + '/'), full: true },
	{ name: 'archive', url: pick(/\/category\//, base + '/'), full: true },
	{ name: 'page', url: base + '/about/', full: true },
	{ name: 'search', url: base + '/search/?s=' + encodeURIComponent(keyword), full: true },
	{ name: '404', url: base + '/nope/', full: true },
];

await fs.mkdir(OUT, { recursive: true });
const browser = await launch();
const problems = [];

for (const vp of [
	{ tag: 'desktop', width: 1440, height: 900, dsf: 1 },
	{ tag: 'mobile', width: 390, height: 844, dsf: 2 },
]) {
	const ctx = await browser.newContext({
		viewport: { width: vp.width, height: vp.height },
		deviceScaleFactor: vp.dsf,
	});
	const page = await ctx.newPage();
	page.on('console', (m) => {
		if (m.type() !== 'error') return;
		// 故意访问的 404 页会让浏览器打印文档级错误，属于预期
		const loc = m.location?.()?.url || '';
		if (loc.includes('/nope/')) return;
		problems.push(`[${vp.tag}] console: ${m.text()} ${loc}`.trim());
	});
	page.on('requestfailed', (r) => problems.push(`[${vp.tag}] failed: ${r.url()}`));
	page.on('response', (r) => {
		if (r.status() >= 400 && !r.url().includes('/nope/')) {
			problems.push(`[${vp.tag}] ${r.status()}: ${r.url()}`);
		}
	});

	for (const s of shots) {
		if (vp.tag === 'mobile' && !['home', 'post'].includes(s.name)) continue;
		await page.goto(s.url, { waitUntil: 'networkidle' });
		await page.waitForTimeout(250);
		const file = path.join(OUT, `${s.name}-${vp.tag}.png`);
		await page.screenshot({ path: file, fullPage: s.full });
		console.log('shot', file);
	}
	await ctx.close();
}

await browser.close();

if (problems.length) {
	console.error('\n截图回归发现问题：\n  ' + problems.join('\n  '));
	process.exitCode = 1;
} else {
	console.log('\n截图回归通过');
}
