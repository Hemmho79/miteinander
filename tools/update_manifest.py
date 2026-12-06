#!/usr/bin/env python3
"""Updates manifest.toml for a new release.

Usage: tools/update_manifest.py <version> <sha256> <tarball-url>

Sets the top-level version (<version>~ynh1) and the url and sha256 of
[resources.sources.main]. Everything else stays untouched.
"""
import re
import sys
from pathlib import Path

if len(sys.argv) != 4:
    sys.exit(__doc__)

version, sha256, url = sys.argv[1:4]
path = Path(__file__).resolve().parent.parent / "manifest.toml"
text = path.read_text(encoding="utf-8")

# Top-level version: the first `version = "..."` line, before any table header.
text, n = re.subn(r'(?m)^version = ".*"$', f'version = "{version}~ynh1"', text, count=1)
if n != 1:
    sys.exit("top-level version line not found")

head, sep, rest = text.partition("[resources.sources.main]")
if not sep:
    sys.exit("[resources.sources.main] not found")
# The section ends at the next table header (a line whose first non-space character is "[").
m = re.search(r"(?m)^\s*\[", rest)
section = rest[: m.start()] if m else rest
tail = rest[m.start():] if m else ""

section, n1 = re.subn(r'(?m)^(\s*)url = ".*"$', rf'\1url = "{url}"', section, count=1)
section, n2 = re.subn(r'(?m)^(\s*)sha256 = ".*"$', rf'\1sha256 = "{sha256}"', section, count=1)
if n1 != 1 or n2 != 1:
    sys.exit("url or sha256 line not found in [resources.sources.main]")

path.write_text(head + sep + section + tail, encoding="utf-8")
print(f"manifest.toml updated to {version}")
