"""Refresh the packaged demo from the four locally evaluated test visits."""
import argparse
import json
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app import config, photos, store, visits  # noqa: E402

NAMES = ("aydin", "petersen", "novak", "schmitz")
IMAGES = (".jpg", ".jpeg", ".png", ".webp")


def _write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _source_segments(folder, spec):
    expected = []

    def add(kind, segments):
        for segment in segments:
            text = str(segment.get("text") or "").strip()
            if text:
                expected.append((kind, str(segment.get("speaker") or "Speaker"), text, segment.get("timeSeconds")))

    if spec.get("transcript"):
        transcript = json.loads((folder / spec["transcript"]).read_text(encoding="utf-8"))
        add("transcript", transcript["segments"])
    for note in spec.get("notes", []):
        add("voice_note", [{"speaker": "Consultant", "text": note}])
    for message in spec.get("messages", []):
        lines = (folder / message).read_text(encoding="utf-8").splitlines()
        add("message", [{"speaker": "Homeowner", "text": line} for line in lines])
    return expected


def _audit_inputs(folder, spec, state, photo_dir):
    actual = [(source["kind"], segment["speaker"], segment["text"], segment.get("t"))
              for source in state["sources"] for segment in source["segments"]]
    if actual != _source_segments(folder, spec):
        raise ValueError(f"{folder.name}: visit text does not match its own test inputs")
    expected_names = spec.get("photos", [])
    if sorted(p["name"] for p in state["photos"].values()) != sorted(expected_names):
        raise ValueError(f"{folder.name}: visit photos do not match its own test inputs")
    expected_files = set()
    for pid, photo in state["photos"].items():
        matches = [p for p in sorted((folder / "photos").iterdir())
                   if p.is_file() and p.name.startswith(photo["name"]) and p.suffix.lower() in IMAGES]
        if len(matches) != 1:
            raise ValueError(f"{folder.name}: photo {photo['name']} is not uniquely available")
        prepared = photos.prepare(matches[0].read_bytes())
        for kind in ("keep", "model", "thumb"):
            filename = f"{pid}.{kind}.jpg"
            expected_files.add(filename)
            path = photo_dir / filename
            if path.is_symlink() or not path.is_file() or path.read_bytes() != prepared[kind]:
                raise ValueError(f"{folder.name}: {filename} is not derived from its own test photo")
    actual_files = {p.name for p in photo_dir.iterdir()}
    if actual_files != expected_files:
        raise ValueError(f"{folder.name}: unexpected files in the visit photo directory")


def _history(state):
    ids = list(dict.fromkeys([*(state.get("runs") or []),
                              *([state["run_id"]] if state.get("run_id") is not None else [])]))
    runs, steps = [], []
    for rid in ids:
        found = store.q("SELECT * FROM runs WHERE id=?", (rid,))
        if len(found) != 1:
            raise ValueError(f"missing run {rid} for {state['name']}")
        runs.append(found[0])
        steps.extend(store.q("SELECT * FROM steps WHERE run_id=? ORDER BY id", (rid,)))
    if any(r.get("parent_id") is not None and r["parent_id"] not in ids for r in runs):
        raise ValueError(f"external parent run for {state['name']}")
    return {"runs": runs, "steps": steps}


def export():
    if not config.DB_PATH.is_file():
        raise FileNotFoundError(f"no visit database at {config.DB_PATH}")
    store.init()
    listing = visits.listing()
    with tempfile.TemporaryDirectory(prefix=".demo-export-", dir=ROOT) as temporary:
        stage = Path(temporary) / "demo"
        (stage / "visits").mkdir(parents=True)
        (stage / "eval").mkdir()
        for name in NAMES:
            folder = ROOT / "tests" / "visits" / name
            spec = json.loads((folder / "visit.json").read_text(encoding="utf-8"))
            row = next((v for v in listing if v["name"] == f"Test · {spec['name']}"), None)
            if not row:
                raise ValueError(f"no test visit for {name}")
            state = visits.load(row["id"])
            if not state.get("ran") or state.get("stage") in ("running", "checking", "error"):
                raise ValueError(f"newest test visit for {name} is not finished")
            photo_dir = config.VISITS_DIR / row["id"]
            _audit_inputs(folder, spec, state, photo_dir)
            score_path = config.EVAL_DIR / f"{name}.json"
            score = json.loads(score_path.read_text(encoding="utf-8"))
            if score.get("visit_id") != row["id"]:
                raise ValueError(f"score for {name} is not for its newest test visit")
            dest = stage / "visits" / name
            dest.mkdir()
            if state.get("trace_url"):  # a link into a private Langfuse project is a dead link for everyone else
                state["trace_url"] = ""
            _write_json(dest / "visit.json", state)
            _write_json(dest / "runs.json", _history(state))
            shutil.copytree(photo_dir, dest / "photos")
            shutil.copy2(score_path, stage / "eval" / f"{name}.json")
            print(f"{name}: {len(state['photos'])} photos, {len(state.get('runs') or [])} runs")
        target = ROOT / "demo"
        backup = Path(temporary) / "previous-demo"
        if target.exists():
            target.rename(backup)
        try:
            stage.rename(target)
        except Exception:
            if backup.exists():
                backup.rename(target)
            raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("export",))
    args = parser.parse_args()
    if args.command == "export":
        export()
