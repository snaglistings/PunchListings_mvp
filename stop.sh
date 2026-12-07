#!/bin/bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd)
python3 - "$ROOT" <<'PY'
import errno, fcntl, os, signal, socket, sys, time
root = sys.argv[1]
lock_path = os.path.join(root, '.git', 'punchlistings-start.lock')
pid_path = os.path.join(root, '.git', 'punchlistings-start.pid')
def available():
    occupied = []
    for port in (5000, 8001):
        with socket.socket() as s:
            s.settimeout(1)
            if s.connect_ex(('127.0.0.1', port)) == 0:
                occupied.append(port)
    return occupied
def legacy_supervisor():
    # Older start.sh instances did not publish a PID file. Require the
    # exact workspace script, lock descriptor and an actual held flock.
    matches = []
    expected = os.path.realpath(os.path.join(root, 'start.sh'))
    for name in os.listdir('/proc'):
        if not name.isdigit():
            continue
        base = '/proc/' + name
        try:
            if os.stat(base).st_uid != os.getuid():
                continue
            args = open(base + '/cmdline', 'rb').read().split(b'\0')
            if len(args) < 2 or os.path.basename(os.fsdecode(args[0])) != 'bash':
                continue
            script = os.fsdecode(args[1])
            if not os.path.isabs(script):
                script = os.path.join(os.readlink(base + '/cwd'), script)
            if os.path.realpath(script) != expected:
                continue
            if not os.path.samefile(base + '/fd/9', lock_path):
                continue
            info = open(base + '/fdinfo/9').read()
            if not any('FLOCK' in line and 'WRITE' in line for line in info.splitlines() if line.startswith('lock:')):
                continue
            start = open(base + '/stat').read().rsplit(')', 1)[1].split()[19]
            matches.append((int(name), start))
        except (OSError, ValueError, IndexError):
            continue
    if len(matches) != 1:
        raise ValueError('No unique verified legacy supervisor')
    return matches[0]
def stopped():
    ports = available()
    if ports:
        sys.exit(f'Application ports still occupied: {ports}. No unrelated processes were terminated.')
    print('PunchListings stopped. MongoDB was left running.')
with open(lock_path, 'a') as lock:
    def acquire():
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return True
        except BlockingIOError:
            return False
    if acquire():
        stopped()
        sys.exit(0)
    try:
        try:
            pid, start = open(pid_path).read().split()
            pid = int(pid)
        except (OSError, ValueError):
            pid, start = legacy_supervisor()
            print(f'Found legacy PunchListings supervisor (PID {pid}).')
        if pid <= 1:
            raise ValueError('Invalid supervisor PID')
        # A pidfd prevents signaling a reused PID between validation and shutdown.
        if not hasattr(os, 'pidfd_open') or not hasattr(signal, 'pidfd_send_signal'):
            sys.exit('Safe process signaling unavailable. Stop the original startup Shell with Ctrl+C.')
        fd = os.pidfd_open(pid)
        try:
            actual = open(f'/proc/{pid}/stat').read().rsplit(')', 1)[1].split()[19]
            if actual != start or not os.path.samefile(f'/proc/{pid}/fd/9', lock_path):
                sys.exit('Supervisor identity could not be verified. Stop the original startup Shell with Ctrl+C.')
            signal.pidfd_send_signal(fd, signal.SIGTERM)
        finally:
            os.close(fd)
    except (OSError, ValueError):
        if acquire():
            stopped()
            sys.exit(0)
        sys.exit('No verified supervisor identity. Stop the original startup Shell with Ctrl+C, then restart using the updated start.sh.')
    print('Stopping PunchListings frontend and backend...')
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if acquire():
            stopped()
            sys.exit(0)
        time.sleep(0.25)
    sys.exit('Shutdown did not finish within 30 seconds. Check the original startup Shell; MongoDB was not stopped.')
PY
