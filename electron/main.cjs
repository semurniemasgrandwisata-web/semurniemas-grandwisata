const { app, BrowserWindow, Menu, dialog, session, shell } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');

const PREFERRED_PORT = 45773;
const DIST_DIR = path.resolve(__dirname, '../dist');

// Prevent Chromium automation/webview detection during Google OAuth sign-in
app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
};

let mainWindow = null;
let localServer = null;

function resolveIconPath() {
  const candidates = [
    path.join(__dirname, '../desktop/assets/icon.ico'),
    path.join(__dirname, '../desktop/assets/icon.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function getCleanChromeUserAgent(rawUA) {
  return String(rawUA || '')
    .replace(/\sElectron\/[^\s]+/gi, '')
    .replace(/\sSemurni-Grand-Wisata\/[^\s]+/gi, '')
    .trim();
}

function isOAuthPopupUrl(rawUrl) {
  if (!rawUrl || rawUrl === 'about:blank') return true;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === 'accounts.google.com' ||
      host === 'accounts.youtube.com' ||
      host === 'consent.google.com' ||
      host === 'myaccount.google.com' ||
      host === 'gds.google.com' ||
      host === 'ogs.google.com' ||
      host.endsWith('.google.com') ||
      host.endsWith('.googleapis.com') ||
      host.endsWith('.gstatic.com') ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.web.app') ||
      host.endsWith('.googleusercontent.com')
    );
  } catch {
    return false;
  }
}

function sanitizeClientHintsValue(rawValue) {
  if (!rawValue) return rawValue;
  const parts = String(rawValue)
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p && !/electron|semurni/i.test(p));
  return parts.length > 0 ? parts.join(', ') : '';
}

function startLocalStaticServer() {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
      reject(new Error('Berkas dist/index.html tidak ditemukan. Jalankan build terlebih dahulu.'));
      return;
    }

    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://localhost');
        let pathname = decodeURIComponent(reqUrl.pathname);

        // Return clean JSON error for backend-only AI routes in standalone desktop mode
        if (pathname.startsWith('/api/')) {
          res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              error:
                'Fitur AI membutuhkan server backend aktif (tidak tersedia di mode desktop offline).',
            })
          );
          return;
        }

        // Never cache stale PWA bundles inside the desktop .exe loopback server
        if (pathname === '/sw.js') {
          res.writeHead(200, {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(
            "self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',()=>{self.registration.unregister();});"
          );
          return;
        }

        if (pathname === '/' || pathname === '') {
          pathname = '/index.html';
        }

        const safeRel = pathname.replace(/^\/+/, '');
        let filePath = path.resolve(DIST_DIR, safeRel);

        // Prevent path traversal outside DIST_DIR
        if (filePath !== DIST_DIR && !filePath.startsWith(DIST_DIR + path.sep)) {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }

        // SPA fallback for extension-less routes
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          if (!path.extname(pathname)) {
            filePath = path.join(DIST_DIR, 'index.html');
          } else {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not Found');
            return;
          }
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
          // Keep window.opener intact so Firebase Auth popup can postMessage tokens back
          'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
        });
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal Server Error');
      }
    });

    const listenOn = (port, allowFallback) => {
      server.once('error', (err) => {
        if (allowFallback && (err.code === 'EADDRINUSE' || err.code === 'EACCES')) {
          listenOn(0, false);
        } else {
          reject(err);
        }
      });

      server.listen(port, '127.0.0.1', () => {
        const addr = server.address();
        const activePort = addr && typeof addr === 'object' ? addr.port : port;
        localServer = server;
        resolve(`http://localhost:${activePort}/`);
      });
    };

    listenOn(PREFERRED_PORT, true);
  });
}

function stopLocalStaticServer() {
  if (localServer) {
    try {
      localServer.close();
    } catch {
      // ignore close errors on exit
    }
    localServer = null;
  }
}

async function createWindow() {
  let appUrl;
  try {
    appUrl = await startLocalStaticServer();
  } catch (err) {
    dialog.showErrorBox(
      'Semurni Grand Wisata — Gagal Memulai',
      err instanceof Error ? err.message : String(err)
    );
    app.quit();
    return;
  }

  const iconPath = resolveIconPath();
  const cleanUA = getCleanChromeUserAgent(session.defaultSession.getUserAgent());
  if (cleanUA) {
    app.userAgentFallback = cleanUA;
    session.defaultSession.setUserAgent(cleanUA);
  }

  // Clear only stale Service Workers and HTTP cache so updated .exe always loads fresh files
  // (localStorage, cookies, and IndexedDB data remain untouched)
  try {
    await session.defaultSession.clearStorageData({ storages: ['serviceworkers'] });
    await session.defaultSession.clearCache();
  } catch {
    // ignore storage cleanup errors on first launch
  }

  // Strip Electron identifiers from outgoing HTTP headers so Google OAuth does not block login
  session.defaultSession.webRequest.onBeforeSendHeaders(
    {
      urls: [
        'https://*.google.com/*',
        'https://*.googleapis.com/*',
        'https://*.gstatic.com/*',
        'https://accounts.youtube.com/*',
        'https://*.firebaseapp.com/*',
        'https://*.web.app/*',
      ],
    },
    (details, callback) => {
      const requestHeaders = { ...details.requestHeaders };
      for (const key of Object.keys(requestHeaders)) {
        const lower = key.toLowerCase();
        if (lower === 'user-agent' && cleanUA) {
          requestHeaders[key] = cleanUA;
        } else if (lower === 'sec-ch-ua' || lower === 'sec-ch-ua-full-version-list') {
          const cleaned = sanitizeClientHintsValue(requestHeaders[key]);
          if (cleaned) {
            requestHeaders[key] = cleaned;
          } else {
            delete requestHeaders[key];
          }
        }
      }
      callback({ requestHeaders });
    }
  );

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 900,
    minHeight: 650,
    title: 'Semurni Grand Wisata — Ledger & Dashboard',
    backgroundColor: '#16120B',
    show: false,
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  });

  Menu.setApplicationMenu(null);

  if (cleanUA) {
    mainWindow.webContents.setUserAgent(cleanUA);
  }

  mainWindow.loadURL(appUrl);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Allow keyboard refresh & DevTools shortcut while keeping menu bar hidden
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const key = (input.key || '').toLowerCase();
    if ((input.control || input.meta) && key === 'r') {
      event.preventDefault();
      mainWindow.webContents.reload();
    } else if (key === 'f5') {
      event.preventDefault();
      mainWindow.webContents.reload();
    } else if (input.control && input.shift && key === 'i') {
      event.preventDefault();
      mainWindow.webContents.toggleDevTools();
    }
  });

  // Allow Google / Firebase OAuth popups inside Electron so Sheets & Drive sync work properly
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isOAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          minWidth: 420,
          minHeight: 540,
          parent: mainWindow,
          autoHideMenuBar: true,
          backgroundColor: '#FFFFFF',
          title: 'Login Akun Google — Semurni Grand Wisata',
          ...(iconPath ? { icon: iconPath } : {}),
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            webSecurity: true,
          },
        },
      };
    }

    if (url.startsWith('https:') || url.startsWith('http:')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Ensure any child popup also uses the clean Chrome User-Agent
  mainWindow.webContents.on('did-create-window', (childWindow) => {
    if (cleanUA) {
      childWindow.webContents.setUserAgent(cleanUA);
    }
    childWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (isOAuthPopupUrl(url)) {
        return { action: 'allow' };
      }
      if (url.startsWith('https:') || url.startsWith('http:')) {
        shell.openExternal(url);
      }
      return { action: 'deny' };
    });
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    void createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        void createWindow();
      }
    });
  });

  app.on('before-quit', () => {
    stopLocalStaticServer();
  });

  app.on('window-all-closed', () => {
    stopLocalStaticServer();
    if (process.platform !== 'darwin') app.quit();
  });
}
