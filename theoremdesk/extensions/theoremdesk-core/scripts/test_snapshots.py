import tempfile
import unittest
import zipfile
from pathlib import Path
from snapshots import run


class Templates(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        # macOS exposes the system temporary directory through /var.
        self.root = Path(temp.name).resolve()
        self.home = self.root / "library"

    def test_roundtrip(self):
        src = self.root / "paper"
        main = "src/entry.tex"
        files = {main: br"\documentclass{custom}\begin{document}{{AUTHOR}}\input{body}\end{document}",
                 "src/body.tex": b"Hello", "src/custom.cls": br"\LoadClass{article}",
                 "fig/dot-plot.png": bytes(range(256)), "references.bib": b"@book{book,title={Title}}",
                 "LICENSE": b"Original", ".vscode/tasks.json": b"{}", "run.sh": b"bad"}
        archive = self.root / "project.zip"
        with zipfile.ZipFile(archive, "w") as z:
            for name, data in files.items():
                (src/name).parent.mkdir(parents=True, exist_ok=True)
                (src/name).write_bytes(data)
                z.writestr(name, data)
        for i, source in enumerate((src, archive)):
            info = run(self.home, "inspect", source=source)
            self.assertEqual(info["files"], 6)
            self.assertFalse(run(self.home, "list"))
            args = dict(source=source, digest=info["digest"], label="Example", origin="overleaf", category="Paper", licence="Personal")
            with self.assertRaises(ValueError):
                run(self.home, "save", main="missing.tex", **args)
            meta = run(self.home, "save", main=main, **args)
            self.assertEqual(run(self.home, "list"), [meta])
            a, b = [self.root / f"{i} {j}" for j in "ab"]
            for dest in (a, b):
                run(self.home, "use", id=meta["id"], dest=dest)
                self.assertEqual((dest/main).read_bytes(), files[main])
                self.assertEqual((dest/"fig/dot-plot.png").read_bytes(), bytes(range(256)))
                self.assertFalse((dest/".vscode").exists())
                self.assertFalse((dest/"run.sh").exists())
            (a/main).write_bytes(b"changed")
            run(self.home, "remove", id=meta["id"])
            self.assertEqual((b/main).read_bytes(), (src/main).read_bytes())

    def test_unsafe(self):
        for name in ("../a.tex", "/a.tex", "A.tex", "con.tex", "file:stream.tex", "x./a.tex", "x\\a.tex", "link.tex"):
            archive = self.root/"bad.zip"
            with zipfile.ZipFile(archive, "w") as z:
                z.writestr("a.tex", "ok")
                item = zipfile.ZipInfo(name)
                if name == "link.tex":
                    item.external_attr = 0o120777 << 16
                z.writestr(item, "no")
            if "\\" in name:
                archive.write_bytes(archive.read_bytes().replace(b"x/a.tex", b"x\\a.tex"))
            with self.assertRaises(ValueError, msg=name):
                run(self.home, "inspect", source=archive)

    def test_link(self):
        project = self.root / "source"
        project.mkdir()
        (project/"main.tex").write_text("test")
        try:
            (project/"alias.tex").symlink_to(project/"main.tex")
        except OSError:
            self.skipTest("symlink privilege unavailable")
        with self.assertRaises(ValueError):
            run(self.home, "inspect", source=project)

    def test_invalid_manifest(self):
        folder = self.home / ("a"*32)
        folder.mkdir(parents=True)
        (folder / "manifest.json").write_text("{}")
        with self.assertRaises(KeyError):
            run(self.home, "list")


if __name__ == "__main__":
    unittest.main()
