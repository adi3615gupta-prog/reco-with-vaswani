const { app, BrowserWindow, dialog, ipcMain, Tray, Menu, screen, globalShortcut, safeStorage, shell } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const { fork, execFileSync } = require('child_process');
const os = require('os');
const dns = require('dns');
const { verifyIntegrityManifest } = require('./integrityGuard.cjs');

// Prioritize IPv4 for DNS resolution to avoid localhost lookup issues on Windows
dns.setDefaultResultOrder('ipv4first');

// Global logger to help diagnose startup failures
let mainLogPath = null;
function logMain(message) {
  if (!mainLogPath) {
    try {
      mainLogPath = path.join(app.getPath('userData'), 'main.log');
    } catch (e) {
      console.error('Failed to get userData path for logMain:', e);
      return;
    }
  }
  try {
    fs.appendFileSync(mainLogPath, `[${new Date().toISOString()}] ${message}\n`);
    console.log(message);
  } catch (e) {
    console.error('Failed to write to main.log:', e);
  }
}


// Fix for white screen / "Not an electron process" errors
if (process.env.ELECTRON_RUN_AS_NODE) {
  console.log('Unsetting ELECTRON_RUN_AS_NODE to fix process initialization...');
  delete process.env.ELECTRON_RUN_AS_NODE;
}

// Single-instance lock to ensure background service and tray don't launch duplicates
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  logMain('Another instance of AUDIT WITH VASWANI is already running. Quitting duplicate instance.');
  app.quit();
} else {
  app.on('second-instance', (_event, _commandLine, _workingDirectory) => {
    logMain('Second instance launch intercepted. Restoring and focusing mainWindow.');
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
    }
  });
}

// Global reference for updater
let autoUpdater = null;

function initializeUpdater() {
  try {
    const { autoUpdater: updater } = require('electron-updater');
    autoUpdater = updater;
    autoUpdater.logger = require('electron-log');
    autoUpdater.logger.transports.file.level = 'info';
    autoUpdater.autoInstallOnAppQuit = true;
    
    // Auto-updater events
    autoUpdater.on('error', (err) => {
      console.error('Auto-updater error:', err);
    });

    autoUpdater.on('update-available', (info) => {
      sendUpdateStatus('update_available', info);
      dialog.showMessageBox({
        type: 'info',
        title: 'Update Available',
        message: `A new version (${info.version}) is available. It will be downloaded in the background.`,
        buttons: ['OK']
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      sendUpdateStatus('update_downloaded', info);
      dialog.showMessageBox({
        type: 'info',
        title: 'Update Ready',
        message: 'A new version has been downloaded. Restart the application to apply the update.',
        buttons: ['Restart Now', 'Later']
      }).then((result) => {
        if (result.response === 0) {
          autoUpdater.quitAndInstall();
        }
      });
    });

    autoUpdater.on('download-progress', (progressObj) => {
      sendUpdateStatus('download_progress', progressObj);
    });

    console.log('Auto-updater initialized successfully');
  } catch (err) {
    console.error('Failed to initialize auto-updater:', err);
  }
}

let mainWindow = null;
let tray = null;
let isQuitting = false;
let closeApproved = false; // set after the user chose Save and switch / Don't save at the close prompt
let backendProcess = null;
let currentAppMode = 'server';
const BACKEND_PORT = 3001; // Single port — Express serves both API and frontend

// Helper to resolve app icon across development and packaged builds
function getAppIconPath() {
  const candidates = [
    path.join(__dirname, 'public/icons/icon-192x192.png'),
    path.join(__dirname, 'public/favicon.png'),
    path.join(__dirname, 'dist/favicon.png'),
    path.join(__dirname, 'public/logo.png')
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function getOrCreateDpapiVaultMasterKey() {
  if (process.env.VAULT_MASTER_KEY) return process.env.VAULT_MASTER_KEY;
  try {
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) return null;
    const userDataDir = app.getPath('userData');
    const dpapiPath = path.join(userDataDir, '.vault_key.dpapi');
    const legacyKeyPath = path.join(userDataDir, '.vault_key');

    if (fs.existsSync(dpapiPath)) {
      const encBuf = fs.readFileSync(dpapiPath);
      const decHex = safeStorage.decryptString(encBuf);
      if (/^[0-9a-fA-F]{64}$/.test(decHex)) return decHex;
    }

    // Migrate legacy raw .vault_key if present, otherwise generate a fresh 32-byte key protected by DPAPI
    let rawHex = null;
    if (fs.existsSync(legacyKeyPath)) {
      const legacyBuf = fs.readFileSync(legacyKeyPath);
      if (legacyBuf.length === 32) rawHex = legacyBuf.toString('hex');
      else if (legacyBuf.length === 64 && /^[0-9a-fA-F]{64}$/.test(legacyBuf.toString('utf8').trim())) {
        rawHex = legacyBuf.toString('utf8').trim();
      }
    }
    if (!rawHex) {
      rawHex = crypto.randomBytes(32).toString('hex');
    }
    const encryptedBuf = safeStorage.encryptString(rawHex);
    fs.writeFileSync(dpapiPath, encryptedBuf, { mode: 0o600 });
    return rawHex;
  } catch (err) {
    logMain(`DPAPI vault master key warning: ${err.message}`);
    return null;
  }
}

// ── Data folder: one root for the database and all module data (stored in bootstrap.json in userData) ──
let dataRootPath = null;

function bootstrapFilePath() {
  return path.join(app.getPath('userData'), 'bootstrap.json');
}

function readBootstrap() {
  try {
    return JSON.parse(fs.readFileSync(bootstrapFilePath(), 'utf8'));
  } catch {
    return null;
  }
}

function writeBootstrap(data) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(bootstrapFilePath(), JSON.stringify(data, null, 2));
}

// First run on a new PC (or the saved folder is gone): ask for the data folder. Cancel quits the app.
async function ensureDataRoot() {
  const saved = readBootstrap();
  if (saved?.dataRoot && fs.existsSync(saved.dataRoot)) {
    dataRootPath = saved.dataRoot;
    return dataRootPath;
  }
  logMain(`Data folder not set (saved: ${saved?.dataRoot || 'none'}). Asking the user.`);
  const result = await dialog.showOpenDialog({
    title: 'Data folder select karein (database aur sab module data isi folder mein rahega)',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths?.length) return null;
  const dataRoot = path.resolve(result.filePaths[0]);
  const previous = saved?.dataRoot && saved.dataRoot !== dataRoot ? saved.dataRoot : saved?.previousDataRoot || null;
  writeBootstrap({ dataRoot, previousDataRoot: previous, updatedAt: new Date().toISOString() });
  dataRootPath = dataRoot;
  return dataRootPath;
}

// The root was changed in Settings: copy the database from the old root once, before the server starts.
function moveDatabaseIfNeeded() {
  const saved = readBootstrap();
  if (!saved?.dataRoot || !saved.previousDataRoot) return;
  const newDb = path.join(saved.dataRoot, 'database', 'network_data.db');
  const oldDb = path.join(saved.previousDataRoot, 'database', 'network_data.db');
  if (fs.existsSync(newDb) || !fs.existsSync(oldDb)) {
    writeBootstrap({ ...saved, previousDataRoot: null });
    return;
  }
  fs.mkdirSync(path.dirname(newDb), { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(oldDb + suffix)) fs.copyFileSync(oldDb + suffix, newDb + suffix);
  }
  logMain(`Database copied from ${oldDb} to ${newDb}`);
  writeBootstrap({ ...saved, previousDataRoot: null });
}

function startBackendServer(serverJsPath) {
  try {
    logMain(`startBackendServer called with path: ${serverJsPath}`);
    const logFilePath = path.join(app.getPath('userData'), 'backend.log');
    const logStream = fs.createWriteStream(logFilePath, { flags: 'a' });
    
    logStream.write(`\n--- Starting backend server process at ${new Date().toISOString()} ---\n`);
    logStream.write(`Server path: ${serverJsPath}\n`);
    logStream.write(`User data path: ${app.getPath('userData')}\n`);
    logStream.write(`Node execPath: ${process.execPath}\n`);
    logStream.write(`Process env keys count: ${Object.keys(process.env).length}\n`);

    const dpapiVaultMasterKey = getOrCreateDpapiVaultMasterKey();
    const childEnv = { ...process.env, USER_DATA_PATH: app.getPath('userData'), DATA_ROOT: dataRootPath || '' };
    if (dpapiVaultMasterKey) {
      childEnv.VAULT_MASTER_KEY = dpapiVaultMasterKey;
    }

    logMain('Forking backend process...');
    backendProcess = fork(serverJsPath, [], {
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc']
    });
    logMain(`Backend process spawned with PID: ${backendProcess.pid}`);
    
    backendProcess.stdout.on('data', (data) => {
      logStream.write(`[STDOUT] ${data}`);
    });
    
    backendProcess.stderr.on('data', (data) => {
      logStream.write(`[STDERR] ${data}`);
    });

    backendProcess.on('error', (err) => {
      logMain(`Backend Process Error Event: ${err.message}`);
      console.error('Backend Process Error:', err);
      logStream.write(`[ERROR] Backend process error: ${err.stack || err.message || err}\n`);
    });

    backendProcess.on('close', (code, signal) => {
      logMain(`Backend Process Close Event: code=${code}, signal=${signal}`);
      logStream.write(`[CLOSE] Backend process closed with code ${code} and signal ${signal}\n`);
    });

    logMain('Started backend server process listeners successfully');
  } catch (err) {
    logMain(`Failed to fork backend process catch block: ${err.stack || err.message}`);
    console.error('Failed to fork backend process:', err);
  }
}


const sendUpdateStatus = (channel, payload) => {
  if (mainWindow?.webContents) {
    mainWindow.webContents.send(channel, payload);
  }
};

/**
 * Wait for the Express backend server to be ready before loading the window.
 * Polls the /api/ping endpoint until it responds.
 */
function waitForBackend(port, timeoutMs = 45000) {
  logMain(`waitForBackend initiated. Port: ${port}, Timeout: ${timeoutMs}ms`);
  return new Promise((resolve, reject) => {
    const startTime = Date.now();
    let attempt = 0;
    const check = () => {
      attempt++;
      logMain(`waitForBackend ping attempt #${attempt} to http://127.0.0.1:${port}/api/ping`);
      const req = http.get(`http://127.0.0.1:${port}/api/ping`, { timeout: 1000 }, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          logMain(`waitForBackend received status ${res.statusCode} from attempt #${attempt}`);
          if (res.statusCode === 200) {
            logMain(`waitForBackend connection successful on attempt #${attempt} (status 200)!`);
            resolve();
            return;
          }
          try {
            const json = JSON.parse(data);
            if (json.success || json.status === 'ok') {
              logMain(`waitForBackend connection successful on attempt #${attempt}!`);
              resolve();
              return;
            }
          } catch (e) {
            logMain(`waitForBackend parsing failed on attempt #${attempt}: ${e.message}`);
          }
          retry();
        });
      });
      req.on('error', (err) => {
        logMain(`waitForBackend ping error on attempt #${attempt}: ${err.message}`);
        retry();
      });
      req.on('timeout', () => {
        logMain(`waitForBackend ping timeout on attempt #${attempt}`);
        req.destroy();
        retry();
      });
    };
    const retry = () => {
      const elapsed = Date.now() - startTime;
      if (elapsed > timeoutMs) {
        logMain(`waitForBackend TIMED OUT after ${elapsed}ms`);
        reject(new Error(`Backend did not start within ${timeoutMs}ms`));
      } else {
        setTimeout(check, 500);
      }
    };
    check();
  });
}

async function getFrontendBaseUrl() {
  // 1. Check if Vite dev server on 8080 is active (e.g. during development / npm run electron:dev)
  const isDevRunning = await new Promise((resolve) => {
    const req = http.get('http://127.0.0.1:8080', { timeout: 800 }, (res) => {
      resolve(res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });

  if (isDevRunning) {
    logMain('Vite dev server detected on http://localhost:8080');
    return 'http://localhost:8080';
  }

  // 2. Client mode in packaged app
  if (currentAppMode === 'client') {
    return `file://${path.join(__dirname, 'dist/index.html')}`;
  }

  // 3. Normal server mode: wait for local Express backend server on port 3001
  await waitForBackend(BACKEND_PORT);
  return `http://localhost:${BACKEND_PORT}`;
}

async function createWindow(appMode = currentAppMode) {
  const isHiddenLaunch = process.argv.includes('--hidden') || app.getLoginItemSettings().wasOpenedAsHidden;
  logMain(`createWindow called. isHiddenLaunch: ${isHiddenLaunch}`);

  const iconPath = getAppIconPath();

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    show: !isHiddenLaunch,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true, // Re-enabled for security (was dangerously set to false)
      devTools: !app.isPackaged,
      preload: path.join(__dirname, 'preload.js')
    },
    icon: iconPath,
    backgroundColor: '#090d18'
  });

  // Restrict external navigation and popup windows inside Electron renderer
  const isAllowedAppUrl = (targetUrl) => {
    try {
      const u = new URL(targetUrl);
      if (u.protocol === 'file:') return true;
      return (u.hostname === 'localhost' || u.hostname === '127.0.0.1') && ['3001', '8080'].includes(u.port);
    } catch {
      return false;
    }
  };

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url && url.startsWith('https://')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    if (!isAllowedAppUrl(navigationUrl)) {
      event.preventDefault();
      logMain(`Blocked external navigation attempt to: ${navigationUrl}`);
    }
  });

  if (app.isPackaged) {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      const key = String(input.key || '').toUpperCase();
      if (key === 'F12' || ((input.control || input.meta) && input.shift && (key === 'I' || key === 'J' || key === 'C'))) {
        event.preventDefault();
      }
    });
  }

  // Close (or quit) asks the renderer first: unsaved work gets the Save / Don't save / Stay prompt.
  // The window only closes after the user decides, then the normal behaviour runs (tray or quit).
  mainWindow.on('close', (event) => {
    if (closeApproved) {
      closeApproved = false;
      if (!isQuitting) {
        event.preventDefault();
        mainWindow.hide();
        logMain('mainWindow close intercepted: minimized to background System Tray.');
        return false;
      }
      logMain('mainWindow closing for app quit.');
      return;
    }
    const wc = mainWindow.webContents;
    if (wc.isDestroyed() || wc.isCrashed()) return; // renderer gone: nothing to ask
    event.preventDefault();
    wc.send('app_close_request', { quit: isQuitting }); // renderer shares one open prompt across repeated requests
    return false;
  });

  try {
    const baseUrl = await getFrontendBaseUrl();
    logMain(`Loading mainWindow from: ${baseUrl}`);
    if (baseUrl.startsWith('file://')) {
      await mainWindow.loadFile(path.join(__dirname, 'dist/index.html'));
    } else {
      await mainWindow.loadURL(baseUrl);
    }
    logMain('mainWindow loaded successfully');
  } catch (error) {
    logMain(`Failed to start app: ${error.stack || error.message}`);
    const logFilePath = path.join(app.getPath('userData'), 'backend.log');
    const mainLogFilePath = path.join(app.getPath('userData'), 'main.log');
    let logSnippet = 'No backend log file found.';
    let mainLogSnippet = 'No main log file found.';
    try {
      if (fs.existsSync(logFilePath)) {
        logSnippet = fs.readFileSync(logFilePath, 'utf8').slice(-1500); // last 1500 chars
      }
    } catch (e) {
      logSnippet = `Could not read log file: ${e.message}`;
    }
    try {
      if (fs.existsSync(mainLogFilePath)) {
        mainLogSnippet = fs.readFileSync(mainLogFilePath, 'utf8').slice(-1500); // last 1500 chars
      }
    } catch (e) {
      mainLogSnippet = `Could not read main log file: ${e.message}`;
    }
    dialog.showErrorBox(
      'Application Failed to Start',
      `Could not load the application.\n\nError: ${error.message}\nWorking directory: ${__dirname}\n\n--- ELECTRON MAIN LOGS ---\n${mainLogSnippet}\n\n--- BACKEND LOGS ---\n${logSnippet}`
    );
    app.quit();
  }

  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
    console.error('Web content failed to load:', errorCode, errorDescription);
  });

  mainWindow.webContents.on('crashed', () => {
    console.error('Web contents crashed');
  });
  
  mainWindow.webContents.on('console-message', (_event, level, message) => {
    console.log(`Renderer console [${level}]: ${message}`);
  });
  
  mainWindow.webContents.on('did-finish-load', () => {
    console.log('Web content loaded successfully');
  });
}

function updateTrayContextMenu() {
  if (!tray) return;
  try {
    const loginSettings = app.getLoginItemSettings();
    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Open AUDIT WITH VASWANI',
        click: () => {
          if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            if (!mainWindow.isVisible()) mainWindow.show();
            mainWindow.focus();
          }
        }
      },
      { type: 'separator' },
      {
        label: 'Start with Windows (Background)',
        type: 'checkbox',
        checked: loginSettings.openAtLogin,
        click: (menuItem) => {
          app.setLoginItemSettings({
            openAtLogin: menuItem.checked,
            openAsHidden: true,
            args: ['--hidden']
          });
          logMain(`System Tray context menu: openAtLogin set to ${menuItem.checked}`);
        }
      },
      { type: 'separator' },
      {
        label: 'Quit Completely',
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ]);
    tray.setContextMenu(contextMenu);
  } catch (err) {
    logMain(`updateTrayContextMenu error: ${err.message}`);
  }
}

function createTray() {
  if (tray) return;
  const iconPath = getAppIconPath();
  if (!iconPath) {
    logMain('Warning: No icon available for System Tray');
    return;
  }

  try {
    tray = new Tray(iconPath);
    tray.setToolTip('AUDIT WITH VASWANI — Enterprise Compliance & Sourav AI');
    updateTrayContextMenu();

    tray.on('double-click', () => {
      if (mainWindow) {
        if (mainWindow.isVisible()) {
          mainWindow.hide();
        } else {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
      }
    });

    logMain('System Tray created successfully');
  } catch (err) {
    logMain(`createTray error: ${err.message}`);
  }
}

let cachedHardwareDeviceId = null;

function getPrimaryMacAddress() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (!iface.internal && iface.mac && iface.mac !== '00:00:00:00:00:00') {
        return iface.mac;
      }
    }
  }
  return 'NO-MAC';
}

function getWindowsMachineGuid() {
  if (process.platform !== 'win32') return '';
  try {
    const out = execFileSync(
      'reg',
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
      { encoding: 'utf8', timeout: 1500, windowsHide: true }
    );
    const match = out.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
    return match ? match[1].trim() : '';
  } catch (e) {
    return '';
  }
}

function getHardwareDeviceId() {
  if (cachedHardwareDeviceId) return cachedHardwareDeviceId;
  const machineGuid = getWindowsMachineGuid();
  const cpuModel = (os.cpus() && os.cpus()[0] && os.cpus()[0].model) || '';
  const components = [
    machineGuid,
    os.hostname(),
    os.platform(),
    os.arch(),
    cpuModel,
    String(os.totalmem()),
    getPrimaryMacAddress()
  ].join('|');
  const digest = crypto.createHash('sha256').update(components).digest('hex');
  cachedHardwareDeviceId = `hw_${digest.slice(0, 24)}`;
  return cachedHardwareDeviceId;
}

function runStartupIntegrityCheck() {
  const shouldVerify = app.isPackaged || process.env.VERIFY_INTEGRITY === '1';
  if (!shouldVerify) return true;

  try {
    const publicKeyPem = require('./integrityPublicKey.cjs');
    const result = verifyIntegrityManifest({
      baseDir: __dirname,
      manifestPath: path.join(__dirname, 'integrity.manifest.json'),
      publicKeyPem
    });
    if (!result.ok) {
      logMain(`SECURITY INTEGRITY FAILURE: ${result.reason}`);
      dialog.showErrorBox(
        'Security Integrity Check Failed',
        `Application files failed cryptographic verification (${result.reason}). Please reinstall an official copy.`
      );
      return false;
    }
    logMain(`Integrity check passed (${result.verifiedFiles.length} protected files verified).`);
    return true;
  } catch (err) {
    logMain(`SECURITY INTEGRITY ERROR: ${err.message}`);
    dialog.showErrorBox(
      'Security Integrity Check Failed',
      `Could not verify application integrity (${err.message}). Please reinstall an official copy.`
    );
    return false;
  }
}

app.whenReady().then(async () => {
  logMain('app.whenReady triggered');

  if (!runStartupIntegrityCheck()) {
    app.quit();
    return;
  }
  
  let serverJsPath = path.join(__dirname, 'server.obfuscated.cjs');
  logMain(`Checking for server.obfuscated.cjs at: ${serverJsPath}`);
  let exists = fs.existsSync(serverJsPath);
  logMain(`server.obfuscated.cjs exists: ${exists}`);
  if (!exists && !app.isPackaged) {
    serverJsPath = path.join(__dirname, 'server.js');
    logMain(`Checking for server.js at: ${serverJsPath}`);
    exists = fs.existsSync(serverJsPath);
    logMain(`server.js exists: ${exists}`);
  }
  
  const modeFilePath = path.join(app.getPath('userData'), 'app_mode.json');
  let appMode = 'server';
  if (fs.existsSync(modeFilePath)) {
    try { 
      appMode = JSON.parse(fs.readFileSync(modeFilePath)).mode; 
      logMain(`Loaded appMode from config: ${appMode}`);
    } catch (e) {
      logMain(`Error parsing app_mode.json: ${e.message}`);
    }
  } else {
    logMain(`app_mode.json not found, defaulting appMode to: ${appMode}`);
  }
  
  currentAppMode = appMode;

  if (appMode !== 'client' && exists) {
    const dataRoot = await ensureDataRoot();
    if (!dataRoot) {
      logMain('No data folder chosen. Quitting.');
      app.quit();
      return;
    }
    moveDatabaseIfNeeded();
    logMain('Triggering startBackendServer...');
    startBackendServer(serverJsPath);
  } else if (appMode === 'client') {
    logMain('Running in CLIENT mode. Backend server bypassed.');
  } else {
    logMain(`Error: Backend server script not found! Path check was: ${serverJsPath}`);
  }

  createTray();
  await createWindow(currentAppMode);

  // Initialize updater after window is ready
  initializeUpdater();
  
  // Check for updates after window opens
  if (autoUpdater) {
    setTimeout(() => {
      try {
        autoUpdater.checkForUpdatesAndNotify().catch(err => {
          console.error('Error checking for updates:', err);
        });
      } catch (err) {
        console.error('Synchronous error checking for updates:', err);
      }
    }, 3000);
  }
});

ipcMain.handle('select_folder', async (_event, defaultPath) => {
  const win = BrowserWindow.getFocusedWindow() || mainWindow;
  const options = {
    title: 'Select Centralized Returns & Client Storage Folder',
    properties: ['openDirectory', 'createDirectory']
  };
  if (defaultPath && typeof defaultPath === 'string') {
    const clean = defaultPath.replace(/^["']|["']$/g, '').trim();
    if (fs.existsSync(clean)) options.defaultPath = clean;
  }
  const result = await dialog.showOpenDialog(win, options);
  if (!result.canceled && result.filePaths && result.filePaths.length > 0) {
    return { success: true, folderPath: result.filePaths[0] };
  }
  return { success: false, canceled: true };
});

ipcMain.handle('check_for_updates', () => {
  if (!autoUpdater) return null;
  try {
    return autoUpdater.checkForUpdates();
  } catch (err) {
    console.error('Error in manual update check:', err);
    return null;
  }
});

ipcMain.handle('download_update', () => {
  if (!autoUpdater) return null;
  return autoUpdater.downloadUpdate();
});

ipcMain.handle('restart_app', () => {
  if (autoUpdater) {
    autoUpdater.quitAndInstall();
  }
});

ipcMain.handle('get_app_mode', () => {
  const modeFilePath = path.join(app.getPath('userData'), 'app_mode.json');
  if (fs.existsSync(modeFilePath)) {
    try { 
      const mode = JSON.parse(fs.readFileSync(modeFilePath)).mode;
      if (mode) return mode;
    } catch (e) {}
  }
  return 'server';
});

ipcMain.handle('set_app_mode', (event, mode) => {
  const modeFilePath = path.join(app.getPath('userData'), 'app_mode.json');
  fs.writeFileSync(modeFilePath, JSON.stringify({ mode }));
  
  // Kill backend if switching to client or null (factory reset)
  if ((mode === 'client' || mode === null) && backendProcess) {
    backendProcess.kill();
    backendProcess = null;
    console.log('Backend process killed due to mode switch to', mode);
  }
  
  // Start backend if switching to server and it's not running
  if (mode === 'server' && !backendProcess) {
    let serverJsPath = path.join(__dirname, 'server.obfuscated.cjs');
    if (!fs.existsSync(serverJsPath) && !app.isPackaged) {
      serverJsPath = path.join(__dirname, 'server.js');
    }
    if (fs.existsSync(serverJsPath)) {
      console.log('Dynamically starting backend server process...');
      startBackendServer(serverJsPath);
    }
  }
  
  return true;
});

ipcMain.handle('get_device_id', () => {
  return getHardwareDeviceId();
});

ipcMain.handle('get_system_info', () => {
  try {
    return {
      hostname: os.hostname(),
      username: os.userInfo().username,
      platform: os.platform(),
      deviceId: getHardwareDeviceId()
    };
  } catch (e) {
    return {
      hostname: os.hostname() || 'PC',
      username: 'User',
      platform: process.platform,
      deviceId: getHardwareDeviceId()
    };
  }
});

ipcMain.handle('save_activation_info', (event, info) => {
  try {
    const userDataDir = app.getPath('userData');
    const appDir = path.dirname(process.execPath);
    
    // Save activation_info.json in AppData
    const actPathUserData = path.join(userDataDir, 'activation_info.json');
    fs.writeFileSync(actPathUserData, JSON.stringify(info, null, 2));
    
    // Save activation_info.json in installation directory (appDir) if writable
    try {
      const actPathApp = path.join(appDir, 'activation_info.json');
      fs.writeFileSync(actPathApp, JSON.stringify(info, null, 2));
    } catch(e) {}

    // Define the PowerShell script contents
    const psScript = `$actFile = Join-Path $PSScriptRoot "activation_info.json"
if (-Not (Test-Path $actFile)) {
    $actFile = Join-Path $env:APPDATA "AUDIT WITH VASWANI\\activation_info.json"
}
if (-Not (Test-Path $actFile)) {
    $actFile = Join-Path $env:APPDATA "RECO WITH VASWANI\\activation_info.json"
}
if (-Not (Test-Path $actFile)) {
    $actFile = Join-Path $env:APPDATA "com.vite.react.shadcn.ts\\activation_info.json"
}
if (Test-Path $actFile) {
    try {
        $info = Get-Content $actFile -Raw | ConvertFrom-Json
        if ($info.serial_key) {
            $body = @{
                fields = @{
                    device_id = @{ nullValue = $null }
                    bound_mac = @{ nullValue = $null }
                }
            } | ConvertTo-Json -Compress
            Invoke-RestMethod -Method Patch -Uri "https://firestore.googleapis.com/v1/projects/reco-vaswani-license/databases/(default)/documents/serial_keys/$($info.serial_key)?updateMask.fieldPaths=device_id&updateMask.fieldPaths=bound_mac" -ContentType "application/json" -Body $body -ErrorAction SilentlyContinue | Out-Null
        }
        if ($info.user_doc_id) {
            $body = @{
                fields = @{
                    device_id = @{ nullValue = $null }
                    status = @{ stringValue = "offline" }
                }
            } | ConvertTo-Json -Compress
            Invoke-RestMethod -Method Patch -Uri "https://firestore.googleapis.com/v1/projects/reco-vaswani-license/databases/(default)/documents/network_users/$($info.user_doc_id)?updateMask.fieldPaths=device_id&updateMask.fieldPaths=status" -ContentType "application/json" -Body $body -ErrorAction SilentlyContinue | Out-Null
        }
    } catch {}
}`;

    // Save uninstall_unbind.ps1 in installation directory (appDir)
    try {
      const psPathApp = path.join(appDir, 'uninstall_unbind.ps1');
      fs.writeFileSync(psPathApp, psScript);
    } catch(e) {}
    
    // Also save in AppData for backup
    try {
      const psPathUserData = path.join(userDataDir, 'uninstall_unbind.ps1');
      fs.writeFileSync(psPathUserData, psScript);
    } catch(e) {}

    return true;
  } catch(err) {
    console.error("save_activation_info error:", err);
    return false;
  }
});

ipcMain.handle('scan_network', async () => {
  return new Promise((resolve) => {
    const interfaces = os.networkInterfaces();
    let localIp = null;
    let subnet = null;
    
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (!iface.internal && iface.family === 'IPv4') {
                localIp = iface.address;
                const parts = localIp.split('.');
                subnet = `${parts[0]}.${parts[1]}.${parts[2]}`;
                break;
            }
        }
        if (subnet) break;
    }

    if (!subnet) return resolve(null);

    let activeServers = [];
    let pending = 255;
    let timeout = setTimeout(() => resolve(activeServers[0] || null), 3000);

    const checkDone = () => {
      pending--;
      if (pending === 0) {
        clearTimeout(timeout);
        resolve(activeServers[0] || null);
      }
    };

    const pingHost = (i) => {
      const ip = `${subnet}.${i}`;
      const req = http.get(`http://${ip}:3001/api/ping`, { timeout: 1000 }, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            const json = JSON.parse(data);
            if (json.isServer) activeServers.push({ ip, pcName: json.pcName });
          } catch (e) {}
          checkDone();
        });
      }).on('error', () => checkDone()).on('timeout', () => { req.destroy(); checkDone(); });
    };

    // Stagger in batches of 30 to prevent socket flood spikes
    const BATCH_SIZE = 30;
    for (let batch = 0; batch < Math.ceil(255 / BATCH_SIZE); batch++) {
      setTimeout(() => {
        const start = batch * BATCH_SIZE + 1;
        const end = Math.min(255, start + BATCH_SIZE - 1);
        for (let i = start; i <= end; i++) {
          pingHost(i);
        }
      }, batch * 40);
    }
  });
});

// --- Tally Integration ---
ipcMain.handle('fetch_tally_data', async (event, params) => {
  const { port = 9000, xmlPayload } = params || {};
  const p = parseInt(port, 10);
  if (isNaN(p) || p < 9000 || p > 9010) {
    throw new Error('Invalid Tally port');
  }
  if (!xmlPayload || typeof xmlPayload !== 'string') {
    return Promise.reject('Invalid or missing xmlPayload string');
  }
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'localhost',
      port: p,
      path: '/',
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml;charset=utf-8',
        'Content-Length': Buffer.byteLength(xmlPayload)
      }
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => { resolve(data); });
    });

    req.on('error', (e) => {
      console.error(`Tally request error: ${e.message}`);
      reject(e.message);
    });

    req.write(xmlPayload);
    req.end();
  });
});

// --- Windows Auto-Start & Desktop Copilot IPC ---
ipcMain.handle('get_startup_settings', () => {
  try {
    const settings = app.getLoginItemSettings();
    return {
      openAtLogin: settings.openAtLogin,
      openAsHidden: settings.openAsHidden
    };
  } catch (err) {
    return { openAtLogin: false, openAsHidden: false };
  }
});

ipcMain.handle('set_startup_settings', (_event, enabled) => {
  try {
    app.setLoginItemSettings({
      openAtLogin: !!enabled,
      openAsHidden: true,
      args: ['--hidden']
    });
    logMain(`set_startup_settings: openAtLogin set to ${!!enabled}`);
    updateTrayContextMenu();
    return { success: true, openAtLogin: !!enabled };
  } catch (err) {
    logMain(`set_startup_settings failed: ${err.message}`);
    return { success: false, error: err.message };
  }
});

ipcMain.on('resize_copilot', () => {});
ipcMain.on('toggle_copilot', () => {});

ipcMain.on('navigate_app', (_event, data) => {
  logMain(`navigate_app bridge invoked: ${JSON.stringify(data)}`);
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('app_navigate', data);
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  try {
    globalShortcut.unregisterAll();
  } catch (e) {}
});

// Backend stops only when the quit really goes ahead (a "Stay" at the close prompt cancels it)
app.on('will-quit', () => {
  try {
    globalShortcut.unregisterAll();
  } catch (e) {}
  if (backendProcess) backendProcess.kill();
});

ipcMain.on('app_close_response', (_event, response = {}) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!response.proceed) {
    if (response.quit) isQuitting = false; // quit cancelled: later window close must hide to tray again
    return;
  }
  closeApproved = true;
  mainWindow.close();
});

app.on('window-all-closed', () => {
  // If tray is active on Windows, do NOT quit on window close — keep running in background!
  if (isQuitting || process.platform === 'darwin') {
    if (backendProcess) backendProcess.kill();
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
