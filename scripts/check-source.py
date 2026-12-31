"""Check tracked files and both panel copies without launching SCUM."""
import json
from pathlib import Path, PurePosixPath
import subprocess

ROOT = Path(__file__).resolve().parents[1]
META = [
    ".gitattributes",
    ".github/CODEOWNERS",
    ".github/ISSUE_TEMPLATE/bug.yml",
    ".github/ISSUE_TEMPLATE/config.yml",
    ".github/ISSUE_TEMPLATE/feature.yml",
    ".github/ISSUE_TEMPLATE/fork-integration.yml",
    ".github/PULL_REQUEST_TEMPLATE.md",
    ".github/copilot-instructions.md",
    ".github/workflows/dco.yml",
    ".github/workflows/fork-watch.yml",
    ".github/workflows/quality.yml",
    ".gitignore",
    "AGENTS.md",
    "ASSET_POLICY.md",
    "BUILD.md",
    "BUILDING.md",
    "CLAUDE.md",
    "CODE_OF_CONDUCT.md",
    "CONTRIBUTING.md",
    "DCO.md",
    "GEMINI.md",
    "GOVERNANCE.md",
    "PUBLIC_BOUNDARY.md",
    "SECURITY.md",
    "SOURCE-FILES.json",
    "SUPPORT.md",
    "build-kit.py",
    "scripts/check-source.py",
    "scripts/test-native.py"
]
CONFIG = "SCUM/Saved/ScumNeDjin/configs/"
PANEL = "SCUM/ScumNeDjin/wwwroot/"


def tracked():
    if (ROOT / ".git").exists():
        data = subprocess.check_output(["git", "ls-files", "-s", "-z"], cwd=ROOT)
        for record in data.split(b"\0"):
            if record:
                mode, name = record.split(b"\t", 1)
                if mode.split()[0] not in {b"100644", b"100755"}:
                    raise ValueError("Links and submodules cannot enter the kit")
                yield name.decode("utf8")
    else:
        for path in ROOT.rglob("*"):
            if not path.is_dir() or path.is_symlink():
                yield path.relative_to(ROOT).as_posix()


def check():
    names = json.loads((ROOT / "SOURCE-FILES.json").read_bytes())
    if not isinstance(names, list) or not names or names != sorted(set(names)):
        raise ValueError("Expected sorted, unique source names")
    expected = set(names) | set(META)
    if len({s.casefold() for s in expected}) != len(names) + len(META):
        raise ValueError("Overlapping names")
    diff = expected ^ set(tracked())
    if diff:
        raise ValueError("Check missing or unexpected paths", sorted(diff))
    modules = json.loads((ROOT / "Client/modules.json").read_bytes())
    configs = {CONFIG + k + ".json" for k in modules}
    if configs != {n for n in names if n.startswith("SCUM/Saved/")}:
        raise ValueError("Only default configurations belong in Saved")
    js = []
    for name in sorted(expected):
        rel = PurePosixPath(name)
        path = ROOT / rel
        if (rel.is_absolute() or rel.as_posix() != name or ":" in name or "\\" in name
                or any(part in {"..", ".git", "state", "private", "bin", "obj", "logs", "__pycache__"}
                       for part in rel.parts)
                or not path.is_file() or path.resolve() != path or path.stat().st_size > 8 * 1024 * 1024):
            raise ValueError(name)
        if name not in META:
            if any(part.startswith(".") for part in rel.parts):
                raise ValueError(name)
            if rel.suffix.lower() not in {
                ".cs", ".csproj", ".cpp", ".h", ".hpp", ".lua", ".py", ".ps1", ".cmd",
                ".js", ".css", ".html", ".json", ".ini", ".txt", ".md", ".svg",
            } and rel.name not in {"LICENSE", "NOTICE"}:
                raise ValueError(name)
        data = path.read_bytes()
        if b"\0" in data or data.startswith((b"MZ", b"PK\x03\x04", b"\x7fELF")):
            raise ValueError(name)
        text = data.decode("utf-8-sig")
        if name.endswith(".py"):
            compile(text, name, "exec")
        elif name.endswith(".js"):
            js.append(path)
        elif name.endswith(".json"):
            value = json.loads(text)
            if name in configs:
                flags = [v for k, v in value.items() if k.lower() == "enabled"]
                if len(flags) != 1 or flags[0] is not False:
                    raise ValueError("Expected disabled default: " + name)
        if name.startswith(("Client/wwwroot/", PANEL)):
            other = PANEL + name.removeprefix("Client/wwwroot/") if name.startswith("Client/") else (
                "Client/wwwroot/" + name.removeprefix(PANEL))
            if other not in expected or data != (ROOT / other).read_bytes():
                raise ValueError("Different client and server interface: " + name)
    for path in js:
        subprocess.run(["node", "--check", path], check=True)
    print("Checked", len(names), "kit files and", len(META), "repository files")


if __name__ == "__main__":
    check()
