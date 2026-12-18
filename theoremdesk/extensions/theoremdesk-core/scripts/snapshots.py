"""Personal TeX projects. Only inspect data, never run project code."""
import contextlib
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import sys
import tempfile
import unicodedata
import uuid
import zipfile

LIMIT = 100 * 1024**2
ASSETS = set("tex ltx cls clo sty bib bst bbl bbx cbx lbx def cfg fd toc tikz pgf png jpg jpeg pdf eps svg ttf otf woff afm pfb map enc csv dat txt md rst".split()) - {"cfg", "toc"}


def require(condition, message="Unsafe or invalid template"):
    if not condition:
        raise ValueError(message)


def safe(path):
    for node in (path, *path.parents):
        require(not node.is_symlink() and not node.is_junction(), "Links are not supported")
    return path


def parts_of(name):
    parts = name.split("/")
    require(len(parts) <= 24 and len(name) <= 512)
    for part in parts:
        require(part and part not in (".", "..") and not part.endswith((" ", ".")))
        require(not re.search(r'[<>:"\\|?*\x00-\x1f]', part))
        require(not re.match(r"^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)", part, re.I))
    return parts


def entries(source, stack):
    safe(source)
    if source.is_dir():
        def walk(folder):
            for item in folder.iterdir():
                safe(item)
                name = item.relative_to(source).as_posix()
                require(item.is_dir() or (item.is_file() and item.stat().st_nlink == 1))
                yield name, item.is_dir(), item.stat().st_size, item.open
                if item.is_dir() and not hidden(name):
                    yield from walk(item)
        yield from walk(source)
    else:
        require(source.is_file() and source.stat().st_size <= LIMIT)
        archive = stack.enter_context(zipfile.ZipFile(source))
        for item in archive.infolist():
            require(item.filename == item.orig_filename and not item.flag_bits & 1)
            require(stat.S_IFMT(item.external_attr >> 16) in (0, stat.S_IFDIR if item.is_dir() else stat.S_IFREG))
            require(item.compress_type in (0, 8) and item.file_size <= 200 * max(1, item.compress_size))
            yield item.filename.removesuffix("/"), item.is_dir(), item.file_size, lambda _: archive.open(item)


def hidden(name):
    return any(p.startswith(".") or p.casefold() in {
        "node_modules", "build", "dist", "cache", "out", "__macosx", "theoremdesk",
        "models", "venv", "secrets", "credentials", "private", "__pycache__"
    } for p in name.split("/"))


def scan(source, target=None):
    seen, names, hashes, excluded, total = set(), {}, {}, [], 0
    with contextlib.ExitStack() as stack:
        for i, (name, folder, size, opener) in enumerate(entries(source, stack)):
            require(i < 2000 and name not in seen, "Too many files or duplicate path")
            seen.add(name)
            parts = parts_of(name)
            for j in range(len(parts)):
                prefix = "/".join(parts[:j+1])
                key = unicodedata.normalize("NFC", prefix).casefold()
                require(names.setdefault(key, (prefix, folder or j < len(parts)-1)) == (prefix, folder or j < len(parts)-1), "Path collision")
            base = parts[-1].lower()
            if hidden(name) or re.search(r"password|credential|secret|api[_-]?key|token", base) or (
                not folder and Path(base).suffix[1:] not in ASSETS and not re.fullmatch(r"(readme|licen[cs]e|copying|notice)", base)
            ):
                excluded.append(name)
                continue
            if folder:
                continue
            total += size
            require(total <= LIMIT, "Project exceeds 100 MiB")
            with opener("rb") as stream:
                data = stream.read(size+1)
            require(len(data) == size)
            hashes[name] = hashlib.sha256(data).hexdigest()
            if target:
                out = target.joinpath(*parts)
                out.parent.mkdir(parents=True, exist_ok=True)
                with out.open("xb") as stream:
                    stream.write(data)
    roots = sorted(n for n in hashes if n.lower().endswith(".tex"))
    require(roots, "No TeX source found")
    return dict(roots=roots, files=len(hashes), size=total, excluded=excluded,
                digest=hashlib.sha256(json.dumps(hashes, sort_keys=True).encode()).hexdigest())


def label(value):
    require(isinstance(value, str) and 0 < len(value.strip()) <= 160 and value.isprintable())
    return value.strip()


def run(home, action, **args):
    safe(home).mkdir(parents=True, exist_ok=True)
    if action == "inspect":
        return scan(Path(args["source"]))
    if action == "zip":
        source, dest = Path(args["source"]), safe(Path(args["dest"]))
        require(not dest.exists() and source not in dest.parents)
        with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
            tree = Path(tmp)/"project"
            info = scan(source, tree)
            require(info["digest"] == args["digest"])
            archive = shutil.make_archive(str(Path(tmp)/"source"), "zip", tree)
            require(not dest.exists())
            # POSIX rename can overwrite a file created since the last check.
            # Both paths share a volume. Publish only if the name is still free.
            if os.name == "nt":
                Path(archive).rename(dest)
            else:
                os.link(archive, dest)
        return info
    if action == "list":
        return [run(home, "read", id=p.name) for p in home.iterdir() if re.fullmatch("[a-f0-9]{32}", p.name)]
    creating = action == "save"
    uid = uuid.uuid4().hex if creating else args["id"]
    require(re.fullmatch("[a-f0-9]{32}", uid))
    project = safe(home / uid)
    manifest = safe(project / "manifest.json")
    if creating:
        source = Path(args["source"])
        meta = dict(version=1, id=uid, imported=datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    **{k: args[k] for k in ("label", "category", "origin", "main", "digest", "licence")})
    else:
        require(manifest.is_file() and manifest.stat().st_size < 16384)
        meta = json.loads(manifest.read_text("utf8"))
        require(meta["version"] == 1 and meta["id"] == uid)
        source = safe(project / "source")
    for key in ("label", "category", "licence"):
        label(meta[key])
    require(meta["origin"] in ("local", "overleaf") and re.fullmatch("[a-f0-9]{64}", meta["digest"]))
    parts_of(meta["main"])
    require(meta["main"].lower().endswith(".tex"))
    if action == "read":
        return meta
    if action == "rename":
        meta["label"] = label(args["label"])
        with tempfile.NamedTemporaryFile(dir=project, mode="w", delete=False) as f:
            json.dump(meta, f)
        os.replace(f.name, manifest)
        return meta
    if action == "remove":
        require(set(os.listdir(project)) == {"source", "manifest.json"})
        check = scan(source)
        require(check["digest"] == meta["digest"] and not check["excluded"])
        shutil.rmtree(project)
        return True
    require(action in ("save", "use"))
    dest = project if creating else safe(Path(args["dest"]))
    require(not dest.exists() and dest.parent.is_dir() and source.absolute() not in dest.absolute().parents)
    with tempfile.TemporaryDirectory(dir=dest.parent) as temp:
        stage = Path(temp) / "payload"
        tree = stage / "source" if creating else stage
        info = scan(source, tree)
        require(info["digest"] == meta["digest"] and meta["main"] in info["roots"], "Source changed or missing root")
        if creating:
            (stage / "manifest.json").write_text(json.dumps(meta), "utf8")
        require(not dest.exists())
        stage.rename(dest)
    return meta


if __name__ == "__main__":
    try:
        print(json.dumps(run(Path(sys.argv[1]), sys.argv[2], **json.loads(sys.argv[3]))))
    except Exception as exc:
        sys.exit(str(exc))

