#!/usr/bin/python3 -I
"""Forced SSH command. Installed by an administrator, outside the web root."""
import datetime
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import zipfile


ROOT = Path('/var/www/world-time')
RELEASES = ROOT / 'releases'
SHARED = ROOT / 'shared/assets'
CURRENT = ROOT / 'current'
MAX_SIZE = 64 * 1024 * 1024
# Installed alongside the forced command by the administrator, outside the uploaded ZIP.
SITES = json.loads(Path(__file__).with_name('world-time-sites.json').read_text())
PAGES = {site['entry'] for site in SITES.values()}
if 'index.html' not in PAGES or not all(re.fullmatch(r'(?:[a-z][a-z0-9-]*/)?index\.html', page) for page in PAGES):
    raise ValueError('Invalid site entry path')


def digest(data):
    return hashlib.sha256(data).hexdigest()


def releases():
    return sorted((p for p in RELEASES.iterdir() if re.fullmatch('[a-f0-9]{40}', p.name)),
                  key=lambda p: p.stat().st_mtime_ns, reverse=True)


def unpack(payload, stage):
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        if len(archive.filelist) > 512 or sum(f.file_size for f in archive.filelist) > MAX_SIZE:
            raise ValueError('Archive too large')
        directories = {'assets/'} | {page.removesuffix('index.html') for page in PAGES if '/' in page}
        for directory in directories:
            (stage / directory).mkdir()
        for member in archive.filelist:
            name = member.filename
            if name in directories:
                continue
            if name not in PAGES and not re.fullmatch(r'favicon\.svg|assets/[\w.-]+-[\w-]{8,}\.[\w]+', name):
                raise ValueError('Unexpected file in build')
            # Only create regular files, never reproduce ZIP permissions or links.
            with (stage / name).open('xb') as output:
                output.write(archive.read(member))
    for page in PAGES:
        html = (stage / page).read_text()
        entries = re.findall(r'(?:src|href)="/assets/([^"/]+)"', html)
        if not any(name.endswith('.js') for name in entries) or not any(name.endswith('.css') for name in entries):
            raise ValueError(f'Missing JS or CSS entry point in {page}')
        if not all((stage / 'assets' / name).is_file() for name in entries):
            raise ValueError(f'Incomplete build for {page}')


def receive(sha, size, checksum):
    if not 0 < size <= MAX_SIZE:
        raise ValueError('Invalid size')
    payload = sys.stdin.buffer.read(size)
    if len(payload) != size or digest(payload) != checksum:
        raise ValueError('Upload checksum failed')
    target = RELEASES / sha
    with tempfile.TemporaryDirectory(dir=ROOT / 'incoming') as tmp:
        stage = Path(tmp) / 'site'
        stage.mkdir()
        unpack(payload, stage)
        if target.exists():
            if manifest(stage) != manifest(target):
                raise ValueError('This commit already has a different build')
            return target
        version = {'commit': sha, 'version': sha[:12], 'branch': 'main',
                   'deployedAt': datetime.datetime.now(datetime.timezone.utc).isoformat()}
        (stage / 'version.json').write_text(json.dumps(version) + '\n')
        for asset in (stage / 'assets').iterdir():
            shared = SHARED / asset.name
            if shared.exists():
                if shared.read_bytes() != asset.read_bytes():
                    raise ValueError('Asset name collision')
                asset.unlink()
                os.link(shared, asset)
            else:
                os.link(asset, shared)
        stage.rename(target)
    return target


def manifest(site):
    return {str(p.relative_to(site)): digest(p.read_bytes()) for p in site.rglob('*')
            if p.is_file() and p.name != 'version.json'}


def switch(site):
    link = ROOT / 'next'
    link.unlink(missing_ok=True)
    link.symlink_to(site)
    link.replace(CURRENT)


def abort(*_):
    raise RuntimeError('Release interrupted or timed out')


def activate(target, previous):
    confirmed = False
    try:
        switch(target)
        version = subprocess.check_output([
            '/usr/bin/curl', '-fsS', '--max-time', '10', '--resolve',
            'efunrose.com:443:127.0.0.1', 'https://efunrose.com/version.json'])
        if json.loads(version)['commit'] != target.name:
            raise RuntimeError('Origin version mismatch')
        print(json.dumps({'commit': target.name, 'files': manifest(target)}), flush=True)
        if sys.stdin.buffer.readline(64) != b'confirm\n':
            raise RuntimeError('Public checks were not confirmed')
        os.utime(target)
        confirmed = True
    finally:
        signal.alarm(0)
        if not confirmed:
            switch(previous)
            print('Restored', previous.name, file=sys.stderr)


def main():
    command = os.environ.get('SSH_ORIGINAL_COMMAND', '')
    previous = CURRENT.resolve(strict=True)
    existing = releases()
    if command == 'status':
        print('Current:', previous.name)
        print('Available:', *(p.name for p in existing))
        return
    deploy = re.fullmatch(r'deploy ([a-f0-9]{40}) (\d{1,8}) ([a-f0-9]{64})', command)
    rollback = re.fullmatch(r'rollback ([a-f0-9]{7,40})', command)
    if deploy:
        sha, size, checksum = deploy.groups()
        target = receive(sha, int(size), checksum)
    elif rollback:
        matches = [p for p in existing if p.name.startswith(rollback[1])]
        if len(matches) != 1:
            raise ValueError('Unknown or ambiguous release')
        target = matches[0]
    else:
        raise ValueError('Allowed commands: status, deploy, rollback')

    try:
        activate(target, previous)
    except Exception:
        if deploy and target != previous and target not in existing:
            shutil.rmtree(target)
        raise
    for expired in releases()[5:]:
        if expired != target:
            shutil.rmtree(expired)
    print('Live:', target.name)
    print('Available:', *(p.name for p in releases()))


if __name__ == '__main__':
    os.umask(0o022)
    for sig in (signal.SIGALRM, signal.SIGHUP, signal.SIGTERM):
        signal.signal(sig, abort)
    signal.alarm(180)
    with (ROOT / 'incoming/lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            main()
        except Exception as error:
            sys.exit(str(error))
