#!/usr/bin/env python3
"""Fail closed when the offline backend dependency set is not ready."""

from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
import tomllib
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Sequence

PYTHON_VERSION_COMMAND = (
    "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
)
DEPENDENCY_IMPORT_CHECK = (
    "import fastapi, pytest, uvicorn; print('backend dependencies ready')"
)
SUPPORTED_RANGE_PATTERN = re.compile(r">=(\d+)\.(\d+),<(\d+)\.(\d+)")
PYTHON_BINARY_PATTERN = re.compile(r"python3(?:\.(\d+))?")


class PreflightError(RuntimeError):
    """Raised when the offline Python preflight cannot safely continue."""


@dataclass(frozen=True)
class PythonSupportRange:
    minimum: tuple[int, int]
    maximum_exclusive: tuple[int, int]
    specification: str

    def supports(self, version: tuple[int, int]) -> bool:
        return self.minimum <= version < self.maximum_exclusive


@dataclass(frozen=True)
class PythonInterpreter:
    path: Path
    version: tuple[int, int]

    @property
    def version_text(self) -> str:
        return f"{self.version[0]}.{self.version[1]}"


ProcessRunner = Callable[..., subprocess.CompletedProcess[str]]


def _tail(text: str, max_lines: int = 30, max_chars: int = 5000) -> str:
    lines = text.splitlines()[-max_lines:]
    result = "\n".join(lines)
    if len(result) > max_chars:
        result = result[-max_chars:]
    return result


def load_python_support_range(root: Path) -> PythonSupportRange:
    project_path = root / "pyproject.toml"
    requirements_path = root / "backend" / "requirements.txt"
    try:
        with project_path.open("rb") as project_file:
            project = tomllib.load(project_file)
    except (OSError, tomllib.TOMLDecodeError) as error:
        message = f"Could not read {project_path}: {error}"
        raise PreflightError(message) from error

    specification = str(project.get("project", {}).get("requires-python", ""))
    normalized = re.sub(r"\s+", "", specification)
    match = SUPPORTED_RANGE_PATTERN.fullmatch(normalized)
    if not match:
        raise PreflightError(
            "pyproject.toml must declare an explicit Python minor range as "
            ">=MINOR,<NEXT_MINOR; open-ended ranges are not accepted by the "
            "offline runner."
        )

    minimum = (int(match.group(1)), int(match.group(2)))
    maximum = (int(match.group(3)), int(match.group(4)))
    if minimum[0] != 3 or maximum[0] != 3 or minimum >= maximum:
        raise PreflightError(
            f"Unsupported backend Python range {specification!r}; "
            "the offline runner currently supports bounded Python 3 minor "
            "ranges."
        )

    try:
        requirements_text = requirements_path.read_text(encoding="utf-8")
    except OSError as error:
        message = f"Could not read {requirements_path}: {error}"
        raise PreflightError(message) from error

    declared_range = None
    for line in requirements_text.splitlines():
        header = re.match(r"^\s*#\s*Supported Python range:\s*(\S+)", line)
        if header:
            declared_range = re.sub(r"\s+", "", header.group(1))
            break
    if declared_range != normalized:
        raise PreflightError(
            "backend/requirements.txt Python support comment must match "
            f"pyproject.toml ({specification})."
        )

    return PythonSupportRange(minimum, maximum, normalized)


def discover_interpreters(
    directories: Sequence[Path], runner: ProcessRunner
) -> list[PythonInterpreter]:
    found: dict[tuple[int, int], Path] = {}
    for directory in directories:
        if not directory.is_dir():
            continue
        candidates = [directory / "python3", *directory.glob("python3.[0-9]*")]
        for candidate in candidates:
            if not PYTHON_BINARY_PATTERN.fullmatch(candidate.name):
                continue
            if not candidate.is_file() or not candidate.stat().st_mode & 0o111:
                continue
            try:
                result = runner(
                    [str(candidate), "-c", PYTHON_VERSION_COMMAND],
                    capture_output=True,
                    text=True,
                    check=False,
                )
            except OSError:
                continue
            if result.returncode != 0:
                continue
            version_match = re.fullmatch(r"\s*(\d+)\.(\d+)\s*", result.stdout)
            if not version_match:
                continue
            version = (
                int(version_match.group(1)),
                int(version_match.group(2)),
            )
            if version[0] != 3:
                continue
            # Preserve the project-local symlink path. uv's cache selection can
            # differ when this is resolved to its Nix store target.
            found.setdefault(version, candidate.absolute())
    return [
        PythonInterpreter(path=path, version=version)
        for version, path in sorted(found.items())
    ]


def _run_offline_command(
    command: list[str],
    root: Path,
    runner: ProcessRunner,
    env: dict[str, str] | None,
) -> subprocess.CompletedProcess[str]:
    return runner(
        command,
        cwd=root,
        capture_output=True,
        text=True,
        check=False,
        env=env,
    )


def _combined_output(result: subprocess.CompletedProcess[str]) -> str:
    return "\n".join(part for part in (result.stdout, result.stderr) if part)


def run_preflight(
    root: Path,
    python_paths: Sequence[Path],
    uv_bin: str = "uv",
    runner: ProcessRunner = subprocess.run,
    env: dict[str, str] | None = None,
    emit: Callable[[str], None] = print,
) -> None:
    root = root.resolve()
    lock_result = _run_offline_command(
        [uv_bin, "lock", "--check", "--offline"], root, runner, env
    )
    if lock_result.returncode != 0:
        details = _tail(_combined_output(lock_result))
        raise PreflightError(
            "Offline Python lockfile validation failed; uv.lock must match "
            "pyproject.toml. Review the lock output, update the lock in an "
            "approved development environment, and rerun."
            + (f"\n{details}" if details else "")
        )
    emit("PASS offline uv.lock validation")

    support_range = load_python_support_range(root)
    interpreters = discover_interpreters(python_paths, runner)
    if not interpreters:
        raise PreflightError(
            "No installed Python 3 interpreter was found in the configured "
            f"runtime directories; expected {support_range.specification}."
        )

    for interpreter in interpreters:
        version = interpreter.version_text
        if not support_range.supports(interpreter.version):
            raise PreflightError(
                f"Python {version} is outside the declared backend support "
                "range "
                f"{support_range.specification}. Extend the range only after "
                "validating the matching offline dependency artifacts."
            )

        emit(f"Checking offline backend dependencies for Python {version}")
        dependency_result = _run_offline_command(
            [
                uv_bin,
                "run",
                "--offline",
                "--no-project",
                "--python",
                str(interpreter.path),
                "--with-requirements",
                str(root / "backend" / "requirements.txt"),
                "--",
                "python",
                "-c",
                DEPENDENCY_IMPORT_CHECK,
            ],
            root,
            runner,
            env,
        )
        if dependency_result.returncode != 0:
            details = _tail(_combined_output(dependency_result))
            environment = os.environ if env is None else env
            cache_dir = environment.get("UV_CACHE_DIR")
            if not cache_dir:
                cache_dir = str(root / ".cache" / "uv")
            cache_path = Path(cache_dir)
            raise PreflightError(
                f"Offline backend dependencies are unavailable for "
                f"Python {version}.\n"
                "Compatible artifacts or registry metadata for "
                f"backend/requirements.txt are missing from {cache_path}.\n"
                "Populate the cache for this interpreter in an approved "
                "connected development setup, then rerun; this check never "
                "downloads packages." + (f"\n{details}" if details else "")
            )
        emit(f"PASS offline backend dependency set for Python {version}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--python-paths", required=True)
    parser.add_argument("--uv-bin", default="uv")
    args = parser.parse_args()
    python_path_values = args.python_paths.split(":")
    directories = [Path(value) for value in python_path_values if value]

    try:
        run_preflight(args.root, directories, uv_bin=args.uv_bin)
    except PreflightError as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
