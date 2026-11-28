"""Zip tally-bridge-extension/ for the Chrome Web Store and the website download."""
import pathlib, zipfile

root = pathlib.Path(__file__).resolve().parent.parent
src = root / 'tally-bridge-extension'
out = root / 'public' / 'finpulse-tally-bridge.zip'
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for f in sorted(src.rglob('*')):
        if f.is_file() and f.suffix != '.md':
            z.write(f, f.relative_to(src).as_posix())
print(out, out.stat().st_size, 'bytes')
