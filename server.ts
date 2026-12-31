import express, { NextFunction, Request, Response } from 'express';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import { createRemoteJWKSet, jwtVerify } from 'jose';

dotenv.config();

const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as {
  projectId: string;
};

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const GEMINI_MODEL = 'gemini-helium';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

const ALLOWED_MIME_MAP: Record<string, string> = {
  'application/pdf': 'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword': 'application/msword',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel': 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-powerpoint': 'application/vnd.ms-powerpoint',
};

const EXT_TO_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.ppt': 'application/vnd.ms-powerpoint',
};

function resolveAllowedMime(file: Express.Multer.File): string | null {
  if (ALLOWED_MIME_MAP[file.mimetype]) return ALLOWED_MIME_MAP[file.mimetype];
  const ext = path.extname(file.originalname || '').toLowerCase();
  return EXT_TO_MIME[ext] ?? null;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Kunci API Gemini belum tersedia di environment server (GEMINI_API_KEY). Silakan atur di Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function safeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  user?: { uid: string; email?: string };
}

async function requireFirebaseAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Silakan masuk dengan akun Google terlebih dahulu.' });
      return;
    }
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Token autentikasi tidak ditemukan.' });
      return;
    }
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${firebaseConfig.projectId}`,
      audience: firebaseConfig.projectId,
    });
    if (!payload.sub) {
      res.status(401).json({ error: 'Token autentikasi tidak valid.' });
      return;
    }
    req.user = {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Sesi login Anda tidak valid atau berakhir. Silakan masuk ulang dengan Google.' });
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 12 * 1024 * 1024, // 12 MB
    files: 1,
  },
});

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, model: GEMINI_MODEL });
  });

  // Document & file analysis via gemini-helium Interactions API (inlineData / document block)
  app.post(
    '/api/ai/analyze-doc',
    requireFirebaseAuth,
    (req, res, next) => {
      upload.single('file')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          res.status(400).json({
            error:
              err.code === 'LIMIT_FILE_SIZE'
                ? 'Ukuran file melebihi batas maksimal 12 MB.'
                : 'Gagal mengunggah file dokumen.',
          });
          return;
        }
        if (err) {
          res.status(400).json({ error: 'Format unggahan tidak valid.' });
          return;
        }
        next();
      });
    },
    async (req: AuthedRequest, res: Response) => {
      try {
        const file = req.file;
        if (!file) {
          res.status(400).json({ error: 'Pilih file PDF, Word (.docx), Excel (.xlsx), atau PowerPoint (.pptx) terlebih dahulu.' });
          return;
        }
        const mimeType = resolveAllowedMime(file);
        if (!mimeType) {
          res.status(400).json({
            error: 'Format file belum didukung. Gunakan PDF (.pdf), Word (.doc/.docx), Excel (.xls/.xlsx), atau PowerPoint (.ppt/.pptx).',
          });
          return;
        }

        const rawQuestion = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
        const mode =
          req.body?.mode === 'extract' || req.body?.mode === 'qa' ? req.body.mode : 'summary';

        let prompt = rawQuestion;
        if (!prompt) {
          if (mode === 'extract') {
            prompt =
              'Ekstrak seluruh data terstruktur dari dokumen ini (tanggal, nomor nota, item/kadar emas atau perak, berat kotor/bersih, nominal rupiah, metode pembayaran, bank, nama/no rekening, atau tabel utama) dalam format yang rapi dan mudah dibaca.';
          } else {
            prompt =
              'Ringkas poin-poin utama dokumen ini secara terstruktur dalam bahasa Indonesia yang ringkas, termasuk angka-angka penting, total nilai, tanggal, dan catatan penting jika ada.';
          }
        } else if (mode === 'extract') {
          prompt = `Ekstrak data terstruktur dari dokumen ini dengan fokus pada: ${prompt}`;
        }

        const ai = getGeminiClient();
        const base64Data = file.buffer.toString('base64');

        const interaction = await ai.interactions.create({
          model: GEMINI_MODEL,
          input: [
            {
              type: 'document',
              mime_type: mimeType,
              data: base64Data,
            },
            {
              type: 'text',
              text: prompt.slice(0, 1500),
            },
          ],
          system_instruction:
            'Anda adalah analis dokumen bisnis toko emas & perak (Semurni Grand Wisata). Jawab selalu berdasarkan isi dokumen yang diunggah dalam bahasa Indonesia yang rapi, akurat, dan terstruktur. Jangan mengarang angka atau informasi yang tidak tertulis dalam dokumen.',
          store: false,
        });

        const summary = interaction.output_text?.trim() || 'Tidak ada ringkasan teks yang dihasilkan.';

        res.json({
          filename: file.originalname.slice(0, 180),
          mimeType,
          sizeBytes: file.size,
          mode,
          prompt,
          summary,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal menganalisis dokumen dengan Gemini.';
        console.error('Analyze doc error:', message);
        res.status(502).json({ error: message });
      }
    }
  );

  // Live Google Search grounding via gemini-helium
  app.post('/api/ai/market-search', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (!rawQuery || rawQuery.length < 3) {
        res.status(400).json({ error: 'Masukkan pertanyaan pencarian harga atau pasar emas terlebih dahulu.' });
        return;
      }
      const queryText = rawQuery.slice(0, 600);

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: queryText,
        tools: [{ type: 'google_search' }],
        system_instruction:
          'Anda adalah asisten riset pasar emas dan perak untuk toko Semurni Grand Wisata di Indonesia. Gunakan hasil pencarian Google terbaru, cantumkan angka harga beserta mata uang (IDR/USD), tanggal referensi bila tersedia, dan sajikan jawaban ringkas, rapi, serta mudah dibaca dalam bahasa Indonesia.',
        store: false,
      });

      const answer = interaction.output_text?.trim() || 'Tidak ada hasil pencarian yang ditemukan.';
      const sourcesByUrl = new Map<string, { url: string; title: string }>();

      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url) {
                  const safeUrl = safeHttpUrl(ann.url);
                  if (safeUrl && !sourcesByUrl.has(safeUrl)) {
                    sourcesByUrl.set(safeUrl, {
                      url: safeUrl,
                      title: (ann.title || new URL(safeUrl).hostname).slice(0, 140),
                    });
                  }
                }
              }
            }
          }
        }
      }

      res.json({
        query: queryText,
        answer,
        sources: Array.from(sourcesByUrl.values()).slice(0, 12),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal menjalankan pencarian Google Search.';
      console.error('Market search error:', message);
      res.status(502).json({ error: message });
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Endpoint tidak ditemukan.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
const sheetsMap = new Map();
let lastInsertedStyle;
export class ErrorOverlay extends HTMLElement {}
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
    decline: noop,
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}
`);
      });
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr ? { hmr: false, ws: false } : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Semurni Grand Wisata server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
