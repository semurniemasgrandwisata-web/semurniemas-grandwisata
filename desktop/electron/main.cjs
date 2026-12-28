const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');

const APP_ROOT = path.resolve(__dirname, '..');
const DEFAULT_CONFIG_PATH = path.join(APP_ROOT, 'config.json');
const ICON_PATH = path.join(APP_ROOT, 'assets', 'icon.ico');
const ICON_PNG_PATH = path.join(APP_ROOT, 'assets', 'icon.png');
const OFFLINE_HTML = path.join(__dirname, 'offline.html');
const SETTINGS_HTML = path.join(__dirname, 'settings.html');

const OAUTH_HOST_ALLOWLIST = [
  'accounts.google.com',
  'apis.google.com',
  'content.googleapis.com',
  'ssl.gstatic.com',
  'firebaseapp.com',
  'web.app',
  'google.com',
  'gstatic.com',
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

let mainWindow = null;
let settingsWindow = null;
let localServer = null;
let activeUrl = '';

function sanitizeHttpUrl(raw) {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/\/+$/, '');
    }
    return null;
  } catch {
    return null;
  }
}

function getUserConfigPath() {
  return path.join(app.getPath('userData'), 'semurni-config.json');
}

function getWindowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function readJsonSafe(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    }
  } catch {
    // Ignore malformed user JSON and use fallback.
  }
  return fallback;
}

function writeJsonSafe(filePath, data) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  } catch {
    // Ignore non-fatal write errors.
  }
}

function loadAppConfig() {
  const base = readJsonSafe(DEFAULT_CONFIG_PATH, {
    appTitle: 'Semurni Grand Wisata — Ledger & Dashboard',
    appUrl: 'https://ais-pre-2dgcvncs67utwltwial35g-1050678875478.asia-east1.run.app',
    preferLocalDist: false,
  });
  const override = readJsonSafe(getUserConfigPath(), {});
  const appUrl = sanitizeHttpUrl(override.appUrl) || sanitizeHttpUrl(base.appUrl);
  return {
    appTitle: base.appTitle || 'Semurni Grand Wisata — Ledger & Dashboard',
    appUrl,
    defaultAppUrl: sanitizeHttpUrl(base.appUrl),
    preferLocalDist: Boolean(base.preferLocalDist),
  };
}

function getLocalDistDir() {
  const packagedDist = path.join(process.resourcesPath || '', 'app-dist');
  if (fs.existsSync(path.join(packagedDist, 'index.html'))) {
    return packagedDist;
  }
  const siblingDist = path.resolve(APP_ROOT, '..', 'dist');
  if (fs.existsSync(path.join(siblingDist, 'index.html'))) {
    return siblingDist;
  }
  return null;
}

function startLocalStaticServer(distDir) {
  return new Promise((resolve, reject) => {
    if (localServer) {
      const addr = localServer.address();
      if (addr && typeof addr === 'object') {
        resolve(`http://127.0.0.1:${addr.port}`);
        return;
      }
    }

    const server = http.createServer((req, res) => {
      const reqUrl = (req.url || '/').split('?')[0];
      const safeRel = path.normalize(decodeURIComponent(reqUrl)).replace(/^(\.\.(\/|\\|$))+/, '');
      let filePath = path.join(distDir, safeRel === '/' ? 'index.html' : safeRel);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      localServer = server;
      const addr = server.address();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

function isOAuthOrAppUrl(targetUrl, currentAppUrl) {
  const parsedTarget = (() => {
    try {
      return new URL(targetUrl);
    } catch {
      return null;
    }
  })();
  if (!parsedTarget) return false;

  const host = parsedTarget.hostname.toLowerCase();
  if (OAUTH_HOST_ALLOWLIST.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) {
    return true;
  }
  try {
    const appOrigin = new URL(currentAppUrl).origin;
    if (parsedTarget.origin === appOrigin) return true;
  } catch {
    // Ignore invalid origin.
  }
  return false;
}

function getCleanUserAgent(win) {
  return win.webContents
    .getUserAgent()
    .replace(/\sElectron\/[^\s]+/gi, '')
    .replace(/\ssemurni-grand-wisata-desktop\/[^\s]+/gi, '');
}

function getWindowIcon() {
  if (process.platform === 'win32' && fs.existsSync(ICON_PATH)) return ICON_PATH;
  if (fs.existsSync(ICON_PNG_PATH)) return ICON_PNG_PATH;
  return undefined;
}

function loadTargetApp() {
  if (!mainWindow) return;
  const cfg = loadAppConfig();
  const localDist = cfg.preferLocalDist ? getLocalDistDir() : null;

  if (localDist) {
    startLocalStaticServer(localDist)
      .then((url) => {
        activeUrl = url;
        mainWindow.loadURL(url);
      })
      .catch(() => {
        activeUrl = cfg.appUrl;
        mainWindow.loadURL(cfg.appUrl);
      });
    return;
  }

  activeUrl = cfg.appUrl;
  mainWindow.loadURL(cfg.appUrl);
}

function openSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 480,
    height: 310,
    resizable: false,
    minimizable: false,
    maximizable: false,
    parent: mainWindow || undefined,
    modal: Boolean(mainWindow),
    backgroundColor: '#11141A',
    icon: getWindowIcon(),
    title: 'Pengaturan Server — Semurni Grand Wisata',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  settingsWindow.loadFile(SETTINGS_HTML);
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

function buildAppMenu() {
  const template = [
    {
      label: 'Berkas',
      submenu: [
        {
          label: 'Muat Ulang Aplikasi',
          accelerator: 'F5',
          click: () => loadTargetApp(),
        },
        {
          label: 'Pengaturan URL Server...',
          click: () => openSettingsWindow(),
        },
        {
          label: 'Buka di Browser Windows',
          click: () => {
            if (activeUrl && /^https?:\/\//i.test(activeUrl)) {
              shell.openExternal(activeUrl);
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Keluar',
          accelerator: 'Alt+F4',
          click: () => app.quit(),
        },
      ],
    },
    {
      label: 'Tampilan',
      submenu: [
        { label: 'Layar Penuh', role: 'togglefullscreen' },
        { type: 'separator' },
        { label: 'Perbesar', role: 'zoomIn' },
        { label: 'Perkecil', role: 'zoomOut' },
        { label: 'Ukuran Normal', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'Reload Paksa', role: 'forceReload' },
      ],
    },
    {
      label: 'Bantuan',
      submenu: [
        {
          label: 'Tentang Semurni Grand Wisata',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'Tentang Aplikasi',
              message: 'Semurni Grand Wisata — Ledger & Dashboard',
              detail: `Versi Desktop: ${app.getVersion()}\nAlamat Server: ${activeUrl}\nRuko Rivertown BA 2 No. 35, Grand Wisata, Bekasi`,
              buttons: ['Tutup'],
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow() {
  const cfg = loadAppConfig();
  const saved = readJsonSafe(getWindowStatePath(), { width: 1366, height: 860 });

  mainWindow = new BrowserWindow({
    width: Math.max(960, Number(saved.width) || 1366),
    height: Math.max(640, Number(saved.height) || 860),
    x: typeof saved.x === 'number' ? saved.x : undefined,
    y: typeof saved.y === 'number' ? saved.y : undefined,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#0E1117',
    title: cfg.appTitle,
    icon: getWindowIcon(),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setUserAgent(getCleanUserAgent(mainWindow));

  if (saved.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  const saveBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const isMaximized = mainWindow.isMaximized();
    const bounds = isMaximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    writeJsonSafe(getWindowStatePath(), { ...bounds, isMaximized });
  };
  mainWindow.on('resize', saveBounds);
  mainWindow.on('move', saveBounds);
  mainWindow.on('close', saveBounds);

  // Handle Google OAuth / Firebase Auth popups inside Electron, external links in browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isOAuthOrAppUrl(url, activeUrl)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          backgroundColor: '#FFFFFF',
          icon: getWindowIcon(),
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-create-window', (childWin) => {
    childWin.webContents.setUserAgent(getCleanUserAgent(childWin));
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame) return;
    // Ignore aborted loads (-3) triggered by quick redirects or reload.
    if (errorCode === -3) return;
    if (validatedURL && validatedURL.startsWith('file://')) return;
    mainWindow.loadFile(OFFLINE_HTML);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  buildAppMenu();
  loadTargetApp();
}

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    ipcMain.on('app:retry', () => loadTargetApp());
    ipcMain.on('app:open-settings', () => openSettingsWindow());
    ipcMain.on('app:open-external', (_event, url) => {
      const safe = sanitizeHttpUrl(url);
      if (safe) shell.openExternal(safe);
    });
    ipcMain.handle('app:get-config', () => {
      const cfg = loadAppConfig();
      return { appUrl: cfg.appUrl, defaultAppUrl: cfg.defaultAppUrl };
    });
    ipcMain.handle('app:save-config', (_event, newUrl) => {
      const safe = sanitizeHttpUrl(newUrl);
      if (!safe) {
        return { ok: false, error: 'Masukkan URL http:// atau https:// yang valid.' };
      }
      writeJsonSafe(getUserConfigPath(), { appUrl: safe });
      if (settingsWindow && !settingsWindow.isDestroyed()) {
        settingsWindow.close();
      }
      loadTargetApp();
      return { ok: true, appUrl: safe };
    });
    ipcMain.handle('app:reset-config', () => {
      const cfg = loadAppConfig();
      writeJsonSafe(getUserConfigPath(), { appUrl: cfg.defaultAppUrl });
      if (settingsWindow && !settingsWindow.isDestroyed()) {
        settingsWindow.close();
      }
      loadTargetApp();
      return { ok: true, appUrl: cfg.defaultAppUrl };
    });

    createMainWindow();
  });

  app.on('window-all-closed', () => {
    if (localServer) {
      localServer.close();
      localServer = null;
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
