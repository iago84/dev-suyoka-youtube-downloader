const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');

// SDK de licencias y actualizaciones (license.naira-studio.com/SDK/electron/)
const { LicenseManager, verifyTokenOffline } = require(path.join(__dirname, 'naira-license-sdk', 'license-manager.js'));
const { UpdateManager } = require(path.join(__dirname, 'naira-license-sdk', 'update-manager.js'));


let mainWindow;
const APP_NAME = 'SUYOKA Youtube Downloader';
const APP_VERSION = '1.0.0';

const APP_SLUG = 'suyoka-youtube-downloader';
const NAIRA_LICENSE_PUBLIC_KEY = process.env.NAIRA_LICENSE_PUBLIC_KEY || 'p_4KMgnq4SmrbU5K_zO6I3YJ5Q4yTIUV6evG9wWX590';
const NAIRA_LICENSE_URL = process.env.NAIRA_LICENSE_URL || 'http://127.0.0.1:8057';

const licenseManager = new LicenseManager({
  product: APP_SLUG,
  serviceUrl: NAIRA_LICENSE_URL,
  appVersion: '1.0.0',
  publicKey: NAIRA_LICENSE_PUBLIC_KEY,
});

const updateManager = new UpdateManager({
  product: APP_SLUG,
  currentVersion: '1.0.0',
  mode: 'notify',
  serviceUrl: NAIRA_LICENSE_URL,
  getLicenseToken: () => licenseManager.getToken(),
  locale: 'es',
});


function createWindow() {
    Menu.setApplicationMenu(null);

    mainWindow = new BrowserWindow({
        width: 1200,
        height: 750,
        minWidth: 900,
        minHeight: 600,
        icon: path.join(__dirname, 'assets', 'icons', 'icon.png'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false
        },
        titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
        frame: false,
        backgroundColor: '#0a0a0f'
    });

    mainWindow.loadFile(path.join(__dirname, 'html', 'index.html'));
    mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

const ACTIVE_DOWNLOADS = new Map();

function resolveYtdlp() {
    const candidates = [
        path.join(process.resourcesPath, 'yt-dlp', 'yt-dlp.exe'),
        path.join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'yt-dlp', 'yt-dlp.exe'),
        path.join(__dirname, 'resources', 'yt-dlp', 'yt-dlp.exe'),
        path.join(__dirname, '..', 'resources', 'yt-dlp', 'yt-dlp.exe'),
        path.join(process.resourcesPath, 'yt-dlp.exe'),
        path.join(__dirname, 'resources', 'yt-dlp.exe'),
        'yt-dlp',
        'python',
        'python3'
    ];

    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return candidate;
        }
    }

    return 'yt-dlp';
}

function getYtdlpDir() {
    const candidates = [
        path.join(process.resourcesPath, 'yt-dlp'),
        path.join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'yt-dlp'),
        path.join(__dirname, 'resources', 'yt-dlp'),
        path.join(__dirname, '..', 'resources', 'yt-dlp')
    ];

    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return candidate;
        }
    }

    return null;
}

ipcMain.handle('dl:start', async (event, task) => {
    const taskId = task.taskId || `task_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    
    const ytdlpBinary = resolveYtdlp();
    const ytdlpDir = getYtdlpDir();
    const outdir = task.outdir || path.join(app.getPath('home'), 'Downloads');
    const outputTemplate = task.outputTemplate || '%(title)s.%(ext)s';
    const outputArg = path.join(outdir, outputTemplate);

    if (!fs.existsSync(outdir)) {
        fs.mkdirSync(outdir, { recursive: true });
    }

    const args = [
        '-o', outputArg,
        '--no-playlist', !task.playlist,
        '--progress', '--newline',
        '--retries', '3',
        '--fragment-retries', '3',
        '--continue',
    ];

    if (task.playlist) {
        args.push('--ignore-errors');
    }

    if (task.playlist && task.playlistItems) {
        args.push('--playlist-items', task.playlistItems);
    }
    if (task.rateLimitKbps && task.rateLimitKbps > 0) {
        args.push('--limit-rate', `${task.rateLimitKbps}k`);
    }

    if (task.mode === 'video') {
        let format = task.videoFormat || 'best';
        if (format === 'mp4') format = 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best';
        else if (format === 'webm') format = 'bestvideo[ext=webm]+bestaudio[ext=webm]/best[ext=webm]/best';
        else if (format === '1080p') format = 'bestvideo[height<=1080]+bestaudio/best[height<=1080]';
        else if (format === '720p') format = 'bestvideo[height<=720]+bestaudio/best[height<=720]';
        else if (format === '480p') format = 'bestvideo[height<=480]+bestaudio/best[height<=480]';
        else if (format === '1440p') format = 'bestvideo[height<=1440]+bestaudio/best[height<=1440]';
        else if (format === '4k') format = 'bestvideo[height<=2160]+bestaudio/best[height<=2160]';
        args.push('--format', format);
        if (['mp4', 'webm'].includes(task.videoFormat)) {
            args.push('--merge-output-format', task.videoFormat);
        }
    } else {
        args.push('--format', 'bestaudio/best');
        args.push('--extract-audio', 'true');
        args.push('--audio-format', task.audioFormat || 'mp3');
        args.push('--audio-quality', '0');
        if (task.audioFormat === 'mp3' || task.audioFormat === 'aac') {
            const bitrate = task.audioBitrate || 192;
            args.push('--audio-bitrate', String(bitrate));
        }
        args.push('--postprocessor-args', JSON.stringify([
            '-ar', String(task.audioSampleRate || 44100),
            '-ac', String(task.audioChannels || 2)
        ]));
    }

    args.push('--extractor-args', 'youtube:player_client=android,web');
    args.push(task.url);

    const isPython = ytdlpBinary === 'python' || ytdlpBinary === 'python3';
    
    mainWindow.webContents.send('dl:log', { taskId, message: `Starting: ${ytdlpBinary} ${args.join(' ')}\n` });

    const child = spawn(ytdlpBinary, isPython ? ['-m', 'yt_dlp', ...args] : args, {
        cwd: ytdlpDir || outdir,
        shell: false,
        env: {
            ...process.env,
            PATH: ytdlpDir ? (process.env.PATH || '') + path.delimiter + ytdlpDir : process.env.PATH
        }
    });

    ACTIVE_DOWNLOADS.set(taskId, child);

    child.stdout.on('data', (data) => {
        const lines = data.toString().split('\n');
        for (const line of lines) {
            if (line.includes('[download]')) {
                const progress = parseProgress(line);
                if (progress) {
                    mainWindow.webContents.send('dl:progress', { taskId, ...progress });
                }
            }
            if (line.includes('[ExtractAudio]') || line.includes('[Merger]')) {
                mainWindow.webContents.send('dl:progress', { taskId, percent: 100, speed: 0, eta: '0:00', status: 'processing' });
            }
        }
    });

    child.stderr.on('data', (data) => {
        const msg = data.toString();
        mainWindow.webContents.send('dl:log', { taskId, message: msg });
    });

    child.on('close', (code) => {
        ACTIVE_DOWNLOADS.delete(taskId);
        const success = code === 0;
        mainWindow.webContents.send('dl:finished', { taskId, success, code });
    });

    return { taskId, started: true, binary: ytdlpBinary };
});

ipcMain.handle('dl:cancel', async (event, taskId) => {
    const child = ACTIVE_DOWNLOADS.get(taskId);
    if (child) {
        child.kill('SIGTERM');
        ACTIVE_DOWNLOADS.delete(taskId);
        return { success: true };
    }
    return { success: false, error: 'Task not found' };
});

ipcMain.handle('dl:open-folder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
        properties: ['openDirectory']
    });
    if (result.canceled) return { success: false, canceled: true };
    return { success: true, path: result.filePaths[0] };
});

ipcMain.handle('app:get-info', () => {
    return {
        name: APP_NAME,
        version: APP_VERSION,
        platform: process.platform,
        arch: process.arch
    };
});

ipcMain.handle('app:get-default-path', () => {
    return app.getPath('downloads');
});

ipcMain.handle('app:check-ytdlp', async () => {
    const ytdlpBinary = resolveYtdlp();
    const ytdlpDir = getYtdlpDir();

    try {
        const result = await new Promise((resolve) => {
            const args = ['--version'];
            const isPython = ytdlpBinary === 'python' || ytdlpBinary === 'python3';
            const check = spawn(ytdlpBinary, isPython ? ['-m', 'yt_dlp', '--version'] : args, {
                cwd: ytdlpDir || app.getPath('home'),
                env: {
                    ...process.env,
                    PATH: ytdlpDir ? (process.env.PATH || '') + path.delimiter + ytdlpDir : process.env.PATH
                }
            });
            let output = '';
            check.stdout.on('data', (d) => { output += d.toString(); });
            check.on('close', (code) => resolve({ code, output }));
            setTimeout(() => { check.kill(); resolve({ code: -1, output: '' }); }, 5000);
        });
        
        if (result.code === 0) {
            return { installed: true, version: result.output.trim(), path: ytdlpBinary };
        }
        
        return { installed: false, version: null, path: ytdlpBinary };
    } catch {
        return { installed: false, version: null, path: ytdlpBinary };
    }
});

ipcMain.handle('app:minimize', () => {
    mainWindow?.minimize();
});

ipcMain.handle('app:maximize', () => {
    if (mainWindow?.isMaximized()) {
        mainWindow.unmaximize();
    } else {
        mainWindow?.maximize();
    }
});

ipcMain.handle('app:close', () => {
    mainWindow?.close();
});

function parseProgress(line) {
    const m = line.match(/\[download\]\s+([\d.]+)%\s+of\s+[\d.]+\w+\s+at\s+([\d.]+\w+\/s)?\s+ETA\s+([\d:]+)/);
    if (m) {
        return { percent: parseFloat(m[1]), speed: parseSpeed(m[2]), eta: m[3] };
    }
    return null;
}

function parseSpeed(str) {
    if (!str) return 0;
    const m = str.match(/([\d.]+)\s*(\w+\/s)/);
    if (!m) return 0;
    const val = parseFloat(m[1]);
    const unit = m[2].toLowerCase();
    const map = { 'b/s': 1, 'kb/s': 1024, 'mb/s': 1024*1024, 'gb/s': 1024*1024*1024 };
    return val * (map[unit] || 1);
}


// --- IPC: Licencias (servidor license.naira-studio.com) ---
ipcMain.handle('license:activate', async (event, licenseKey) => {
    try {
      const result = await licenseManager.activate(licenseKey);
      return { success: true, valid: true, entitlements: result.entitlements || [] };
    } catch (err) {
      return { success: false, error: err.message || String(err) };
    }
});

ipcMain.handle('license:validate', async () => {
    try {
      const offline = licenseManager.statusOffline();
      if (offline.valid) {
        return { valid: true, source: 'offline', features: offline.features || [], updatesUntil: offline.updatesUntil, minVersion: offline.minVersion };
      }
      const online = await licenseManager.validate();
      return { valid: online.valid, source: 'online', reason: online.reason, features: online.features || [], entitlements: online.entitlements || [], update: online.update };
    } catch (err) {
      const offline = licenseManager.statusOffline();
      return { valid: offline.valid, source: 'offline-fallback', reason: offline.reason || err.message, features: offline.features || [] };
    }
});

ipcMain.handle('license:status-offline', () => {
    return licenseManager.statusOffline();
});

ipcMain.handle('license:get-token', () => {
    return { token: licenseManager.getToken() || null };
});

// --- IPC: Actualizaciones ---
ipcMain.handle('updates:check', async () => {
    try {
      const decision = await updateManager.check();
      return decision;
    } catch (err) {
      return { state: 'error', error: err.message || String(err) };
    }
});



