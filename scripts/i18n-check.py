"""Lists UI strings used with t('...') in the source that have no entry in a dictionary.

Usage:  python scripts/i18n-check.py            (checks src/i18n/en.ts)
        python scripts/i18n-check.py de         (checks src/i18n/de.ts)

Keys are the French source texts. Strings coming from data (material names, RAL colours,
shortcut labels, environment names…) are translated at display time and listed in their own files;
the runtime check `window.__lightkey.i18nMissing()` (dev server) catches those too.
"""
import io, json, re, sys
from pathlib import Path

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
root = Path(__file__).resolve().parent.parent
lang = sys.argv[1] if len(sys.argv) > 1 else 'en'
dict_src = (root / 'src' / 'i18n' / f'{lang}.ts').read_text(encoding='utf-8')
known = set(json.loads('"' + m + '"') for m in re.findall(r'^\s*"((?:\\.|[^"\\])*)"\s*:', dict_src, re.M))

call = re.compile(r"\bt\(\s*(['\"])((?:\\.|(?!\1).)*)\1")
used = {}
for f in list((root / 'src').rglob('*.ts')) + list((root / 'src').rglob('*.tsx')):
    if 'i18n' in f.parts:
        continue
    for m in call.finditer(f.read_text(encoding='utf-8')):
        q, s = m.group(1), m.group(2)
        key = json.loads('"' + s + '"') if q == '"' else s.replace("\\'", "'")
        used.setdefault(key, f.relative_to(root).as_posix())

SKIP = {'Ortho', 'AgX', 'ACES', 'MP4', 'WebM', 'PNG', 'RAL', 'mm', 'cm', 'Lightkey Studio'}  # identical in every language
missing = [(k, f) for k, f in used.items() if k not in known and k not in SKIP and re.search(r'[A-Za-zÀ-ÿ]{2}', k)]
for k, f in sorted(missing, key=lambda x: x[1]):
    print(f'{f}: {k}')
print(f'\n{len(used)} keys used, {len(missing)} without a {lang} translation')
