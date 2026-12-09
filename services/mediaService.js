const sharp = require('sharp');
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');

function escapeXml(str) {
  return String(str).replace(/[&<>'"]/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&apos;',
    '"': '&quot;',
  }[ch]));
}

function createWatermarkSvg(text, maxWidth) {
  const safeText = escapeXml(text);
  const svgWidth = Math.min(maxWidth, 400);
  const svgHeight = 48;
  const svg = `
    <svg width="${svgWidth}" height="${svgHeight}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${svgWidth}" height="${svgHeight}" rx="6" fill="rgba(0,0,0,0.45)" />
      <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle"
            font-family="Arial, sans-serif" font-size="18" fill="rgba(255,255,255,0.9)">
        ${safeText}
      </text>
    </svg>
  `;
  return Buffer.from(svg);
}

async function processImage(buffer, options = {}) {
  const { watermarkText = '', quality = 80 } = options;
  const id = crypto.randomUUID();

  const q = Number(quality);
  const safeQuality = Number.isFinite(q) ? Math.min(95, Math.max(30, q)) : 80;

  let meta;
  try {
    meta = await sharp(buffer).rotate().metadata();
  } catch {
    const err = new Error('Не удалось декодировать изображение');
    err.status = 400;
    throw err;
  }

  const inputSize = buffer.length;

  const thumbPath = path.join(UPLOADS_DIR, `${id}-thumb.webp`);
  await sharp(buffer)
    .rotate()
    .resize(300, 300, { fit: 'cover' })
    .webp({ quality: 75 })
    .toFile(thumbPath);

  let pipeline = sharp(buffer)
    .rotate()
    .resize({ width: 1200, withoutEnlargement: true });

  const resizedMeta = await pipeline.clone().metadata();
  const maxWmWidth = Math.min(resizedMeta.width, 400);

  if (watermarkText && watermarkText.trim()) {
    const text = watermarkText.trim().slice(0, 30);
    const svg = createWatermarkSvg(text, maxWmWidth);
    pipeline = pipeline.composite([{ input: svg, gravity: 'southeast' }]);
  }

  const fullPath = path.join(UPLOADS_DIR, `${id}-full.webp`);
  const info = await pipeline.webp({ quality: safeQuality }).toFile(fullPath);

  const outputSize = info.size;
  const savedPercent = inputSize > 0
    ? Math.round((1 - outputSize / inputSize) * 100)
    : 0;

  return {
    id,
    format: meta.format,
    inputSize,
    outputSize,
    savedPercent,
    width: info.width,
    height: info.height,
    thumbUrl: `/uploads/${id}-thumb.webp`,
    fullUrl: `/uploads/${id}-full.webp`,
    watermark: watermarkText ? watermarkText.trim().slice(0, 30) : null,
    quality: safeQuality,
    createdAt: new Date().toISOString(),
  };
}

async function removeImageFiles(id) {
  const files = [`${id}-thumb.webp`, `${id}-full.webp`];
  await Promise.all(files.map(async (f) => {
    try { await fs.unlink(path.join(UPLOADS_DIR, f)); } catch { /* ignore */ }
  }));
}

module.exports = { processImage, removeImageFiles, UPLOADS_DIR };