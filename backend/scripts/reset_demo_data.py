"""
CROSSGUARD AI - Safe Admin Demo Data Reset Script

Clears demo/uploaded video jobs, incidents, detections, tracked objects,
alert latency logs, evaluation records, and camera records (unless --keep-cameras),
along with uploaded and processed media files, while preserving:
- SQLite schema & indexes
- Application source code & .env / Firebase configuration
- YOLO model weights (e.g. yolo11n.pt)
- .gitkeep and crossguard_bytetrack.yaml

Usage:
    # Preview what will be affected (safe dry-run, no changes made):
    .\\.venv\\Scripts\\python.exe scripts\\reset_demo_data.py --dry-run

    # Execute backup + reset:
    .\\.venv\\Scripts\\python.exe scripts\\reset_demo_data.py --execute
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from pathlib import Path
import shutil
import sqlite3
import sys
from typing import Any, Dict, List

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import settings
from app.database import init_db

TABLES_IN_DELETE_ORDER = [
    "alert_latency_logs",
    "incidents",
    "detections",
    "tracked_objects",
    "video_jobs",
    "ground_truth_annotations",
    "model_evaluations",
    "cameras",
]

PRESERVED_UPLOAD_FILES = {".gitkeep"}
PRESERVED_PROCESSED_FILES = {".gitkeep", "crossguard_bytetrack.yaml"}


def _resolve_sqlite_path(database_url: str) -> Path:
    prefix = "sqlite:///"
    if not database_url.startswith(prefix):
        raise ValueError(f"Only sqlite:/// databases are supported by this reset script (got {database_url}).")
    return Path(database_url[len(prefix):]).resolve()


def _backup_sqlite(db_path: Path, backup_dir: Path) -> Path:
    backup_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    backup_path = backup_dir / f"{db_path.stem}_backup_{ts}{db_path.suffix}"
    src = sqlite3.connect(str(db_path))
    dst = sqlite3.connect(str(backup_path))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    return backup_path


def _list_removable_entries(directory: Path, preserved_names: set[str]) -> List[Path]:
    if not directory.exists():
        return []
    return sorted(
        [p for p in directory.iterdir() if p.name not in preserved_names],
        key=lambda p: p.name,
    )


def run_demo_reset(
    db_path: Path,
    upload_dir: Path,
    processed_dir: Path,
    backup_dir: Path,
    *,
    dry_run: bool = True,
    keep_cameras: bool = False,
) -> Dict[str, Any]:
    """
    Inspect or execute a complete demo data reset.
    When dry_run=True, no database rows or files are modified.
    """
    if not db_path.is_file():
        raise FileNotFoundError(f"SQLite database not found at: {db_path}")

    tables_to_clear = [
        t for t in TABLES_IN_DELETE_ORDER if not (keep_cameras and t == "cameras")
    ]

    conn = sqlite3.connect(str(db_path))
    try:
        cur = conn.cursor()
        existing_tables = {
            r[0]
            for r in cur.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
            ).fetchall()
        }
        row_counts: Dict[str, int] = {}
        for t in tables_to_clear:
            if t in existing_tables:
                row_counts[t] = int(cur.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0])
            else:
                row_counts[t] = 0
    finally:
        conn.close()

    upload_entries = _list_removable_entries(upload_dir, PRESERVED_UPLOAD_FILES)
    processed_entries = _list_removable_entries(processed_dir, PRESERVED_PROCESSED_FILES)

    report: Dict[str, Any] = {
        "dry_run": dry_run,
        "db_path": str(db_path),
        "backup_path": None,
        "keep_cameras": keep_cameras,
        "table_row_counts_before": row_counts,
        "upload_files_targeted": [str(p) for p in upload_entries],
        "processed_entries_targeted": [str(p) for p in processed_entries],
        "table_row_counts_after": dict(row_counts),
        "files_removed": 0,
    }

    if dry_run:
        return report

    # 1. Backup database before modifying anything
    backup_path = _backup_sqlite(db_path, backup_dir)
    report["backup_path"] = str(backup_path)

    # 2. Clear demo/operational tables in a single transaction while preserving schema
    conn = sqlite3.connect(str(db_path))
    try:
        cur = conn.cursor()
        cur.execute("PRAGMA foreign_keys = OFF;")
        cur.execute("BEGIN;")
        for t in tables_to_clear:
            if t in existing_tables:
                cur.execute(f'DELETE FROM "{t}";')
        conn.commit()
        cur.execute("VACUUM;")
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

    # Ensure schema & indexes remain intact
    if db_path == _resolve_sqlite_path(settings.DATABASE_URL):
        init_db()

    # 3. Remove uploaded and processed media files
    removed_count = 0
    for p in upload_entries:
        if p.is_dir():
            shutil.rmtree(p)
        elif p.exists():
            p.unlink()
        removed_count += 1

    for p in processed_entries:
        if p.is_dir():
            shutil.rmtree(p)
        elif p.exists():
            p.unlink()
        removed_count += 1

    # 4. Verify post-reset counts
    conn = sqlite3.connect(str(db_path))
    try:
        cur = conn.cursor()
        after_counts: Dict[str, int] = {}
        for t in tables_to_clear:
            if t in existing_tables:
                after_counts[t] = int(cur.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0])
            else:
                after_counts[t] = 0
        report["table_row_counts_after"] = after_counts
    finally:
        conn.close()

    report["files_removed"] = removed_count
    return report


def main() -> int:
    parser = argparse.ArgumentParser(
        description="CROSSGUARD AI safe admin demo data reset utility."
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--dry-run",
        action="store_true",
        help="Preview affected database tables and files without modifying anything (default).",
    )
    mode.add_argument(
        "--execute",
        action="store_true",
        help="Create a SQLite backup and permanently delete demo records and media files.",
    )
    parser.add_argument(
        "--keep-cameras",
        action="store_true",
        help="Preserve existing camera definitions while clearing videos, detections, and incidents.",
    )
    args = parser.parse_args()

    dry_run = not args.execute
    db_path = _resolve_sqlite_path(settings.DATABASE_URL)
    upload_dir = Path(settings.UPLOAD_DIR).resolve()
    processed_dir = Path(settings.PROCESSED_DIR).resolve()
    backup_dir = (BACKEND_DIR / "backups").resolve()

    result = run_demo_reset(
        db_path=db_path,
        upload_dir=upload_dir,
        processed_dir=processed_dir,
        backup_dir=backup_dir,
        dry_run=dry_run,
        keep_cameras=args.keep_cameras,
    )

    print("=== CROSSGUARD AI DEMO DATA RESET ===")
    print(f"Mode: {'DRY-RUN (no changes made)' if dry_run else 'EXECUTED'}")
    print(f"Database: {result['db_path']}")
    if result["backup_path"]:
        print(f"Backup created: {result['backup_path']}")
    print("Database table row counts:")
    for table, before in result["table_row_counts_before"].items():
        after = result["table_row_counts_after"][table]
        print(f"  - {table}: {before} -> {after}")
    print(f"Upload files targeted ({len(result['upload_files_targeted'])}):")
    for f in result["upload_files_targeted"]:
        print(f"  - {f}")
    print(f"Processed entries targeted ({len(result['processed_entries_targeted'])}):")
    for f in result["processed_entries_targeted"]:
        print(f"  - {f}")
    if not dry_run:
        print(f"Total media entries removed: {result['files_removed']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
