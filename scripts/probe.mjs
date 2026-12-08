#!/usr/bin/env node
// DOM 探针：从 sitemap 取真实页面，检查标题/溢出/搜索/评论残留等细节。
// 用法：node scripts/probe.mjs [baseUrl]
// 任何一项不通过都会以退出码 1 结束，可直接当门禁用。
import { chromium } from 'playwright';

const base = (process.argv[2] || 'http://127.0.0.1:4321/').replace(/\/$/, '');

const launch = async () => {
	for (const channel of ['msedge', 'chrome', undefined]) {
		try {
			return await chromium.launch(channel ? { channel } : {});
		} catch {}
	}
	throw new Error('无法启动任何浏览器');
};

const sitemap = await (await fetch(base + '/sitemap.xml')).text();
// sitemap 里是线上绝对地址：换成当前 base（支持 /repo 子路径预览）
const basePath = new URL(base).pathname.replace(/\/$/, '');
const localize = (u) => {
	const p = new URL(u).pathname;
	const rel = basePath && p.startsWith(basePath) ? p.slice(basePath.length) : p;
	return base + rel;
};
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => localize(m[1]));
const pick = (re, fallback) => locs.find((u) => re.test(u)) || fallback;

const checks = [
	{ name: 'home', url: base + '/', expectStatus: 200 },
	{ name: 'post', url: pick(/\/\d{4}-\d{2}-\d{2}-/, base + '/'), expectStatus: 200 },
	{ name: 'archive', url: pick(/\/category\//, base + '/'), expectStatus: 200 },
	{ name: 'page2', url: pick(/\/page\/2\/?$/, base + '/'), expectStatus: 200 },
	{ name: '404', url: base + '/nope/', expectStatus: 404 },
];

const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const problems = [];

for (const c of checks) {
	const res = await page.goto(c.url, { waitUntil: 'networkidle' });
	if (res && res.status() !== c.expectStatus) {
		problems.push(`${c.name}: 期望 ${c.expectStatus}，实际 ${res.status()} (${c.url})`);
	}
	const info = await page.evaluate(() => {
		const pickText = (sel) => document.querySelector(sel)?.textContent?.trim();
		const wide = [];
		const vw = window.innerWidth;
		if (document.documentElement.scrollWidth > vw + 1) {
			for (const el of document.querySelectorAll('body *')) {
				const r = el.getBoundingClientRect();
				if (r.right > vw + 1 || r.left < -1) {
					wide.push(`${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 3).join('.')}`);
					if (wide.length > 5) break;
				}
			}
		}
		return {
			title: document.title,
			h1: pickText('h1'),
			posts: document.querySelectorAll('.wp-block-post').length,
			overflow: wide,
			searchPlaceholder: document.querySelector('.wp-block-search__input')?.getAttribute('placeholder') || '',
			comments: document.querySelectorAll('.wp-block-comments').length,
			emptyImgs: [...document.querySelectorAll('.wp-block-post-featured-image img')].filter((i) => !i.currentSrc).length,
		};
	});
	console.log(`\n=== ${c.name} ${c.url} ===`);
	console.log(JSON.stringify(info, null, 1));

	if (!info.title) problems.push(`${c.name}: 缺少 <title>`);
	if (c.name !== '404' && !info.h1) problems.push(`${c.name}: 缺少 h1`);
	if (info.overflow.length) problems.push(`${c.name}: 横向溢出（${info.overflow.join(', ')}）`);
	if (info.comments) problems.push(`${c.name}: 评论区块未移除`);
	if (info.emptyImgs) problems.push(`${c.name}: ${info.emptyImgs} 张特色图没有 src`);
	if (c.name === 'home' && info.posts === 0) problems.push('home: 首页没有文章');
	if (info.searchPlaceholder && !info.searchPlaceholder.includes('搜索')) {
		problems.push(`${c.name}: 搜索占位符未汉化（${info.searchPlaceholder}）`);
	}
}

// 搜索页：索引加载 + 关键字命中（关键字从索引里取，避免依赖示例内容）
const indexJs = await (await fetch(base + '/assets/js/search-index.js')).text();
let indexData = [];
try {
	indexData = JSON.parse(indexJs.replace(/^window\.TT3_INDEX=/, '').replace(/;\s*$/, ''));
} catch {}
if (!indexData.length) problems.push('search: 索引为空');
const keyword = String(indexData[0]?.title || '今日').slice(0, 4);
await page.goto(base + '/search/?s=' + encodeURIComponent(keyword), { waitUntil: 'networkidle' });
const search = await page.evaluate(() => ({
	count: document.getElementById('tt3-count')?.textContent?.trim() || '',
	results: document.querySelectorAll('#tt3-results .wp-block-post').length,
}));
console.log('\n=== search ===');
console.log(JSON.stringify({ keyword, ...search }));
if (!search.count) problems.push('search: 结果计数为空（索引可能没加载）');
if (indexData.length && search.results === 0) problems.push(`search: 关键字 "${keyword}" 没有命中`);

// 移动端菜单
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(base + '/', { waitUntil: 'networkidle' });
const openBtn = page.locator('.wp-block-navigation__responsive-container-open');
if (await openBtn.count()) {
	await openBtn.first().click();
	await page.waitForTimeout(200);
	const menu = await page.evaluate(() => {
		const c = document.querySelector('.wp-block-navigation__responsive-container');
		return {
			open: c?.classList.contains('is-menu-open') || false,
			links: c ? [...c.querySelectorAll('a')].length : 0,
		};
	});
	console.log('\n=== 移动端菜单 ===');
	console.log(JSON.stringify(menu));
	if (!menu.open) problems.push('mobile: 菜单点击后未展开');
} else {
	console.log('\n（当前视口没有汉堡按钮，跳过移动端菜单）');
}

await browser.close();

if (problems.length) {
	console.error('\n检查未通过：\n  ' + problems.join('\n  '));
	process.exitCode = 1;
} else {
	console.log('\n检查通过');
}
