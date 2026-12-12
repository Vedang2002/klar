"""Load the packaged demo visits into a new, empty installation."""
import json
import logging
import re
import shutil
import tempfile
import uuid
from pathlib import Path
from urllib.parse import urlparse

from . import config, store

DEMO_DIR = Path(__file__).resolve().parent.parent / "demo"
log = logging.getLogger(__name__)


def _trace_url(url):
    if not url:
        return url
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return ""
    return url


def _read_snapshot():
    result = []
    for folder in sorted(p for p in (DEMO_DIR / "visits").iterdir() if p.is_dir()):
        state = json.loads((folder / "visit.json").read_text(encoding="utf-8"))
        history = json.loads((folder / "runs.json").read_text(encoding="utf-8"))
        score = json.loads((DEMO_DIR / "eval" / f"{folder.name}.json").read_text(encoding="utf-8"))
        vid = state["id"]
        if not isinstance(vid, str) or not re.fullmatch(r"[0-9a-f]{10}", vid):
            raise ValueError(f"invalid demo visit id in {folder.name}")
        if score.get("visit_id") != vid:
            raise ValueError(f"score does not refer to {folder.name}")
        photo_dir = folder / "photos"
        files = list(photo_dir.iterdir())
        if any(p.is_symlink() or not p.is_file() for p in files):
            raise ValueError(f"invalid photo file in {folder.name}")
        for pid in state["photos"]:
            if not re.fullmatch(r"[0-9a-f]{8}", pid):
                raise ValueError(f"invalid photo id in {folder.name}")
            if any(not (photo_dir / f"{pid}.{kind}.jpg").is_file() for kind in ("keep", "model", "thumb")):
                raise ValueError(f"missing photo file in {folder.name}")
        runs = history["runs"]
        ids = {r["id"] for r in runs}
        if len(ids) != len(runs) or any(r.get("parent_id") is not None and r["parent_id"] not in ids for r in runs):
            raise ValueError(f"invalid run history in {folder.name}")
        if any(i not in ids for i in state.get("runs", [])) or (
                state.get("run_id") is not None and state["run_id"] not in ids):
            raise ValueError(f"missing referenced run in {folder.name}")
        if any(step["run_id"] not in ids for step in history["steps"]):
            raise ValueError(f"orphan step in {folder.name}")
        result.append((folder.name, state, history, score, photo_dir))
    return result


def _insert_history(db, history):
    ids = {}
    for run in history["runs"]:
        row = db.execute(
            "INSERT INTO runs (goal, trigger, status, started, ended, summary, role, parent_id) "
            "VALUES (?,?,?,?,?,?,?,NULL)",
            tuple(run[k] for k in ("goal", "trigger", "status", "started", "ended", "summary", "role")),
        )
        ids[run["id"]] = row.lastrowid
    for run in history["runs"]:
        if run.get("parent_id") is not None:
            db.execute("UPDATE runs SET parent_id=? WHERE id=?", (ids[run["parent_id"]], ids[run["id"]]))
    for step in history["steps"]:
        db.execute("INSERT INTO steps (run_id, ts, kind, name, payload) VALUES (?,?,?,?,?)",
                   (ids[step["run_id"]], *(step[k] for k in ("ts", "kind", "name", "payload"))))
    return ids


def seed_if_empty() -> int:
    created_dirs, created_scores, stage = [], [], None
    try:
        if not config.SEED_DEMO or not (DEMO_DIR / "visits").is_dir():
            return 0
        if store.q("SELECT 1 FROM visits LIMIT 1"):
            return 0
        snapshots = _read_snapshot()
        if not snapshots:
            return 0
        config.VISITS_DIR.mkdir(parents=True, exist_ok=True)
        stage = Path(tempfile.mkdtemp(prefix=".demo-", dir=config.VISITS_DIR))
        for name, _, _, _, photo_dir in snapshots:
            shutil.copytree(photo_dir, stage / name)
        with store._lock, store._conn() as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT 1 FROM visits LIMIT 1").fetchone():
                return 0
            copy_scores = not config.EVAL_DIR.exists() or not any(config.EVAL_DIR.iterdir())
            if copy_scores:
                config.EVAL_DIR.mkdir(parents=True, exist_ok=True)
            for name, state, history, score, _ in snapshots:
                old_id, vid = state["id"], state["id"]
                while (config.VISITS_DIR / vid).exists() or db.execute(
                        "SELECT 1 FROM visits WHERE id=?", (vid,)).fetchone():
                    vid = uuid.uuid4().hex[:10]
                ids = _insert_history(db, history)
                state["id"] = vid
                state["runs"] = [ids[i] for i in state.get("runs", [])]
                if state.get("run_id") is not None:
                    state["run_id"] = ids[state["run_id"]]
                state.update(stage="idle", error=None, progress=[])
                if "trace_url" in state:
                    state["trace_url"] = _trace_url(state["trace_url"])
                db.execute("INSERT INTO visits (id, name, created, updated, version, state) VALUES (?,?,?,?,?,?)",
                           (vid, state["name"], state["created"], state["updated"], state["version"],
                            json.dumps(state, ensure_ascii=False)))
                target = config.VISITS_DIR / vid
                (stage / name).rename(target)
                created_dirs.append(target)
                if copy_scores:
                    target_score = config.EVAL_DIR / f"{name}.json"
                    if vid == old_id:
                        payload = (DEMO_DIR / "eval" / f"{name}.json").read_bytes()
                    else:
                        score["visit_id"] = vid
                        payload = (json.dumps(score, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
                    with target_score.open("xb") as output:
                        created_scores.append(target_score)
                        output.write(payload)
            shutil.rmtree(stage)
            stage = None
        return len(snapshots)
    except Exception:
        for path in created_dirs:
            shutil.rmtree(path, ignore_errors=True)
        for path in created_scores:
            try:
                path.unlink(missing_ok=True)
            except OSError:
                log.exception("Could not remove incomplete demo score")
        log.exception("Could not load demo visits")
        return 0
    finally:
        if stage is not None:
            try:
                shutil.rmtree(stage, ignore_errors=True)
            except OSError:
                log.exception("Could not remove demo staging directory")
