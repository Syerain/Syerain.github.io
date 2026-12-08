// 封面编码：渐变像素 → WebP（构建期一次性转码，产物比 PNG 小一个量级）。
import sharp from 'sharp';
import { renderCoverRgba } from './png.mjs';

/**
 * @param {number} seed
 * @returns {Promise<Buffer>} WebP 字节
 */
export async function coverWebp(seed, width = 1200, height = 800) {
	const rgba = renderCoverRgba(seed, width, height);
	return sharp(rgba, { raw: { width, height, channels: 4 } })
		.webp({ quality: 82, effort: 4 })
		.toBuffer();
}
