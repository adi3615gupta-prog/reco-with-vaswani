/**
 * Website CMA Report: runs the desktop's own scripts/cma/cma_generator.py in the browser with
 * Pyodide (Python as WebAssembly) and openpyxl, so the Excel matches the desktop report.
 * Pyodide (~10 MB) and openpyxl download from public CDNs the first time CMA Report is generated;
 * the client's figures never leave the browser.
 */
import script from '../../../scripts/cma/cma_generator.py?raw';

const PYODIDE_URL = 'https://cdn.jsdelivr.net/pyodide/v0.28.3/full/';

let ready: Promise<{ py: any; ns: any }> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error('Python engine download nahi hua. Internet check karein.'));
    document.head.appendChild(el);
  });
}

async function init() {
  if (!(window as any).loadPyodide) await loadScript(`${PYODIDE_URL}pyodide.js`);
  const py = await (window as any).loadPyodide({ indexURL: PYODIDE_URL });
  await py.loadPackage('micropip');
  await py.pyimport('micropip').install('openpyxl');
  // Own namespace with a module name, so the script's `if __name__ == "__main__"` block does not run.
  const ns = py.globals.get('dict')();
  ns.set('__name__', 'cma_generator');
  py.runPython(script, { globals: ns });
  return { py, ns };
}

/** Same Excel the desktop's POST /api/cma/generate returns. */
export async function generateCmaWorkbook(payload: unknown): Promise<Uint8Array> {
  ready ??= init();
  let state: Awaited<typeof ready>;
  try {
    state = await ready;
  } catch (e) {
    ready = null; // let the next click try the download again
    throw e;
  }
  const out = `/tmp/cma_${Date.now()}.xlsx`;
  state.ns.set('_payload_json', JSON.stringify(payload));
  state.ns.set('_out_path', out);
  state.py.runPython('import json\ngenerate_cma_report(json.loads(_payload_json), _out_path)', { globals: state.ns });
  const bytes: Uint8Array = state.py.FS.readFile(out);
  state.py.FS.unlink(out);
  return bytes;
}
