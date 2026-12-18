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

    def test_cancel_changed_and_destination_collision(self):
        src = self.root / "source"
        src.mkdir()
        main = src / "nested-root.tex"
        main.write_text("initial")
        info = run(self.home, "inspect", source=src)
        # Cancel between inspect and confirmation. No pending import exists.
        self.assertEqual(list(self.home.iterdir()), [])
        args = dict(source=src, digest=info["digest"], label="Test", main=main.name,
                    category="Conference", origin="local", licence="Personal only")
        main.write_text("changed")
        with self.assertRaises(ValueError):
            run(self.home, "save", **args)
        self.assertEqual(list(self.home.iterdir()), [])
        main.write_text("initial")
        uid = run(self.home, "save", **args)["id"]
        run(self.home, "rename", id=uid, label="After restart")
        saved = run(self.home, "list")[0]
        self.assertEqual(saved["label"], "After restart")
        self.assertEqual(saved["licence"], args["licence"])
        with self.assertRaises(ValueError):
            run(self.home, "use", id=uid, dest=src)
        self.assertEqual(main.read_text(), "initial")
        (self.home / uid / "source" / main.name).write_text("tampered")
        with self.assertRaises(ValueError):
            run(self.home, "remove", id=uid)
        self.assertTrue((self.home / uid).is_dir())

    def test_malformed_archive_and_expansion_limit(self):
        archive = self.root / "broken.zip"
        archive.write_bytes(b"PK Invalid")
        with self.assertRaises(zipfile.BadZipFile):
            run(self.home, "inspect", source=archive)
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("main.tex", "A" * 500_000)
        with self.assertRaises(ValueError):
            run(self.home, "inspect", source=archive)

    def test_private_files_stay_out_of_export(self):
        src = self.root / "project"
        src.mkdir()
        for name in ("entry.tex", ".env", ".latexmkrc", "token.txt", "password.csv",
                     ".git/config", ".vscode/tasks.json", "models/notes.txt", "notebook.ipynb",
                     "fig/plot.pdf", "refs.bib", "LICENSE", "local.sty", "font.otf"):
            file = src / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(b"example")
        info = run(self.home, "inspect", source=src)
        archive = self.root / "export.zip"
        run(self.home, "zip", source=src, dest=archive, digest=info["digest"])
        with zipfile.ZipFile(archive) as z:
            self.assertEqual({n for n in z.namelist() if not n.endswith("/")},
                             {"entry.tex", "fig/plot.pdf", "refs.bib", "LICENSE", "local.sty", "font.otf"})

    def test_export_collision(self):
        from unittest.mock import patch
        import os
        src = self.root / "project"
        src.mkdir()
        (src / "main.tex").write_text("test")
        archive = self.root / "export.zip"
        digest = run(self.home, "inspect", source=src)["digest"]
        publish = os.rename if os.name == "nt" else os.link

        def compete(source, target, *args, **kwargs):
            if Path(target) == archive:
                archive.write_bytes(b"another export")
            return publish(source, target, *args, **kwargs)

        with patch.object(os, publish.__name__, compete):
            with self.assertRaises(FileExistsError):
                run(self.home, "zip", source=src, dest=archive, digest=digest)
        self.assertEqual(archive.read_bytes(), b"another export")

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
