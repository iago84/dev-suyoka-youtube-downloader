let downloadQueue = [];
let activeDownloads = new Map();
let currentMode = 'video';
let downloadIdCounter = 0;

document.addEventListener('DOMContentLoaded', async () => {
    loadSettings();
    
    const outdirInput = document.getElementById('output-folder');
    if (!outdirInput.value) {
        try {
            const defaultPath = await window.suyoka.app.getDefaultPath();
            outdirInput.value = defaultPath;
        } catch (e) {
            outdirInput.value = 'Downloads';
        }
    }
    
    checkYtdlp();
    renderQueue();
    setupDragAndDrop();
    setupBitrateToggle();

    document.getElementById('playlist-mode').addEventListener('change', (e) => {
        document.getElementById('playlist-items').disabled = !e.target.checked;
    });
});

function setupDragAndDrop() {
    const urlInput = document.getElementById('url-input');
    
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        urlInput.addEventListener(eventName, preventDefaults, false);
    });

    function preventDefaults(e) {
        e.preventDefault();
        e.stopPropagation();
    }

    urlInput.addEventListener('drop', (e) => {
        const files = e.dataTransfer.files;
        if (files.length > 0 && files[0].type === 'text/plain') {
            const reader = new FileReader();
            reader.onload = (e) => {
                urlInput.value = e.target.result.trim();
                urlInput.classList.add('highlight');
                setTimeout(() => urlInput.classList.remove('highlight'), 1000);
            };
            reader.readAsText(files[0]);
        }
    });
}

function setupBitrateToggle() {
    const bitrateSelect = document.getElementById('audio-bitrate');
    const customInput = document.getElementById('audio-bitrate-custom');
    
    bitrateSelect.addEventListener('change', () => {
        if (bitrateSelect.value === 'custom') {
            customInput.classList.remove('hidden');
            customInput.focus();
        } else {
            customInput.classList.add('hidden');
        }
    });
}

async function checkYtdlp() {
    const badge = document.getElementById('ytdlp-status');
    const heroStatus = document.getElementById('ytdlp-status-hero');
    try {
        const status = await window.suyoka.app.checkYtdlp();
        if (status.installed) {
            badge.textContent = `yt-dlp ${status.version || ''}`;
            badge.classList.add('ready');
            badge.title = 'yt-dlp installed';
            
            if (heroStatus) {
                heroStatus.querySelector('.status-text').textContent = `yt-dlp ${status.version || 'ready'}`;
                heroStatus.classList.add('ready');
            }
        } else {
            badge.textContent = 'yt-dlp not found';
            badge.classList.add('error');
            badge.title = 'Install yt-dlp and Python to enable downloads';
            
            if (heroStatus) {
                heroStatus.querySelector('.status-text').textContent = 'yt-dlp not found';
                heroStatus.classList.add('error');
            }
        }
    } catch (e) {
        badge.textContent = 'yt-dlp check failed';
        badge.classList.add('error');
        badge.title = String(e);
        
        if (heroStatus) {
            heroStatus.querySelector('.status-text').textContent = 'Check failed';
            heroStatus.classList.add('error');
        }
    }
}

function setMode(mode) {
    currentMode = mode;
    document.querySelectorAll('.mode-tab').forEach(tab => {
        const isActive = tab.dataset.mode === mode;
        tab.classList.toggle('active', isActive);
        tab.setAttribute('aria-pressed', String(isActive));
    });
    document.getElementById('video-options').classList.toggle('hidden', mode !== 'video');
    document.getElementById('audio-options').classList.toggle('hidden', mode !== 'audio');
}

function toggleTheme() {
    const body = document.body;
    body.classList.toggle('light-theme');
    localStorage.setItem('suyoka-ytdl-theme', body.classList.contains('light-theme') ? 'light' : 'dark');
}

async function pasteFromClipboard() {
    try {
        const text = await navigator.clipboard.readText();
        const urlInput = document.getElementById('url-input');
        urlInput.value = text;
        urlInput.classList.add('highlight');
        setTimeout(() => urlInput.classList.remove('highlight'), 1000);
    } catch (e) {
        alert('Could not access clipboard. Please paste manually.');
    }
}

async function selectFolder() {
    const result = await window.suyoka.dialog.openFolder();
    if (result.success) {
        document.getElementById('output-folder').value = result.path;
        saveSettings();
    }
}

function getTaskFromUI() {
    const url = document.getElementById('url-input').value.trim();
    if (!url) {
        alert('Please enter a URL');
        return null;
    }

    const outdir = document.getElementById('output-folder').value || 'Downloads';
    
    let audioBitrate = 192;
    const bitrateSelect = document.getElementById('audio-bitrate');
    if (bitrateSelect.value === 'custom') {
        audioBitrate = parseInt(document.getElementById('audio-bitrate-custom').value) || 192;
    } else {
        audioBitrate = parseInt(bitrateSelect.value) || 192;
    }
    
    return {
        url,
        mode: currentMode,
        videoFormat: document.getElementById('video-format').value,
        audioFormat: document.getElementById('audio-format').value,
        audioBitrate: audioBitrate,
        audioSampleRate: parseInt(document.getElementById('audio-sample-rate').value) || 44100,
        audioChannels: 2,
        playlist: document.getElementById('playlist-mode').checked,
        playlistItems: document.getElementById('playlist-items').value,
        outputTemplate: document.getElementById('output-template').value,
        outdir,
        concurrent: parseInt(document.getElementById('concurrent').value) || 2,
        rateLimitKbps: 0
    };
}

function addToQueue() {
    const task = getTaskFromUI();
    if (!task) return;

    const item = {
        id: `dl_${++downloadIdCounter}`,
        ...task,
        status: 'pending',
        progress: 0,
        speed: 0,
        eta: '--',
        title: task.url,
        addedAt: Date.now()
    };

    downloadQueue.push(item);
    document.getElementById('url-input').value = '';
    renderQueue();
    saveSettings();
}

async function downloadNow() {
    const task = getTaskFromUI();
    if (!task) return;

    const item = {
        id: `dl_${++downloadIdCounter}`,
        ...task,
        status: 'pending',
        progress: 0,
        speed: 0,
        eta: '--',
        title: task.url,
        addedAt: Date.now()
    };

    downloadQueue.push(item);
    document.getElementById('url-input').value = '';
    renderQueue();
    saveSettings();
    
    await startQueue();
}

async function startQueue() {
    const pending = downloadQueue.filter(item => item.status === 'pending');
    const activeCount = activeDownloads.size;
    const maxConcurrent = parseInt(document.getElementById('concurrent').value) || 2;
    
    const canStart = Math.max(0, maxConcurrent - activeCount);
    const toStart = pending.slice(0, canStart);

    for (const item of toStart) {
        await startDownload(item);
    }
}

async function startDownload(item) {
    item.status = 'downloading';
    renderQueue();

    try {
        const result = await window.suyoka.dl.start({
            taskId: item.id,
            ...item
        });

        if (result && result.started) {
            activeDownloads.set(item.id, result.taskId || item.id);
            
            const removeProgress = window.suyoka.dl.onProgress((data) => {
                if (data.taskId === item.id) {
                    item.progress = Math.min(100, Math.max(0, data.percent || 0));
                    item.speed = data.speed || 0;
                    item.eta = data.eta || '--';
                    if (data.status === 'processing') {
                        item.status = 'processing';
                        item.progress = 100;
                    }
                    renderQueue();
                }
            });

            const removeFinished = window.suyoka.dl.onFinished((data) => {
                if (data.taskId === item.id) {
                    activeDownloads.delete(item.id);
                    if (data.success) {
                        item.status = 'completed';
                        item.progress = 100;
                        item.speed = 0;
                        item.eta = '0:00';
                    } else {
                        item.status = 'error';
                    }
                    renderQueue();
                }
                if (typeof removeProgress === 'function') removeProgress();
                if (typeof removeFinished === 'function') removeFinished();
            });
        } else {
            item.status = 'error';
            renderQueue();
        }
    } catch (e) {
        item.status = 'error';
        renderQueue();
    }
}

async function cancelSelected() {
    const selected = getSelectedItems();
    for (const item of selected) {
        if (item.status === 'downloading' || item.status === 'processing') {
            try {
                await window.suyoka.dl.cancel(item.id);
            } catch (e) {
                // ignore cancel errors
            }
            activeDownloads.delete(item.id);
        }
        item.status = 'cancelled';
    }
    renderQueue();
}

function clearCompleted() {
    downloadQueue = downloadQueue.filter(item => 
        item.status !== 'completed' && item.status !== 'cancelled'
    );
    renderQueue();
}

function getSelectedItems() {
    return downloadQueue.filter(item => {
        const el = document.getElementById(`dl-item-${item.id}`);
        return el && el.classList.contains('selected');
    });
}

function renderQueue() {
    const list = document.getElementById('queue-list');
    const empty = document.getElementById('queue-empty');
    const countEl = document.getElementById('queue-count');
    
    if (!list || !empty) return;

    const activeCount = downloadQueue.filter(i => i.status === 'downloading' || i.status === 'processing').length;
    const totalCount = downloadQueue.length;
    
    if (countEl) {
        countEl.textContent = `${activeCount} active / ${totalCount} total`;
    }

    if (downloadQueue.length === 0) {
        list.innerHTML = '';
        list.appendChild(empty);
        empty.style.display = 'block';
        return;
    }

    empty.style.display = 'none';
    list.innerHTML = downloadQueue.map(item => {
        const statusClass = item.status;
        const statusText = item.status.toUpperCase();
        const progressWidth = Math.min(100, Math.max(0, item.progress || 0));
        const title = escapeHtml(item.title || 'Untitled');
        const speed = formatSpeed(item.speed);
        const eta = item.eta || '--';
        const isActive = item.status === 'downloading' || item.status === 'processing';
        const modeIcon = item.mode === 'audio' ? 'ðŸŽµ' : 'ðŸŽ¬';
        
        return `
            <div class="download-item ${statusClass}" id="dl-item-${item.id}" onclick="toggleSelect(event, '${item.id}')">
                <div class="download-item-header">
                    <div class="download-item-title">
                        <span class="mode-icon">${modeIcon}</span>
                        ${title}
                    </div>
                    <span class="download-item-status ${statusClass}">${statusText}</span>
                </div>
                <div class="download-progress">
                    <div class="download-progress-bar" style="width: ${progressWidth}%"></div>
                </div>
                <div class="download-item-meta">
                    <span>${progressWidth.toFixed(1)}%</span>
                    <span>${speed} - ETA: ${eta}</span>
                </div>
                ${isActive ? `
                <div class="download-item-actions">
                    <button class="btn btn-small btn-danger" onclick="cancelItem('${item.id}', event)">Cancel</button>
                </div>
                ` : ''}
            </div>
        `;
    }).join('');
}

function toggleSelect(event, id) {
    event.stopPropagation();
    const el = document.getElementById(`dl-item-${id}`);
    if (el) el.classList.toggle('selected');
}

function cancelItem(id, event) {
    if (event) event.stopPropagation();
    window.suyoka.dl.cancel(id);
    const item = downloadQueue.find(i => i.id === id);
    if (item) {
        item.status = 'cancelled';
        activeDownloads.delete(id);
        renderQueue();
    }
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function formatSpeed(bytesPerSec) {
    if (!bytesPerSec || bytesPerSec <= 0) return '-- KB/s';
    const mb = bytesPerSec / (1024 * 1024);
    if (mb >= 1) return `${mb.toFixed(1)} MB/s`;
    const kb = bytesPerSec / 1024;
    return `${Math.round(kb)} KB/s`;
}

function saveSettings() {
    const settings = {
        outdir: document.getElementById('output-folder').value,
        template: document.getElementById('output-template').value,
        mode: currentMode,
        videoFormat: document.getElementById('video-format').value,
        audioFormat: document.getElementById('audio-format').value,
        audioBitrate: document.getElementById('audio-bitrate').value,
        audioBitrateCustom: document.getElementById('audio-bitrate-custom').value,
        audioSampleRate: document.getElementById('audio-sample-rate').value,
        playlist: document.getElementById('playlist-mode').checked,
        concurrent: document.getElementById('concurrent').value,
        theme: document.body.classList.contains('light-theme') ? 'light' : 'dark'
    };
    try {
        localStorage.setItem('suyoka-ytdl-settings', JSON.stringify(settings));
    } catch (e) {
        console.error('Failed to save settings:', e);
    }
}

function loadSettings() {
    const saved = localStorage.getItem('suyoka-ytdl-settings');
    if (!saved) return;
    
    try {
        const settings = JSON.parse(saved);
        if (settings.outdir) document.getElementById('output-folder').value = settings.outdir;
        if (settings.template) document.getElementById('output-template').value = settings.template;
        if (settings.mode) setMode(settings.mode);
        if (settings.videoFormat) document.getElementById('video-format').value = settings.videoFormat;
        if (settings.audioFormat) document.getElementById('audio-format').value = settings.audioFormat;
        if (settings.audioBitrate) {
            document.getElementById('audio-bitrate').value = settings.audioBitrate;
            if (settings.audioBitrate === 'custom' && settings.audioBitrateCustom) {
                document.getElementById('audio-bitrate-custom').value = settings.audioBitrateCustom;
                document.getElementById('audio-bitrate-custom').classList.remove('hidden');
            }
        }
        if (settings.audioSampleRate) document.getElementById('audio-sample-rate').value = settings.audioSampleRate;
        if (settings.playlist) {
            document.getElementById('playlist-mode').checked = true;
            document.getElementById('playlist-items').disabled = false;
        }
        if (settings.concurrent) document.getElementById('concurrent').value = settings.concurrent;
        if (settings.theme === 'light') document.body.classList.add('light-theme');
    } catch (e) {
        console.error('Failed to load settings:', e);
    }
}

async function activateLicense() {
    const keyInput = document.getElementById('license-key-input');
    const emailInput = document.getElementById('license-email-input');
    const typeSelect = document.getElementById('license-type-select');
    const resultDiv = document.getElementById('license-result');

    const rawKey = keyInput.value.trim();
    const email = emailInput.value.trim();
    const licenseType = typeSelect.value;

    if (!rawKey || rawKey.length < 15) {
        showLicenseResult(resultDiv, 'error', 'Ingresa un cÃ³digo de licencia vÃ¡lido.');
        return;
    }

    if (!email || !email.includes('@')) {
        showLicenseResult(resultDiv, 'error', 'Ingresa un email vÃ¡lido.');
        return;
    }

    const result = window.LicenseManager.activate('suyoka-youtube-downloader', 'SUYOKA Youtube Downloader', licenseType, rawKey, email);
    
    if (result.success) {
        showLicenseResult(resultDiv, 'success', `Licencia activada correctamente.\n\nClave: ${result.license.key}\nTipo: ${licenseType}\nDispositivo: ${result.license.deviceId}`);
        keyInput.value = '';
        emailInput.value = '';
        renderMyLicenses();
    } else {
        showLicenseResult(resultDiv, 'error', result.error);
    }
}

async function validateLicense() {
    const keyInput = document.getElementById('validate-key-input');
    const resultDiv = document.getElementById('validate-result');
    const rawKey = keyInput.value.trim();

    if (!rawKey || rawKey.length < 15) {
        showLicenseResult(resultDiv, 'error', 'Ingresa un cÃ³digo de licencia vÃ¡lido.');
        return;
    }

    const result = window.LicenseManager.validate(rawKey, 'suyoka-youtube-downloader');
    
    if (result.valid) {
        const daysLeft = result.license.expiresAt 
            ? Math.ceil((new Date(result.license.expiresAt) - new Date()) / (1000 * 60 * 60 * 24))
            : null;
        
        let message = `Licencia vÃ¡lida.\n\nApp: ${result.license.appName}\nTipo: ${result.license.type}\nDispositivo: ${result.license.deviceId}`;
        if (daysLeft !== null) {
            message += `\nDÃ­as restantes: ${daysLeft}`;
        }
        
        showLicenseResult(resultDiv, 'success', message);
    } else {
        showLicenseResult(resultDiv, 'error', result.error);
    }
}

function renderMyLicenses() {
    const listDiv = document.getElementById('my-licenses-list');
    if (!listDiv) return;

    const licenses = LicenseManager.getByApp('suyoka-youtube-downloader');
    
    if (licenses.length === 0) {
        listDiv.innerHTML = '<p class="empty-state">No active licenses.</p>';
        return;
    }

    listDiv.innerHTML = licenses.map(license => {
        const expired = LicenseManager.isExpired(license);
        const statusClass = expired ? 'expired' : 'active';
        const statusText = expired ? 'Expirada' : 'Activa';

        return `
            <div class="license-item">
                <div class="license-item-info">
                    <div class="license-item-name">${escapeHtml(license.appName || '')}</div>
                    <div class="license-item-key">${escapeHtml(license.key || '')}</div>
                </div>
                <span class="license-item-status ${statusClass}">${statusText}</span>
            </div>
        `;
    }).join('');
}

function showLicenseResult(element, type, message) {
    if (!element) return;
    element.className = `license-result ${type}`;
    element.textContent = message;
    element.style.display = 'block';
    setTimeout(() => { element.style.display = 'none'; }, 8000);
}

function addMasterKey() {
    const keyInput = document.getElementById('master-key-input');
    const nameInput = document.getElementById('master-name-input');
    const resultDiv = document.getElementById('master-result');

    const rawKey = keyInput.value.trim();
    const name = nameInput.value.trim();

    if (!rawKey || rawKey.length < 15) {
        showLicenseResult(resultDiv, 'error', 'Ingresa una clave maestra vÃ¡lida.');
        return;
    }

    const result = window.LicenseManager.addMaster(rawKey, name);
    
    if (result.success) {
        showLicenseResult(resultDiv, 'success', 'Master key agregada correctamente.\n\nEsta clave desbloquea todas las apps sin necesidad de servidor.');
        keyInput.value = '';
        nameInput.value = '';
    } else {
        showLicenseResult(resultDiv, 'error', result.error);
    }
}

