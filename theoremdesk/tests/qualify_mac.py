"""Local Apple Silicon only. Emits a shareable JSON receipt to stdout."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import tempfile
import time

TESTS = Path(__file__).resolve().parent


def digest(path):
    sha = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(2**20), b''):
            sha.update(block)
    return sha.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dmg', type=Path)
    parser.add_argument('sha256')
    parser.add_argument('models', type=Path)
    parser.add_argument('--metal', action='store_true')
    args = parser.parse_args()
    receipt = dict(architecture=platform.machine(), macOS=platform.mac_ver()[0], steps=[], ok=False)
    stage = 'native non-admin Mac required'
    try:
        if (platform.system(), platform.machine()) != ('Darwin', 'arm64') or os.getuid() == 0 or os.getenv('GITHUB_ACTIONS'):
            raise RuntimeError()
        stage = 'checksum'
        receipt['sha256'] = digest(args.dmg)
        if receipt['sha256'] != args.sha256.lower():
            raise ValueError()
        with tempfile.TemporaryDirectory(prefix='TD β ') as tmp:
            home = Path(tmp).resolve()
            mount = home/'Mounted preview'
            mount.mkdir()
            env = dict(HOME=str(home), TMPDIR=str(home), CFFIXED_USER_HOME=str(home),
                       PATH=os.environ['PATH'], LANG='en_US.UTF-8', PIP_NO_INDEX='1',
                       HTTP_PROXY='http://127.0.0.1:9', HTTPS_PROXY='http://127.0.0.1:9',
                       NO_PROXY='localhost,127.0.0.1')

            def run(label, *cmd):
                nonlocal stage
                stage = label
                start = time.monotonic()
                out = subprocess.run(cmd, env=env, check=True, capture_output=True, timeout=1800)
                receipt['steps'].append(dict(name=label, seconds=round(time.monotonic()-start, 3)))
                return out.stdout.decode().strip()

            receipt['chip'] = run('chip', 'sysctl', '-n', 'machdep.cpu.brand_string')
            receipt['ram'] = int(run('RAM', 'sysctl', '-n', 'hw.memsize'))
            receipt['candidate'] = args.dmg.stem.split('-')[-1] if args.dmg.stem.startswith('TheoremDesk-darwin-arm64-') and all(c in '0123456789abcdef' for c in args.dmg.stem.split('-')[-1]) else 'verify against digest'
            receipt['harnessCommit'] = run('Git', 'git', '-C', TESTS, 'rev-parse', 'HEAD')
            run('image integrity', 'hdiutil', 'verify', args.dmg.resolve())
            run('mount', 'hdiutil', 'attach', '-readonly', '-nobrowse', '-mountpoint', mount, args.dmg.resolve())
            try:
                res = mount/'TheoremDesk.app/Contents/Resources'
                core = res/'app/extensions/theoremdesk.theoremdesk-core'
                python = res/'tools/python/bin/python3'
                tex = next((res/'tools/tinytex/bin').glob('*/pdflatex')).parent
                for binary in [res.parent/'MacOS/TheoremDesk', python, res/'tools/ai/llama/llama-server', tex/'pdflatex']:
                    run('arm64 '+binary.name, 'lipo', '-verify_arch', 'arm64', binary.resolve())
                for n in (1, 2):
                    run('bootstrap '+str(n), 'node', TESTS/'first_launch.js', core/'out', res, home/'data')
                run('scientific Python', python, '-I', '-c', 'import numpy, scipy, jupyter_core, pypdf')
                env['TD_TEMPLATE_ROOT'] = str(core/'latex-templates')
                templates = run('built-ins', 'bash', TESTS.parent/'test_templates.sh', tex, python)
                if templates.count(' compiles') < 22:
                    raise ValueError()
                receipt['templates'] = templates.count(' compiles')
                # Use current tests against the candidate implementation, even on an older image.
                run('snapshots', python, '-I', '-B', '-c',
                    "import sys, runpy; sys.path.insert(0, sys.argv.pop(1)); "
                    "runpy.run_path(sys.argv.pop(1), run_name='__main__')",
                    core/'scripts', TESTS.parent/'extensions/theoremdesk-core/scripts/test_snapshots.py')
                for mode, minimum in [('workflow', 17), ('latex', 10)]:
                    result = home/(mode+'.json')
                    env['TD_APP_TEST_OUT'] = str(result)
                    run('editor '+mode, 'bash', TESTS/'run_app.sh', mount, mode)
                    data = json.loads(result.read_text())
                    if data['stage'] != 'finished' or len(data['steps']) < minimum or not all(s['ok'] for s in data['steps']):
                        raise ValueError()
                    receipt[mode] = len(data['steps'])
                for backend in (['cpu', 'metal'] if args.metal else ['cpu']):
                    env['TD_METAL'] = str(int(backend == 'metal'))
                    result = run('research '+backend, 'node', TESTS/'research_smoke.js', res, args.models.resolve())
                    receipt[backend] = json.loads(result)
            finally:
                failed = stage
                run('detach', 'hdiutil', 'detach', mount)
                stage = failed
        receipt['ok'] = True
    except Exception as error:
        receipt.update(failed=stage, error=type(error).__name__)
    print(json.dumps(receipt, indent=2))
    return int(not receipt['ok'])


if __name__ == '__main__':
    raise SystemExit(main())
