#!/usr/bin/env python3
"""Bounded local diagnostic retention. Call only under the launcher lock."""
import os
import stat
import sys
from pathlib import Path

MAX_BYTES = 1024 * 1024

def open_private(path):
    fd = os.open(path, os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_uid != os.geteuid():
            raise OSError("unsafe diagnostic file")
        os.fchmod(fd, 0o600)
        return fd
    except BaseException:
        os.close(fd)
        raise

def append_event(path, line, max_bytes=MAX_BYTES):
    if max_bytes < 64:
        raise ValueError("invalid retention limit")
    payload = (line.replace("\\", "\\\\").replace("\n", "\\n").replace("\r", "\\r") + "\n").encode("utf-8")
    if len(payload) > max_bytes:
        payload = b"[supervisor] oversized diagnostic omitted\n"
    path = Path(path)
    archive = path.with_name(path.name + ".1")
    fd = open_private(path)
    try:
        if os.fstat(fd).st_size + len(payload) > max_bytes:
            if os.path.lexists(archive):
                old = open_private(archive)
                os.close(old)
            # Preserve the previous generation, including any oversized pre-existing file.
            os.replace(path, archive)
            os.close(fd)
            fd = None
            fd = open_private(path)
        with os.fdopen(fd, "ab") as output:
            fd = None
            output.write(payload)
            output.flush()
            os.fsync(output.fileno())
    finally:
        if fd is not None:
            os.close(fd)

if __name__ == "__main__":
    append_event(sys.argv[1], sys.argv[2])
