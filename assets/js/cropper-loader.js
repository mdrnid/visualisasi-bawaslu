/**
 * Lazy loader untuk Cropper.js library
 * Memuat CSS dan JS hanya saat dibutuhkan untuk pertama kali
 */

let cropperLoadPromise = null;
let CropperClass = null;

/**
 * Load Cropper.js library secara lazy
 * @returns {Promise<Cropper>} Cropper class constructor
 */
export async function loadCropper() {
    // Return cached promise if already loading
    if (cropperLoadPromise) {
        return cropperLoadPromise;
    }

    // Return cached class if already loaded
    if (CropperClass) {
        return CropperClass;
    }

    cropperLoadPromise = new Promise((resolve, reject) => {
        console.log('[cropper] ⏳ Loading Cropper.js library...');

        // 1. Load CSS (tunggu selesai agar layout crop langsung rapi pada pembukaan pertama)
        const cssReady = new Promise((resCss) => {
            const existingCss = document.querySelector('link[href*="cropperjs"]');
            if (existingCss) {
                resCss();
                return;
            }
            const cssLink = document.createElement('link');
            cssLink.rel = 'stylesheet';
            cssLink.href = 'https://cdn.jsdelivr.net/npm/cropperjs@1.6.1/dist/cropper.min.css';
            cssLink.onload = () => resCss();
            cssLink.onerror = () => resCss();
            document.head.appendChild(cssLink);
        });

        // 2. Load JS
        const jsReady = new Promise((resJs, rejJs) => {
            if (window.Cropper) {
                resJs(window.Cropper);
                return;
            }
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/cropperjs@1.6.1/dist/cropper.min.js';
            script.async = true;

            script.onload = () => {
                if (window.Cropper) {
                    resJs(window.Cropper);
                } else {
                    console.error('[cropper] ✗ Cropper.js loaded but Cropper class not found on window');
                    rejJs(new Error('Cropper class not found on window'));
                }
            };

            script.onerror = (err) => {
                console.error('[cropper] ✗ Failed to load Cropper.js:', err);
                rejJs(new Error('Failed to load Cropper.js library'));
            };

            document.head.appendChild(script);
        });

        Promise.all([cssReady, jsReady])
            .then(([, CropperCtor]) => {
                CropperClass = CropperCtor;
                console.log('[cropper] ✓ Cropper.js loaded successfully');
                resolve(CropperClass);
            })
            .catch((err) => {
                cropperLoadPromise = null; // Izinkan percobaan ulang jika sempat gagal
                reject(err);
            });
    });

    return cropperLoadPromise;
}
