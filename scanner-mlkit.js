/**
 * Águila Pro - ScannerService (Singleton Persistent Bridge)
 * V6.4 - Universal Mobile & iOS Compatibility Fix
 * Copyright © 2026 José A. G. Betancourt
 */

'use strict';

// Feedback sonoro universal para piso de venta (funciona en Android e iOS)
function playScanBeep() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1850, ctx.currentTime);
        gain.gain.setValueAtTime(0.12, ctx.currentTime);
        osc.start();
        osc.stop(ctx.currentTime + 0.09);
    } catch (e) {}
}

window.ScannerService = {
    persistentStream: null,
    detector: null,
    activeVideoElement: null,
    isScanning: false,
    torchEnabled: false,
    lastScannedCode: null,
    lastScanTime: 0,

    isSupported() {
        return ('BarcodeDetector' in window);
    },

    async requestCamera(target) {
        console.log("📷 [ScannerService] Solicitando hardware de cámara...");
        
        let videoElement = (target instanceof HTMLElement) ? target : document.querySelector(target);
        
        if (videoElement && videoElement.tagName !== 'VIDEO') {
            let internalVideo = videoElement.querySelector('video');
            if (!internalVideo) {
                internalVideo = document.createElement('video');
                internalVideo.setAttribute('autoplay', '');
                internalVideo.setAttribute('playsinline', '');
                internalVideo.muted = true;
                internalVideo.style.cssText = "width:100%; height:100%; object-fit:cover; background:#000;";
                videoElement.prepend(internalVideo);
            }
            videoElement = internalVideo;
        }

        if (!videoElement) return false;

        if (this.persistentStream && this.persistentStream.active) {
            return await this.attachToElement(videoElement);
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

            this.persistentStream = await navigator.mediaDevices.getUserMedia(constraints);

            const ready = await this.attachToElement(videoElement);
            if (ready) {
                this.checkTorchCapability();
                this.applyAdvancedConstraints();
            }
            return ready;
        } catch (err) {
            console.error("❌ [ScannerService] Error WebRTC:", err);
            return false;
        }
    },

    async applyAdvancedConstraints() {
        const track = this.persistentStream?.getVideoTracks()[0];
        if (!track || typeof track.getCapabilities !== 'function') return;
        try {
            const capabilities = track.getCapabilities();
            const constraints = {};
            if (capabilities.focusMode?.includes('continuous')) constraints.focusMode = 'continuous';
            if (Object.keys(constraints).length > 0) await track.applyConstraints({ advanced: [constraints] });
        } catch (e) {}
    },

    async checkTorchCapability() {
        const track = this.persistentStream?.getVideoTracks()[0];
        if (!track || typeof track.getCapabilities !== 'function') return;

        try {
            const capabilities = track.getCapabilities();
            const torchBtn = document.getElementById('btn-toggle-torch');
            if (capabilities && capabilities.torch) {
                if (torchBtn) {
                    torchBtn.classList.remove('hidden');
                    torchBtn.onclick = () => this.toggleTorch();
                }
            } else {
                if (torchBtn) torchBtn.classList.add('hidden');
            }
        } catch (e) {
            console.log("🔦 Linterna no disponible en este dispositivo.");
        }
    },

    async toggleTorch() {
        const track = this.persistentStream?.getVideoTracks()[0];
        if (!track) return;

        try {
            this.torchEnabled = !this.torchEnabled;
            await track.applyConstraints({
                advanced: [{ torch: this.torchEnabled }]
            });
            const torchBtn = document.getElementById('btn-toggle-torch');
            if (torchBtn) {
                const icon = torchBtn.querySelector('span');
                if (icon) icon.textContent = this.torchEnabled ? 'flashlight_off' : 'flashlight_on';
                torchBtn.style.background = this.torchEnabled ? '#fbbf24' : 'rgba(0,0,0,0.5)';
            }
        } catch (e) {
            console.error("❌ Error al usar linterna:", e);
        }
    },

    async attachToElement(videoElement) {
        if (!this.persistentStream || !videoElement) return false;
        if (this.activeVideoElement && this.activeVideoElement !== videoElement) {
            this.activeVideoElement.pause();
            this.activeVideoElement.srcObject = null;
        }
        videoElement.srcObject = this.persistentStream;
        this.activeVideoElement = videoElement;
        return new Promise((resolve) => {
            videoElement.onloadedmetadata = async () => {
                try { 
                    await videoElement.play(); 
                    this.initDetector(); 
                    resolve(true); 
                } catch (e) { 
                    resolve(false); 
                }
            };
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
        if (!this.detector && !this.isSupported()) {
            console.warn("⚠️ Escáner nativo no disponible en este dispositivo.");
            this.isScanning = false;
            return;
        }
        
        this.isScanning = true;
        this.lastScannedCode = null;

        const loop = async () => {
            if (!this.isScanning || !this.activeVideoElement || this.activeVideoElement.paused) return;

            try {
                if (this.detector) {
                    const barcodes = await this.detector.detect(this.activeVideoElement);
                    if (barcodes.length > 0) {
                        const code = barcodes[0].rawValue;
                        const now = Date.now();

                        // Debounce: 2 segundos entre lecturas del mismo código
                        if (code !== this.lastScannedCode || (now - this.lastScanTime > 2000)) {
                            this.lastScannedCode = code;
                            this.lastScanTime = now;
                            
                            console.log("🎯 Código detectado:", code);
                            playScanBeep();
                            if (navigator.vibrate) navigator.vibrate([70]);
                            
                            callback(code);
                            
                            if (!window.ScannerService.continuousMode) {
                                this.isScanning = false;
                                return; 
                            }
                        }
                    }
                }
            } catch (e) {
                console.warn("⚠️ Error en ciclo de escaneo:", e);
            }

            if (this.isScanning) {
                setTimeout(() => requestAnimationFrame(loop), 65);
            }
        };
        loop();
    },

    stop() {
        this.isScanning = false;
        if (this.activeVideoElement) {
            this.activeVideoElement.pause();
        }
        console.log("⏸️ [ScannerService] Flujo pausado.");
    },

    stopDataFlow() { this.stop(); },

    hardStop() {
        console.log("🛑 [ScannerService] Apagando hardware de cámara...");
        this.isScanning = false;
        
        if (this.activeVideoElement) {
            this.activeVideoElement.pause();
            this.activeVideoElement.srcObject = null;
            this.activeVideoElement.load();
            this.activeVideoElement = null;
        }
        
        if (this.persistentStream) {
            const tracks = this.persistentStream.getTracks();
            tracks.forEach(track => {
                track.stop();
                console.log(`✅ Track liberado: ${track.kind}`);
            });
            this.persistentStream = null;
        }
        console.log("🔋 Hardware de cámara liberado.");
    }
};

/**
 * BRIDGE GLOBAL BLINDADO
 */
Object.defineProperty(window, 'openScanner', {
    value: async function(args) {
        // 1. Verificación previa de compatibilidad (Previene pantalla congelada en iOS Safari)
        if (!window.ScannerService.isSupported()) {
            if (typeof showToast === 'function') {
                showToast("⚠️ Safari/iOS no soporta escaneo por cámara. Ingresa el código o últimos 4 dígitos.", "warning");
            }
            // Enfocar automáticamente el campo manual de la pestaña activa
            const activeInput = document.querySelector('.tab-content.active:not(.hidden) input[type="text"], #search-input, #add-barcode, #refill-barcode, #audit-barcode');
            if (activeInput) activeInput.focus();
            return;
        }

        const modal = document.getElementById('scanner-modal');
        const video = document.getElementById('scanner-video');
        if (!modal || !video) {
            console.error("❌ No se encontró el modal o video del escáner");
            return;
        }

        let callback = typeof args === 'function' ? args : (args?.onScan || null);
        window.ScannerService.continuousMode = args?.continuous || false;

        if (!callback) {
            console.error("❌ openScanner requiere un callback");
            return;
        }

        modal.classList.remove('hidden');
        modal.classList.add('active');

        const ready = await window.ScannerService.requestCamera(video);
        if (ready) {
            window.ScannerService.scan((code) => {
                const barcodeEvent = typeof CustomEvent === 'function'
                    ? new CustomEvent('barcodeScanned', { detail: { code } })
                    : { type: 'barcodeScanned', detail: { code } };
                window.dispatchEvent(barcodeEvent);
                callback(code);
                
                if (window.bridgeScanToSearch) window.bridgeScanToSearch(code);

                if (!window.ScannerService.continuousMode) {
                    modal.classList.add('hidden');
                    modal.classList.remove('active');
                    window.ScannerService.hardStop();
                }
            });
        } else {
            if (typeof showToast === 'function') showToast("❌ No se pudo acceder a la cámara", "error");
            modal.classList.add('hidden');
            modal.classList.remove('active');
        }
    },
    writable: false,
    configurable: true
});

console.log('✅ [SCANNER] Motor V6.4 (Universal Mobile) cargado correctamente.');
