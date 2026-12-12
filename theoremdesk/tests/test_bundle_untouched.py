import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

from bundle_untouched import newer_entries


class BundleAuditTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.root = self.base / "tools"
        self.root.mkdir()
        self.file = self.root / "existing.txt"
        self.file.write_text("original", encoding="utf-8")
        self.stamp_ns = time.time_ns()
        self.stamp = self.base / "stamp"
        self.stamp.touch()
        os.utime(self.stamp, ns=(self.stamp_ns, self.stamp_ns))
        self.old(self.root)
        self.old(self.file)

    def old(self, file):
        os.utime(file, ns=(self.stamp_ns - 2_000_000_000,) * 2)

    def newer(self, file):
        os.utime(file, ns=(self.stamp_ns + 2_000_000_000,) * 2)

    def test_unchanged_bundle_passes(self):
        self.assertEqual(newer_entries(self.root, self.stamp_ns), [])

    def test_changed_file_and_directory_are_reported(self):
        directory = self.root / "new-directory"
        directory.mkdir()
        self.newer(self.file)
        self.newer(directory)
        changes = newer_entries(self.root, self.stamp_ns)
        self.assertIn(str(self.file), changes)
        self.assertIn(str(directory), changes)

    def test_python_bytecode_is_the_same_allowed_exception(self):
        cache = self.root / "__pycache__"
        cache.mkdir()
        bytecode = cache / "module.pyc"
        bytecode.write_bytes(b"cache")
        self.newer(cache)
        self.newer(bytecode)
        self.old(self.root)
        self.assertEqual(newer_entries(self.root, self.stamp_ns), [])

    def test_symlinks_do_not_traverse_external_trees(self):
        external = self.base / "external"
        external.mkdir()
        (external / "new.txt").write_text("outside the bundle", encoding="utf-8")
        link = self.root / "link"
        try:
            link.symlink_to(external, target_is_directory=True)
            os.utime(link, ns=(self.stamp_ns - 2_000_000_000,) * 2, follow_symlinks=False)
        except (OSError, NotImplementedError) as error:
            self.skipTest(f"directory symlinks unavailable: {error}")
        self.old(self.root)
        self.assertEqual(newer_entries(self.root, self.stamp_ns), [])

    def test_diagnostics_are_bounded(self):
        for index in range(12):
            file = self.root / f"new-{index}.txt"
            file.touch()
            self.newer(file)
        self.assertEqual(len(newer_entries(self.root, self.stamp_ns)), 5)

    def test_cli_fails_for_modifications_and_a_missing_stamp(self):
        script = str(Path(__file__).with_name("bundle_untouched.py"))
        good = subprocess.run([sys.executable, script, str(self.root), str(self.stamp)], capture_output=True, text=True)
        self.assertEqual(good.returncode, 0)
        self.newer(self.file)
        bad = subprocess.run([sys.executable, script, str(self.root), str(self.stamp)], capture_output=True, text=True)
        self.assertEqual(bad.returncode, 1)
        self.assertIn("first launch wrote", bad.stdout)
        missing = subprocess.run([sys.executable, script, str(self.root), str(self.base / "missing")], capture_output=True, text=True)
        self.assertEqual(missing.returncode, 2)


if __name__ == "__main__":
    unittest.main()
