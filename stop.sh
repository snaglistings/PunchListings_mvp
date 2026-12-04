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
        pid, start = open(pid_path).read().split()
        pid = int(pid)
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
