"""Start the restricted, local repository lab on ports 3003 and 8012."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1] / 'trusted-engine'


def main():
    node = shutil.which('node')
    if not node or not (ROOT / 'apps/orchestrator/node_modules/@future-agi/omega-core').exists():
        raise SystemExit('Install the trusted-engine Node dependencies first.')
    (ROOT / 'runs').mkdir(exist_ok=True)
    env = dict(os.environ, EVOLVE_PYTHON=sys.executable, EVOLVE_LAB_PORT='8012',
               EVOLVE_LAB_DB=str(ROOT / 'runs/website-v1.sqlite'))
    def start_worker():
        return subprocess.Popen([node, 'apps/orchestrator/src/lab.js'], cwd=ROOT, env=env)
    worker = start_worker()
    web = subprocess.Popen([node, 'node_modules/next/dist/bin/next', 'dev', '-H', '127.0.0.1', '-p', '3003'],
                           cwd=ROOT / 'apps/web', env=env)
    print('Open http://localhost:3003. Press Ctrl+C to stop.', flush=True)
    try:
        restarts = []
        while web.poll() is None:
            if worker.poll() is not None:
                now = time.monotonic()
                restarts = [t for t in restarts if now - t < 60]
                if len(restarts) >= 3:
                    print('Repository worker restarted too often. Check launcher-error.log.', flush=True)
                    break
                restarts.append(now)
                print('Restarting repository worker from saved stages.', flush=True)
                worker = start_worker()
            time.sleep(1)
    except KeyboardInterrupt:
        pass
    finally:
        for process in (worker, web):
            if process.poll() is None:
                process.terminate()
        for process in (worker, web):
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


if __name__ == '__main__':
    main()
