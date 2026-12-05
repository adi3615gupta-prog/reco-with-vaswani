// Loads the Inter TTF files (base64) for the audit PDF. Returns null on any failure so the PDF falls back to Helvetica.

let cached: { regular: string; bold: string } | null = null;

async function fetchBase64(url: string): Promise<string> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Font fetch failed: ${url}`);
    if ((res.headers.get('content-type') || '').includes('text/html')) throw new Error(`Not a font: ${url}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const magic = String.fromCharCode(...bytes.subarray(0, 4));
    if (magic !== '\x00\x01\x00\x00' && magic !== 'true' && magic !== 'OTTO') {
        throw new Error(`Not a TTF file: ${url}`);
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
}

export async function loadInterFonts(): Promise<{ regular: string; bold: string } | null> {
    if (cached) return cached;
    try {
        const [regular, bold] = await Promise.all([
            fetchBase64('/fonts/Inter-Regular.ttf'),
            fetchBase64('/fonts/Inter-Bold.ttf'),
        ]);
        cached = { regular, bold };
        return cached;
    } catch {
        return null;
    }
}
