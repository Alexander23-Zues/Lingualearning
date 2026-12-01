"""Check staged/tracked source without printing credential values."""
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PATTERNS = {
    'private Supabase key': re.compile(rb'sb_secret_[A-Za-z0-9_-]{12,}'),
    'GitHub credential': re.compile(rb'(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,})'),
    'private signing key': re.compile(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----'),
}
EXCLUDED = {'.tools', '.preview', '.vercel', '.cache', 'node_modules', '.dart_tool', '.venv', '.aws'}


def indexed_sources():
    """Read the Git index so unstaged edits cannot change what is checked."""
    listing = subprocess.check_output(['git', 'ls-files', '--stage', '-z'], cwd=ROOT)
    entries = []
    for entry in listing.split(b'\0'):
        if entry:
            metadata, name = entry.split(b'\t', 1)
            mode, oid, stage = metadata.split()
            if stage != b'0':
                raise SystemExit('Resolve index conflicts before checking the release.')
            if mode != b'160000':
                entries.append((name.decode('utf-8'), oid))
    if not entries:
        raise SystemExit('No staged/tracked source files to check. Stage the intended files first.')

    blobs = subprocess.check_output(['git', 'cat-file', '--batch'], cwd=ROOT,
                                    input=b'\n'.join(oid for _, oid in entries) + b'\n')
    offset = 0
    for name, _ in entries:
        end = blobs.index(b'\n', offset)
        _, kind, length = blobs[offset:end].split()
        if kind != b'blob':
            raise SystemExit(f'{name}: expected a staged source file')
        start = end + 1
        offset = start + int(length) + 1
        yield name, blobs[start:offset - 1]


def main():
    failures = []
    total = 0
    count = 0
    for name, data in indexed_sources():
        path = Path(name)
        parts = path.parts
        count += 1
        if set(parts) & EXCLUDED or parts[0].startswith('flutter_windows_'):
            failures.append(f'{name}: local runtime/cache must not be tracked')
        if path.name == '.env' or (path.name.startswith('.env.') and path.name != '.env.example'):
            failures.append(f'{name}: private environment file must not be tracked')
        if path.name in {'local.properties', 'key.properties'} or path.suffix in {'.jks', '.keystore'}:
            failures.append(f'{name}: local machine/signing configuration must not be tracked')
        total += len(data)
        if len(data) > 50 * 1024 * 1024:
            failures.append(f'{name}: large binary should be stored outside this source repository')
        for label, pattern in PATTERNS.items():
            match = pattern.search(data)
            if match:
                line = data[:match.start()].count(b'\n') + 1
                failures.append(f'{name}:{line}: possible {label}; value omitted')
    if failures:
        raise SystemExit('\n'.join(failures))
    print(f'Checked {count} Git index files ({total / 1048576:.2f} MiB). No credential patterns or excluded local files found.')


if __name__ == '__main__':
    main()
