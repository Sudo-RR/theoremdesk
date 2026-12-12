"""Read-only timestamp audit of the installed bundle, without MSYS stat overhead."""
import os
import stat
import sys


def newer_entries(root, stamp_ns, limit=5):
    pending = [os.path.abspath(root)]
    changed = []
    while pending:
        file = pending.pop()
        info = os.lstat(file)
        if info.st_mtime_ns > stamp_ns and "__pycache__" not in file:
            changed.append(file)
            if len(changed) >= limit:
                return changed
        reparse = getattr(info, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0)
        if stat.S_ISDIR(info.st_mode) and not stat.S_ISLNK(info.st_mode) and not reparse:
            with os.scandir(file) as entries:
                pending.extend(entry.path for entry in entries)
    return changed


def main(argv):
    if len(argv) != 2:
        print("usage: bundle_untouched.py <tools folder> <timestamp file>", file=sys.stderr)
        return 2
    try:
        changed = newer_entries(argv[0], os.stat(argv[1]).st_mtime_ns)
    except OSError as error:
        print(f"could not audit the bundle: {error}", file=sys.stderr)
        return 2
    if changed:
        print("first launch wrote into the bundle:")
        print("\n".join(changed))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
