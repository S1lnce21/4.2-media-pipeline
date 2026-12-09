const express = require('express');
const multer = require('multer');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const { detectImageFormat } = require('./utils/magicBytes');
const { processImage, removeImageFiles, UPLOADS_DIR } = require('./services/mediaService');

const app = express();
const PORT = process.env.PORT || 3000;

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const MANIFEST_PATH = path.join(UPLOADS_DIR, 'manifest.json');

async function readManifest() {
  try {
    const raw = await fsp.readFile(MANIFEST_PATH, 'utf8');
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function writeManifest(items) {
  await fsp.writeFile(MANIFEST_PATH, JSON.stringify(items, null, 2), 'utf8');
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
});

app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOADS_DIR));

app.post('/api/images', upload.single('image'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Файл не передан (поле "image")' });
    }

    const format = detectImageFormat(req.file.buffer);
    if (!format) {
      return res.status(400).json({ error: 'Файл не является допустимым изображением' });
    }

    const { watermark, quality } = req.body;
    const result = await processImage(req.file.buffer, {
      watermarkText: watermark,
      quality,
    });

    const manifest = await readManifest();
    manifest.unshift({ ...result, originalFormat: format });
    await writeManifest(manifest);

    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/images', async (req, res, next) => {
  try {
    const manifest = await readManifest();
    res.json(manifest);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/images/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const manifest = await readManifest();
    const idx = manifest.findIndex((item) => item.id === id);

    if (idx === -1) {
      return res.status(404).json({ error: 'Изображение не найдено' });
    }

    await removeImageFiles(id);
    manifest.splice(idx, 1);
    await writeManifest(manifest);

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Файл превышает лимит 5 МБ' });
    }
    return res.status(400).json({ error: 'Ошибка загрузки: ' + err.code });
  }

  if (err && err.status === 400) {
    return res.status(400).json({ error: err.message });
  }

  console.error(err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

app.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
});