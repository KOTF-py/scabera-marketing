"""Offline verifier regression tests. No network, installed app or macOS required."""
import importlib.util
import io
from hashlib import sha256
from pathlib import Path
import plistlib
import stat
import struct
import unittest
import warnings
import zipfile


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "verify-mac.py"
SPEC = importlib.util.spec_from_file_location("verify_mac", SCRIPT)
mac = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(mac)

APP = "Scabera Marketing"
ROOT = APP + ".app/"
REG = stat.S_IFREG | 0o644
EXE = stat.S_IFREG | 0o755
LINK = stat.S_IFLNK | 0o777
DIR = stat.S_IFDIR | 0o755


def zip_bytes(entries):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as archive, warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="Duplicate name:")
        for name, mode, body in entries:
            info = zipfile.ZipInfo(name)
            info.filename = name  # Preserve intentionally invalid separators on Windows.
            info.create_system = 3
            info.external_attr = mode << 16
            archive.writestr(info, body)
    data.seek(0)
    return data


def binary(cpu=0x0100000C, kind=2):
    return struct.pack("<8I", 0xFEEDFACF, cpu, 0, kind, 1, 8, 0, 0) + bytes(8)


class VerifyMac(unittest.TestCase):
    def archive(self, entries):
        data = zip_bytes([(ROOT + name, mode, body) for name, mode, body in entries])
        source = zipfile.ZipFile(data)
        self.addCleanup(source.close)
        return mac.Archive(source)

    def test_license_digest_and_both_copies_use_unmodified_bytes(self):
        source = b"Scabera Personal Use License\r\nVersion 1.0\r\n\r\nPersonal use.\r\n"
        changed = source.replace(b"\r\n", b"\n")
        digest = sha256(source).hexdigest()
        names = (mac.RES + "LICENSE-Scabera", mac.BUILD + "LICENSE")
        app = self.archive([(name, REG, source) for name in names])
        self.assertEqual(mac.check_license(app, source, digest), changed.decode())
        with self.assertRaisesRegex(ValueError, "digest"):
            mac.check_license(app, source, sha256(changed).hexdigest())
        for altered in names:
            app = self.archive([(name, REG, changed if name == altered else source) for name in names])
            with self.subTest(altered=altered), self.assertRaisesRegex(ValueError, "License mismatch"):
                mac.check_license(app, source, digest)

    def test_unsafe_paths_collisions_and_unknown_types(self):
        for name in ("../outside", "A/../B", "a//b", "a/./b", "a\\b", "a:b", "/bad", "trailing."):
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.archive([(name, REG, b"bad")])
        for a, b in (("x", "x"), ("Parent/a", "parent/b"), ("Cafe\u0301", "Caf\u00e9"), ("a", "a/b")):
            with self.subTest(a=a, b=b), self.assertRaises(ValueError):
                self.archive([(a, REG, b"x"), (b, REG, b"y")])
        for mode in (stat.S_IFIFO | 0o600, stat.S_IFBLK, EXE | 0o4000):
            with self.assertRaises(ValueError):
                self.archive([("unsafe", mode, b"x")])

    def test_archive_must_belong_to_this_product(self):
        data = zip_bytes([("Scabera Other Personal.app/file", REG, b"example")])
        with zipfile.ZipFile(data) as source, self.assertRaisesRegex(ValueError, "top-level application"):
            mac.Archive(source)

    def test_second_application_and_zip_root_traversal(self):
        for other in ("other.app/test", "../escaped", "/absolute"):
            with zipfile.ZipFile(zip_bytes([(ROOT + "x", REG, b"x"), (other, REG, b"y")])) as z:
                with self.assertRaises(ValueError):
                    mac.Archive(z)

    def test_unexpected_entry_metadata_and_unusable_directories(self):
        for field in ("extra", "comment"):
            record = zipfile.ZipInfo(ROOT + "safe")
            record.create_system = 3
            record.external_attr = REG << 16
            setattr(record, field, struct.pack("<HH", 0x7075, 5) + b"other")
            data = io.BytesIO()
            with zipfile.ZipFile(data, "w") as archive:
                archive.writestr(record, b"example")
            with zipfile.ZipFile(data) as archive, self.assertRaisesRegex(ValueError, "metadata"):
                mac.Archive(archive)
        with self.assertRaisesRegex(ValueError, "directory"):
            self.archive([("docs/", stat.S_IFDIR | 0o644, b"")])

    def test_framework_symlinks_are_preserved(self):
        app = self.archive([("Versions/A/", DIR, b""), ("Versions/A/lib", EXE, binary(kind=6)),
                            ("Versions/Current", LINK, b"A"), ("lib", LINK, b"Versions/Current/lib")])
        self.assertEqual(app.resolve("lib"), "Versions/A/lib")
        self.assertEqual(app.macho(app.resolve("lib"), 6), "arm64")

    def test_symlink_may_not_escape_cycle_dangle_or_act_as_directory(self):
        for target in (b"/outside", b"../outside", b"link", b"absent", b"Z:\\folder", b"bad\x00path"):
            with self.subTest(target=target), self.assertRaises(ValueError):
                self.archive([("link", LINK, target)])
        for entries in [
            [("a", LINK, b"b"), ("b", LINK, b"a")],
            [("dir/", DIR, b""), ("link", LINK, b"dir"), ("link/written", REG, b"x")],
            [("x/", DIR, b""), ("first", LINK, b"x"), ("second", LINK, b"first/../../bad")],
        ]:
            with self.assertRaises(ValueError):
                self.archive(entries)

    def test_missing_executable_permissions_bad_header_and_mixed_architecture(self):
        for mode, data in ((REG, binary()), (EXE, b"short"), (EXE, binary(7)), (EXE, binary(kind=6)),
                           (EXE, binary(0x01000007)), (EXE, binary()[:-2])):
            with self.subTest(mode=mode), self.assertRaises(ValueError):
                self.archive([("app", mode, data)]).macho("app", 2, "arm64")

    def test_helper_plist_identity_and_version_must_match(self):
        name = APP + " Helper (GPU)"
        ident = "com.scabera.marketing.personal.helper.GPU"
        prefix = mac.FRAMEWORK + name + ".app/Contents/"
        base = dict(CFBundleIdentifier=ident, CFBundleExecutable=name, CFBundleName=name, CFBundleVersion="0.5.0",
                    CFBundleDisplayName=name,
                    CFBundlePackageType="APPL", CFBundleShortVersionString="0.5.0")
        for changed in (None, *base):
            info = base if changed is None else {**base, changed: "unexpected"}
            helper = self.archive([(prefix + "Info.plist", REG, plistlib.dumps(info, fmt=plistlib.FMT_BINARY)),
                                   (prefix + "MacOS/" + name, EXE, binary())])
            args = (helper, prefix, name, ident, "0.5.0", "arm64")
            if changed is None:
                self.assertEqual(mac.check_bundle(*args), "arm64")
            else:
                with self.assertRaisesRegex(ValueError, changed):
                    mac.check_bundle(*args)

    def test_no_extra_or_changed_data(self):
        for stray in ("profile.sqlite", "hat.png", "tool.dll", "drivers/codex.mjs"):
            with self.assertRaises(ValueError):
                mac.compare_files({"known", stray}, {"known"}, "test")
        with self.assertRaises(ValueError):
            mac.match_streams(io.BytesIO(b"trusted"), io.BytesIO(b"changed"), "runtime")
        with self.assertRaises(ValueError):
            mac.decode(b'{"version":"1","version":"2"}')


if __name__ == "__main__":
    unittest.main()
