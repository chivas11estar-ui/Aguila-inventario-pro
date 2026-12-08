/**
 * Águila Pro - ScannerService (Singleton Persistent Bridge)
 * V6.5 - Hardened Hardware Lifecycle, Anti-Race & Deterministic Bridges
 * Copyright © 2026 José A. G. Betancourt
 */

'use strict';

const BEEP_DURATION_SEC = 0.09;
const BEEP_CLEANUP_FALLBACK_MS = 120;
const DEFAULT_ATTACH_TIMEOUT_MS = 5000;
const stoppedTracks = new WeakSet();

function closeAudioState(state) {
    if (!state || state.closed) return;
    state.closed = true;
    const ctx = state.ctx;
    if (ctx && ctx.state !== 'closed' && typeof ctx.close === 'function') {
        try {
            const maybePromise = ctx.close();
            if (maybePromise && typeof maybePromise.catch === 'function') {
                maybePromise.catch(() => {});
            }
        } catch (e) {}
    }
}

// Feedback sonoro universal para piso de venta (reutiliza un único AudioContext controlado)
function playScanBeep() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;

        const svc = window.ScannerService;
        let state = svc?._audioState || null;
        let ctx = state?.ctx || svc?._audioContext || null;

        if (!ctx || ctx.state === 'closed' || state?.closed || state?.closeRequested) {
            ctx = new AudioCtx();
            state = { ctx, activeBeeps: 0, closeRequested: false, closed: false };
            if (svc) {
                svc._audioState = state;
                svc._audioContext = ctx;
            }
        } else if (!state) {
            state = { ctx, activeBeeps: 0, closeRequested: false, closed: false };
            if (svc) svc._audioState = state;
        }

        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
            try {
                const resumePromise = ctx.resume();
                if (resumePromise && typeof resumePromise.catch === 'function') {
                    resumePromise.catch(() => {});
                }
            } catch (e) {}
        }

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        const now = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0;
        osc.frequency.setValueAtTime(1850, now);
        gain.gain.setValueAtTime(0.12, now);

        state.activeBeeps += 1;
        let finished = false;
        let fallbackTimer = null;

        const finishBeep = () => {
            if (finished) return;
            finished = true;
            if (fallbackTimer !== null) {
                clearTimeout(fallbackTimer);
                fallbackTimer = null;
            }
            try { osc.disconnect?.(); } catch (e) {}
            try { gain.disconnect?.(); } catch (e) {}
            state.activeBeeps = Math.max(0, state.activeBeeps - 1);
            if (state.closeRequested && state.activeBeeps === 0) {
                closeAudioState(state);
            }
        };

        osc.onended = finishBeep;
        try {
            osc.start();
            osc.stop(now + BEEP_DURATION_SEC);
            fallbackTimer = setTimeout(finishBeep, BEEP_CLEANUP_FALLBACK_MS);
        } catch (startErr) {
            finishBeep();
        }
    } catch (e) {}
}

function getActiveScannerTab() {
    if (window.APP_STATE && typeof window.APP_STATE.activeTab === 'string' && window.APP_STATE.activeTab.trim()) {
        return window.APP_STATE.activeTab.trim();
    }
    if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
        const activeEl = document.querySelector('.tab-content.active:not(.hidden)');
        if (activeEl && typeof activeEl.id === 'string') {
            return activeEl.id.replace(/^tab-/, '');
        }
    }
    return '';
}

function shouldBridgeScanToSearch(args, activeTab) {
    if (args && typeof args === 'object' && typeof args.bridgeToSearch === 'boolean') {
        return args.bridgeToSearch;
    }
    if (window.ScannerService && window.ScannerService.continuousMode) {
        return false;
    }
    // Solo conectar automáticamente a #global-search-input en inventario (o contexto por defecto sin pestaña activa).
    // En audit, refill, add, analytics, etc. nunca debe filtrarse #global-search-input ni duplicar toasts.
    return activeTab === 'inventory' || activeTab === '';
}

function defaultBridgeScanToSearch(code) {
    const input = typeof document !== 'undefined' ? document.getElementById('global-search-input') : null;
    if (!input) return false;
    input.value = code;
    if (typeof input.dispatchEvent === 'function' && typeof Event === 'function') {
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return true;
}

function defaultCloseScanner() {
    if (window.ScannerService && typeof window.ScannerService.hardStop === 'function') {
        window.ScannerService.hardStop();
    } else if (window.ScannerService && typeof window.ScannerService.stop === 'function') {
        window.ScannerService.stop();
    }

    const modal = typeof document !== 'undefined' ? document.getElementById('scanner-modal') : null;
    if (modal && modal.classList) {
        modal.classList.remove('active');
        modal.classList.add('hidden');
    }

    window.scannerActive = false;
}

window.ScannerService = {
    persistentStream: null,
    _pendingStream: null,
    detector: null,
    activeVideoElement: null,
    isScanning: false,
    continuousMode: false,
    torchEnabled: false,
    torchSupported: false,
    lastScannedCode: null,
    lastScanTime: 0,
    _sessionToken: 0,
    _requestToken: 0,
    _scanToken: 0,
    _scanTimeoutId: null,
    _scanRafId: null,
    _cancelPendingAttach: null,
    _audioContext: null,
    _audioState: null,
    attachTimeoutMs: DEFAULT_ATTACH_TIMEOUT_MS,

    isSupported() {
        return ('BarcodeDetector' in window);
    },

    _stopStreamTracks(stream) {
        if (!stream || typeof stream.getTracks !== 'function') return;
        const tracks = stream.getTracks();
        if (!Array.isArray(tracks)) return;
        tracks.forEach((track) => {
            if (!track || typeof track.stop !== 'function') return;
            if (stoppedTracks.has(track)) return;
            stoppedTracks.add(track);
            try {
                track.stop();
                console.log(`✅ Track liberado: ${track.kind}`);
            } catch (e) {}
        });
    },

    _cancelScanLoop() {
        this._scanToken += 1;
        if (this._scanTimeoutId !== null) {
            clearTimeout(this._scanTimeoutId);
            this._scanTimeoutId = null;
        }
        if (this._scanRafId !== null) {
            if (typeof cancelAnimationFrame === 'function') {
                cancelAnimationFrame(this._scanRafId);
            }
            this._scanRafId = null;
        }
    },

    _cancelActiveAttach() {
        const cancelFn = this._cancelPendingAttach;
        this._cancelPendingAttach = null;
        if (typeof cancelFn === 'function') {
            try { cancelFn(); } catch (e) {}
        }
    },

    _syncTorchButtonUI() {
        const torchBtn = typeof document !== 'undefined' ? document.getElementById('btn-toggle-torch') : null;
        if (!torchBtn) return;
        const icon = typeof torchBtn.querySelector === 'function' ? torchBtn.querySelector('span') : null;
        if (this.torchSupported) {
            torchBtn.classList?.remove('hidden');
            torchBtn.onclick = () => this.toggleTorch();
            if (icon) icon.textContent = this.torchEnabled ? 'flashlight_off' : 'flashlight_on';
            if (torchBtn.style) {
                torchBtn.style.background = this.torchEnabled ? '#fbbf24' : 'rgba(0,0,0,0.5)';
                torchBtn.style.color = this.torchEnabled ? '#0f172a' : '#ffffff';
            }
            if (typeof torchBtn.setAttribute === 'function') {
                torchBtn.setAttribute('aria-pressed', String(this.torchEnabled));
            }
        } else {
            torchBtn.classList?.add('hidden');
            torchBtn.onclick = null;
            if (icon) icon.textContent = 'flashlight_on';
            if (torchBtn.style) {
                torchBtn.style.background = 'rgba(0,0,0,0.5)';
                torchBtn.style.color = '#ffffff';
            }
            if (typeof torchBtn.setAttribute === 'function') {
                torchBtn.setAttribute('aria-pressed', 'false');
            }
        }
    },

    _resetTorchState() {
        this.torchEnabled = false;
        this.torchSupported = false;
        this._syncTorchButtonUI();
    },

    _bindTrackEndedReset(stream) {
        const track = stream?.getVideoTracks?.()?.[0];
        if (!track || typeof track.addEventListener !== 'function') return;
        track.addEventListener('ended', () => {
            const currentTrack = this.persistentStream?.getVideoTracks?.()?.[0] || null;
            if (!currentTrack || currentTrack === track) {
                this._resetTorchState();
            }
        }, { once: true });
    },

    _releaseAudioContext() {
        const state = this._audioState;
        const ctx = this._audioContext;
        this._audioState = null;
        this._audioContext = null;

        if (state) {
            state.closeRequested = true;
            if (state.activeBeeps === 0) {
                closeAudioState(state);
            }
            return;
        }

        if (ctx && ctx.state !== 'closed' && typeof ctx.close === 'function') {
            try {
                const maybePromise = ctx.close();
                if (maybePromise && typeof maybePromise.catch === 'function') {
                    maybePromise.catch(() => {});
                }
            } catch (e) {}
        }
    },

    async requestCamera(target) {
        console.log("📷 [ScannerService] Solicitando hardware de cámara...");

        this._cancelScanLoop();
        this._cancelActiveAttach();
        const requestToken = ++this._sessionToken;
        this._requestToken = requestToken;

        if (this._pendingStream && this._pendingStream !== this.persistentStream) {
            const stalePending = this._pendingStream;
            this._pendingStream = null;
            this._stopStreamTracks(stalePending);
        }

        let videoElement = null;
        if (typeof target === 'string') {
            videoElement = typeof document !== 'undefined' ? document.querySelector(target) : null;
        } else if (target && (
            (typeof HTMLElement !== 'undefined' && target instanceof HTMLElement)
            || typeof target === 'object'
        )) {
            videoElement = target;
        }

        if (videoElement && videoElement.tagName && String(videoElement.tagName).toUpperCase() !== 'VIDEO' && typeof videoElement.querySelector === 'function') {
            let internalVideo = videoElement.querySelector('video');
            if (!internalVideo && typeof document !== 'undefined' && typeof document.createElement === 'function') {
                internalVideo = document.createElement('video');
                internalVideo.setAttribute?.('autoplay', '');
                internalVideo.setAttribute?.('playsinline', '');
                internalVideo.muted = true;
                if (internalVideo.style) {
                    internalVideo.style.cssText = "width:100%; height:100%; object-fit:cover; background:#000;";
                }
                if (typeof videoElement.prepend === 'function') {
                    videoElement.prepend(internalVideo);
                } else if (typeof videoElement.appendChild === 'function') {
                    videoElement.appendChild(internalVideo);
                }
            }
            videoElement = internalVideo;
        }

        if (!videoElement) return false;

        if (this.persistentStream && this.persistentStream.active) {
            const ready = await this.attachToElement(videoElement, requestToken);
            if (requestToken !== this._sessionToken) {
                return false;
            }
            if (ready) {
                await this.checkTorchCapability();
                if (requestToken !== this._sessionToken) return false;
                this.applyAdvancedConstraints();
            }
            return ready;
        }

        if (this.persistentStream) {
            const oldStream = this.persistentStream;
            this.persistentStream = null;
            this._stopStreamTracks(oldStream);
        }
        this._resetTorchState();

        if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
            console.error("❌ [ScannerService] mediaDevices.getUserMedia no disponible.");
            return false;
        }

        try {
            // Restricciones limpias (compatibles con iOS Safari y Android)
            const constraints = {
                video: {
                    facingMode: { ideal: "environment" },
                    width: { ideal: 1280 },
                    height: { ideal: 720 }
                },
                audio: false
            };

            const stream = await navigator.mediaDevices.getUserMedia(constraints);

            // Carrera: hardStop(), stop() o nueva requestCamera() ocurrió mientras getUserMedia estaba pendiente
            if (requestToken !== this._sessionToken) {
                this._stopStreamTracks(stream);
                return false;
            }

            this._pendingStream = stream;

            const ready = await this.attachToElement(videoElement, requestToken, stream);

            if (this._pendingStream === stream) {
                this._pendingStream = null;
            }

            if (requestToken !== this._sessionToken || !ready) {
                this._stopStreamTracks(stream);
                if (this.persistentStream === stream) {
                    this.persistentStream = null;
                }
                if (this.activeVideoElement === videoElement) {
                    try { videoElement.pause?.(); } catch (e) {}
                    if (videoElement.srcObject === stream) {
                        try { videoElement.srcObject = null; } catch (e) {}
                    }
                    this.activeVideoElement = null;
                }
                this._resetTorchState();
                return false;
            }

            this.persistentStream = stream;
            this._bindTrackEndedReset(stream);
            await this.checkTorchCapability();

            if (requestToken !== this._sessionToken) {
                if (this.persistentStream === stream) {
                    this.persistentStream = null;
                    this._stopStreamTracks(stream);
                }
                return false;
            }

            this.applyAdvancedConstraints();
            return true;
        } catch (err) {
            console.error("❌ [ScannerService] Error WebRTC:", err);
            return false;
        }
    },

    async applyAdvancedConstraints() {
        const track = this.persistentStream?.getVideoTracks?.()?.[0];
        if (!track || track.readyState === 'ended' || typeof track.getCapabilities !== 'function' || typeof track.applyConstraints !== 'function') return;
        try {
            const capabilities = track.getCapabilities();
            const constraints = {};
            if (capabilities?.focusMode?.includes('continuous')) constraints.focusMode = 'continuous';
            if (Object.keys(constraints).length > 0) await track.applyConstraints({ advanced: [constraints] });
        } catch (e) {}
    },

    async checkTorchCapability() {
        const track = this.persistentStream?.getVideoTracks?.()?.[0] || null;
        if (!track || track.readyState === 'ended' || typeof track.getCapabilities !== 'function') {
            this._resetTorchState();
            return false;
        }

        try {
            const capabilities = track.getCapabilities();
            this.torchSupported = Boolean(capabilities && capabilities.torch);
            if (!this.torchSupported) {
                this.torchEnabled = false;
            }
            this._syncTorchButtonUI();
            return this.torchSupported;
        } catch (e) {
            this._resetTorchState();
            console.log("🔦 Linterna no disponible en este dispositivo.");
            return false;
        }
    },

    async toggleTorch() {
        const track = this.persistentStream?.getVideoTracks?.()?.[0] || null;
        if (!track || track.readyState === 'ended' || typeof track.applyConstraints !== 'function') {
            this._resetTorchState();
            return false;
        }

        let supported = false;
        if (typeof track.getCapabilities === 'function') {
            try {
                const capabilities = track.getCapabilities();
                supported = Boolean(capabilities && capabilities.torch);
            } catch (e) {
                supported = false;
            }
        }
        this.torchSupported = supported;

        if (!this.torchSupported) {
            this._resetTorchState();
            return false;
        }

        const previousState = this.torchEnabled;
        const nextState = !previousState;
        const tokenAtStart = this._sessionToken;

        try {
            await track.applyConstraints({
                advanced: [{ torch: nextState }]
            });

            const currentTrack = this.persistentStream?.getVideoTracks?.()?.[0] || null;
            if (tokenAtStart !== this._sessionToken || currentTrack !== track) {
                this._resetTorchState();
                return false;
            }

            this.torchEnabled = nextState;
            this._syncTorchButtonUI();
            return this.torchEnabled;
        } catch (e) {
            this.torchEnabled = previousState;
            this._syncTorchButtonUI();
            console.error("❌ Error al usar linterna:", e);
            return false;
        }
    },

    async attachToElement(videoElement, expectedToken = null, streamOverride = null) {
        const stream = streamOverride || this.persistentStream;
        if (!stream || !videoElement) return false;

        const token = expectedToken !== null ? expectedToken : this._sessionToken;
        if (token !== this._sessionToken) return false;

        this._cancelActiveAttach();

        if (this.activeVideoElement && this.activeVideoElement !== videoElement) {
            try { this.activeVideoElement.onloadedmetadata = null; } catch (e) {}
            try { this.activeVideoElement.pause?.(); } catch (e) {}
            try { this.activeVideoElement.srcObject = null; } catch (e) {}
        }

        videoElement.srcObject = stream;
        this.activeVideoElement = videoElement;

        const finalizePlay = async () => {
            if (token !== this._sessionToken || this.activeVideoElement !== videoElement) {
                try { videoElement.pause?.(); } catch (e) {}
                if (videoElement.srcObject === stream) {
                    try { videoElement.srcObject = null; } catch (e) {}
                }
                return false;
            }
            try {
                if (typeof videoElement.play === 'function') {
                    await videoElement.play();
                }
                if (token !== this._sessionToken || this.activeVideoElement !== videoElement) {
                    try { videoElement.pause?.(); } catch (e) {}
                    if (videoElement.srcObject === stream) {
                        try { videoElement.srcObject = null; } catch (e) {}
                    }
                    return false;
                }
                this.initDetector();
                return true;
            } catch (e) {
                if (this.activeVideoElement === videoElement) {
                    try { videoElement.pause?.(); } catch (e) {}
                    try { videoElement.srcObject = null; } catch (e) {}
                    this.activeVideoElement = null;
                }
                return false;
            }
        };

        // Si los metadatos ya están disponibles (readyState >= 1), no esperar onloadedmetadata indefinidamente
        if (Number(videoElement.readyState) >= 1) {
            try { videoElement.onloadedmetadata = null; } catch (e) {}
            return await finalizePlay();
        }

        return new Promise((resolve) => {
            let settled = false;
            let timeoutId = null;

            const clearMetadataListener = () => {
                if (timeoutId !== null) {
                    clearTimeout(timeoutId);
                    timeoutId = null;
                }
                if (videoElement.onloadedmetadata === onMetadata) {
                    videoElement.onloadedmetadata = null;
                }
            };

            const finish = (result) => {
                if (settled) return;
                settled = true;
                clearMetadataListener();
                if (this._cancelPendingAttach === cancelAttach) {
                    this._cancelPendingAttach = null;
                }
                if (!result && this.activeVideoElement === videoElement) {
                    try { videoElement.pause?.(); } catch (e) {}
                    if (videoElement.srcObject === stream) {
                        try { videoElement.srcObject = null; } catch (e) {}
                    }
                    this.activeVideoElement = null;
                }
                resolve(result);
            };

            const cancelAttach = () => {
                finish(false);
            };

            const onMetadata = async () => {
                if (settled) return;
                clearMetadataListener();
                if (token !== this._sessionToken) {
                    finish(false);
                    return;
                }
                const ok = await finalizePlay();
                finish(ok);
            };

            this._cancelPendingAttach = cancelAttach;
            videoElement.onloadedmetadata = onMetadata;

            const timeoutMs = Number(this.attachTimeoutMs) > 0 ? Number(this.attachTimeoutMs) : DEFAULT_ATTACH_TIMEOUT_MS;
            timeoutId = setTimeout(() => {
                console.warn('⚠️ [ScannerService] Timeout esperando metadatos del video.');
                finish(false);
            }, timeoutMs);
        });
    },

    initDetector() {
        if (!this.detector && this.isSupported()) {
            try {
                this.detector = new BarcodeDetector({
                    formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'itf', 'qr_code']
                });
                console.log("🚀 Detector nativo inicializado con aceleración por hardware.");
            } catch (e) {
                console.warn("⚠️ Error creando BarcodeDetector:", e);
            }
        }
    },

    async scan(callback) {
        this._cancelScanLoop();

        if (!this.detector && this.isSupported()) {
            this.initDetector();
        }
        if (!this.detector && !this.isSupported()) {
            console.warn("⚠️ Escáner nativo no disponible en este dispositivo.");
            this.isScanning = false;
            return;
        }

        this.isScanning = true;
        this.lastScannedCode = null;
        const scanToken = ++this._scanToken;
        const sessionToken = this._sessionToken;

        const loop = async () => {
            if (
                !this.isScanning
                || scanToken !== this._scanToken
                || sessionToken !== this._sessionToken
                || !this.activeVideoElement
                || this.activeVideoElement.paused
            ) {
                return;
            }

            try {
                if (this.detector && typeof this.detector.detect === 'function') {
                    const barcodes = await this.detector.detect(this.activeVideoElement);
                    if (!this.isScanning || scanToken !== this._scanToken || sessionToken !== this._sessionToken) {
                        return;
                    }
                    if (barcodes && barcodes.length > 0) {
                        const code = barcodes[0].rawValue;
                        const now = Date.now();

                        // Debounce: 2 segundos entre lecturas del mismo código
                        if (code !== this.lastScannedCode || (now - this.lastScanTime > 2000)) {
                            this.lastScannedCode = code;
                            this.lastScanTime = now;

                            console.log("🎯 Código detectado:", code);
                            playScanBeep();
                            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                                navigator.vibrate([70]);
                            }

                            if (typeof callback === 'function') {
                                callback(code);
                            }

                            if (!this.continuousMode || !this.isScanning || scanToken !== this._scanToken || sessionToken !== this._sessionToken) {
                                this.isScanning = false;
                                this._cancelScanLoop();
                                return;
                            }
                        }
                    }
                }
            } catch (e) {
                console.warn("⚠️ Error en ciclo de escaneo:", e);
            }

            if (this.isScanning && scanToken === this._scanToken && sessionToken === this._sessionToken) {
                this._scanTimeoutId = setTimeout(() => {
                    this._scanTimeoutId = null;
                    if (!this.isScanning || scanToken !== this._scanToken || sessionToken !== this._sessionToken) {
                        return;
                    }
                    if (typeof requestAnimationFrame === 'function') {
                        this._scanRafId = requestAnimationFrame(() => {
                            this._scanRafId = null;
                            loop();
                        });
                    } else {
                        loop();
                    }
                }, 65);
            }
        };
        loop();
    },

    stop() {
        this._sessionToken += 1;
        this.isScanning = false;
        this._cancelScanLoop();
        this._cancelActiveAttach();

        if (this._pendingStream && this._pendingStream !== this.persistentStream) {
            const pending = this._pendingStream;
            this._pendingStream = null;
            this._stopStreamTracks(pending);
        }

        if (this.activeVideoElement) {
            try {
                if (typeof this.activeVideoElement.pause === 'function') {
                    this.activeVideoElement.pause();
                }
            } catch (e) {}
        }
        console.log("⏸️ [ScannerService] Flujo pausado.");
    },

    stopDataFlow() { this.stop(); },

    hardStop() {
        console.log("🛑 [ScannerService] Apagando hardware de cámara...");
        this._sessionToken += 1;
        this.isScanning = false;
        this.continuousMode = false;
        window.scannerActive = false;

        this._cancelScanLoop();
        this._cancelActiveAttach();

        if (this.activeVideoElement) {
            const video = this.activeVideoElement;
            this.activeVideoElement = null;
            try { video.onloadedmetadata = null; } catch (e) {}
            try { if (typeof video.pause === 'function') video.pause(); } catch (e) {}
            try { video.srcObject = null; } catch (e) {}
            try { if (typeof video.load === 'function') video.load(); } catch (e) {}
        }

        if (this._pendingStream && this._pendingStream !== this.persistentStream) {
            const pending = this._pendingStream;
            this._pendingStream = null;
            this._stopStreamTracks(pending);
        } else {
            this._pendingStream = null;
        }

        if (this.persistentStream) {
            const stream = this.persistentStream;
            this.persistentStream = null;
            this._stopStreamTracks(stream);
        }

        this._resetTorchState();
        this._releaseAudioContext();
        console.log("🔋 Hardware de cámara liberado.");
    }
};

// Exponer puentes globales seguros sin sobrescribir implementaciones existentes
if (typeof window.closeScanner !== 'function') {
    window.closeScanner = defaultCloseScanner;
}

if (typeof window.bridgeScanToSearch !== 'function') {
    window.bridgeScanToSearch = defaultBridgeScanToSearch;
}

/**
 * BRIDGE GLOBAL BLINDADO
 * Enrutamiento determinista al escanear un código:
 * 1. Siempre despacha el evento `barcodeScanned` y ejecuta el callback del consumidor.
 * 2. Solo invoca `bridgeScanToSearch` automáticamente en pestaña `inventory` (o contexto sin pestaña activa y no continuo,
 *    salvo override booleano `args.bridgeToSearch`), y únicamente si el callback no invocó ya `bridgeScanToSearch` ni
 *    actualizó `#global-search-input`. En `audit`, `refill`, `add` y `analytics` nunca filtra `#global-search-input`.
 * 3. En modo no continuo cierra el modal y ejecuta `hardStop()`.
 */
Object.defineProperty(window, 'openScanner', {
    value: async function(args) {
        // 1. Verificación previa de compatibilidad (Previene pantalla congelada en iOS Safari)
        if (!window.ScannerService.isSupported()) {
            if (typeof showToast === 'function') {
                showToast("⚠️ Safari/iOS no soporta escaneo por cámara. Ingresa el código o últimos 4 dígitos.", "warning");
            }
            // Enfocar automáticamente el campo manual de la pestaña activa
            const activeInput = typeof document !== 'undefined'
                ? document.querySelector('.tab-content.active:not(.hidden) input[type="text"], #search-input, #add-barcode, #refill-barcode, #audit-barcode')
                : null;
            if (activeInput && typeof activeInput.focus === 'function') activeInput.focus();
            return;
        }

        const modal = typeof document !== 'undefined' ? document.getElementById('scanner-modal') : null;
        const video = typeof document !== 'undefined' ? document.getElementById('scanner-video') : null;
        if (!modal || !video) {
            console.error("❌ No se encontró el modal o video del escáner");
            return;
        }

        const callback = typeof args === 'function' ? args : (args?.onScan || null);
        if (typeof callback !== 'function') {
            console.error("❌ openScanner requiere un callback");
            return;
        }

        window.ScannerService.continuousMode = Boolean(args && typeof args === 'object' && args.continuous);
        window.scannerActive = true;

        modal.classList?.remove('hidden');
        modal.classList?.add('active');

        const cameraPromise = window.ScannerService.requestCamera(video);
        const openToken = window.ScannerService._sessionToken;
        const ready = await cameraPromise;

        // Si se cerró/detuvo el escáner o inició una nueva sesión mientras cargaba la cámara, abortar sin alterar la sesión vigente
        if (openToken !== window.ScannerService._sessionToken) {
            return;
        }

        if (ready) {
            window.ScannerService.scan((code) => {
                const barcodeEvent = typeof CustomEvent === 'function'
                    ? new CustomEvent('barcodeScanned', { detail: { code } })
                    : { type: 'barcodeScanned', detail: { code } };
                if (typeof window.dispatchEvent === 'function') {
                    window.dispatchEvent(barcodeEvent);
                }

                const activeTab = getActiveScannerTab();
                const shouldBridge = shouldBridgeScanToSearch(args, activeTab);
                const currentBridge = typeof window.bridgeScanToSearch === 'function' ? window.bridgeScanToSearch : null;
                const bridgeDescriptor = Object.getOwnPropertyDescriptor(window, 'bridgeScanToSearch');
                const canTrackBridge = Boolean(
                    shouldBridge
                    && currentBridge
                    && (!bridgeDescriptor || (
                        bridgeDescriptor.configurable !== false
                        && (bridgeDescriptor.writable === true || typeof bridgeDescriptor.set === 'function')
                    ))
                );
                const searchInput = (shouldBridge && typeof document !== 'undefined')
                    ? document.getElementById('global-search-input')
                    : null;
                const canTrackSearchInput = Boolean(
                    searchInput
                    && typeof searchInput.addEventListener === 'function'
                    && typeof searchInput.removeEventListener === 'function'
                );

                let bridgeInvokedByCallback = false;
                let searchInputHandledByCallback = false;
                const onSearchInput = () => {
                    searchInputHandledByCallback = true;
                };
                const trackerFn = canTrackBridge
                    ? function trackedBridgeScanToSearch(...bridgeArgs) {
                        bridgeInvokedByCallback = true;
                        return currentBridge.apply(this, bridgeArgs);
                    }
                    : null;

                if (trackerFn) {
                    window.bridgeScanToSearch = trackerFn;
                }
                if (canTrackSearchInput) {
                    searchInput.addEventListener('input', onSearchInput);
                }

                try {
                    callback(code);
                } catch (cbErr) {
                    console.error("❌ Error en callback de escáner:", cbErr);
                } finally {
                    if (canTrackSearchInput) {
                        searchInput.removeEventListener('input', onSearchInput);
                    }
                    if (trackerFn && window.bridgeScanToSearch === trackerFn) {
                        window.bridgeScanToSearch = currentBridge;
                    }
                }

                if (shouldBridge && !bridgeInvokedByCallback && !searchInputHandledByCallback) {
                    if (typeof window.bridgeScanToSearch === 'function') {
                        window.bridgeScanToSearch(code);
                    } else {
                        defaultBridgeScanToSearch(code);
                    }
                }

                if (!window.ScannerService.continuousMode) {
                    modal.classList?.add('hidden');
                    modal.classList?.remove('active');
                    window.ScannerService.hardStop();
                }
            });
        } else {
            window.ScannerService.continuousMode = false;
            window.scannerActive = false;
            if (typeof showToast === 'function') showToast("❌ No se pudo acceder a la cámara", "error");
            modal.classList?.add('hidden');
            modal.classList?.remove('active');
        }
    },
    writable: false,
    configurable: true
});

console.log('✅ [SCANNER] Motor V6.5 (Universal Mobile Hardened) cargado correctamente.');
