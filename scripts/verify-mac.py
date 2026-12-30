"""Read-only checks for Scabera's unsigned macOS preview ZIPs. Never extracts or runs them."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import plistlib
import re
import stat
import struct
import sys
import unicodedata
import zipfile


ROOT = Path(__file__).resolve().parents[1]
CPU = {0x01000007: "x64", 0x0100000C: "arm64"}
FRAMEWORK = "Contents/Frameworks/"
RES = "Contents/Resources/"
BUILD = RES + "app/build/"


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def safe_parts(name, target=False):
    parts = name.split("/")
    require(all(part and (target and part in (".", "..") or not part.endswith((".", " ")))
                and not re.search(r"[:\\\x00-\x1f\x7f]", part) for part in parts),
            "Unsafe ZIP path or link target")
    return parts


class Archive:
    """Check all names, sizes and link relationships before reading application content."""
    def __init__(self, source):
        self.zip = source
        entries = source.infolist()
        require(0 < len(entries) <= 5000 and sum(i.file_size for i in entries) <= 2 * 1024**3,
                "Empty or oversized archive")
        require(not source.comment and min(item.header_offset for item in entries) == 0,
                "Unexpected archive comment or leading data")
        self.root = entries[0].filename.split("/")[0]
        self.edition = "Marketing"
        self.product = "Scabera Marketing"
        require(self.root == self.product + ".app", "Unknown top-level application")
        self.files, self.dirs, self.links = {}, set(), {}
        seen, names = set(), {}
        for item in entries:
            # The private packer emits no extra fields. In particular, do not permit
            # a Unicode path override that another ZIP reader could prefer.
            require(not item.extra and not item.comment, "Unexpected entry metadata")
            require(item.orig_filename == item.filename and not item.flag_bits & 1 and
                    item.create_system == 3 and item.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED),
                    "Expected non-encrypted ZIP with POSIX metadata")
            parts = safe_parts(item.filename[:-1] if item.is_dir() else item.filename)
            require(parts[0] == self.root, "ZIP must contain a single app")
            name = "/".join(parts[1:])
            require(name not in seen, "Duplicate entry: " + name)
            seen.add(name)
            for i in range(1, len(parts)):
                prefix = "/".join(parts[1:i+1])
                key = unicodedata.normalize("NFD", prefix).casefold()
                require(names.setdefault(key, prefix) == prefix, "Case or Unicode collision: " + prefix)
                if i < len(parts) - 1:
                    self.dirs.add(prefix)
            mode = item.external_attr >> 16
            require(not (mode & 0o6000), "Unexpected setuid/setgid permissions")
            if item.is_dir():
                require(stat.S_ISDIR(mode) and mode & stat.S_IXUSR and item.file_size == 0, "Invalid directory")
                self.dirs.add(name)
            elif stat.S_ISLNK(mode):
                require(0 < item.file_size <= 1024, "Invalid symlink")
                self.links[name] = source.read(item).decode("utf-8")
            else:
                require(name and stat.S_ISREG(mode), "Unsupported ZIP file type")
                self.files[name] = item
        require(not self.dirs.intersection(set(self.files) | set(self.links)),
                "Archive writes through a file or symlink")
        for name in self.links:
            self.resolve(name)

    def resolve(self, name):
        todo, done, count = [*safe_parts(name)], [], 0
        while todo:
            part = todo.pop(0)
            if part == "..":
                require(done, "Symlink escapes application")
                done.pop()
                continue
            if part == ".":
                continue
            current = "/".join(done + [part])
            if current in self.links:
                count += 1
                require(count <= 32, "Cyclic or overly deep symlink")
                todo = safe_parts(self.links[current], target=True) + todo
            else:
                require(current in self.dirs or not todo and current in self.files,
                        "Dangling link: " + name)
                done.append(part)
        require(done, "Symlink points to app root")
        return "/".join(done)

    def read(self, name, limit=32 * 1024**2):
        require(name in self.files and 0 < self.files[name].file_size <= limit, "Missing or invalid file: " + name)
        return self.zip.read(self.files[name])

    def head(self, name, size):
        require(name in self.files, "Missing file: " + name)
        with self.zip.open(self.files[name]) as stream:
            return stream.read(size)

    def plist(self, name):
        data = plistlib.loads(self.read(name, 2 * 1024**2))
        require(isinstance(data, dict), "Invalid plist: " + name)
        return data

    def macho(self, name, binary_type, expected=None):
        require(name in self.files and (self.files[name].external_attr >> 16) & stat.S_IXUSR,
                "Missing executable permission: " + name)
        header = self.head(name, 32)
        require(len(header) == 32, "Truncated Mach-O: " + name)
        magic, cpu, _, kind, count, size, _, _ = struct.unpack("<8I", header)
        require(magic == 0xFEEDFACF and cpu in CPU and kind == binary_type and
                0 < count * 8 <= size <= self.files[name].file_size - 32, "Invalid Mach-O: " + name)
        require(not expected or expected == CPU[cpu], "Wrong Mach-O architecture: " + name)
        return CPU[cpu]


def unique_keys(items):
    result = {}
    for key, value in items:
        require(key not in result, "Duplicate JSON property")
        result[key] = value
    return result


def decode(data):
    return json.loads(data.decode("utf-8"), object_pairs_hook=unique_keys)


def compare_files(actual, expected, scope):
    extra = sorted(actual - expected)
    missing = sorted(expected - actual)
    require(not extra and not missing,
            f"Wrong {scope} inventory. Unexpected {extra[:3]}, missing {missing[:3]}")


# Reviewed npm notices in the locked bundles, excluding their first (versioned) line.
# Refresh after reviewing changes to dependencies or their license texts.
NOTICES = "7bccea4f5aaf3cdf194e0bf6b2c9c646ccf6394a4bf14886be618d3e4810269a"


def check_bill(app, version, catalog):
    text = app.read(RES + "Dependency-Licenses.txt").decode("utf-8").replace("\r\n", "\n")
    header, _, body = text.partition("\n")
    require(header == f"Software licenses for {app.product} {version}" and
            sha256(body.encode()).hexdigest() == NOTICES, "Dependency notices changed or incomplete")
    packages = decode((ROOT / "package-lock.json").read_bytes())["packages"]
    components = []
    for name, ver, expr in re.findall(r"^(@?[\w./-]+)@([\w.+-]+) \(([^)\n]+)\)$", body, re.M):
        package = packages["node_modules/" + name]
        require((ver, expr) == (package["version"], package["license"]), "Dependency lock mismatch: " + name)
        url = "pkg:npm/" + name.replace("@", "%40") + "@" + ver
        components.append({"type": "library", "name": name, "version": ver, "purl": url,
                           "bom-ref": url, "licenses": [{"expression": expr}]})
    for guide in catalog:
        components.append({"type": "data", "name": guide["title"], "bom-ref": "guide:" + guide["id"],
                           "author": guide["author"], "version": version,
                           "licenses": [{"license": {"id": guide["license"]}}],
                           "externalReferences": [{"type": "vcs", "url": guide["source"]}]})
    expect = {"bomFormat": "CycloneDX", "specVersion": "1.6", "version": 1,
              "metadata": {"component": {"type": "application", "name": app.product, "version": version}},
              "components": components}
    require(decode(app.read(RES + "SBOM.cdx.json")) == expect, "SBOM differs from dependency or guide inventory")
    return len(components) - len(catalog)


def check_bundle(app, prefix, name, identifier, version, cpu=None):
    info = app.plist(prefix + "Info.plist")
    fields = {"CFBundleIdentifier": identifier, "CFBundleName": name, "CFBundleExecutable": name,
              "CFBundleDisplayName": name,
              "CFBundlePackageType": "APPL", "CFBundleVersion": version, "CFBundleShortVersionString": version}
    if prefix == "Contents/":
        category = "business"
        fields.update(CFBundleIconFile="scabera.icns", LSApplicationCategoryType="public.app-category." + category)
        require(not any(k.endswith("UsageDescription") or k in ("NSAppTransportSecurity", "ElectronAsarIntegrity")
                        for k in info), "Unexpected Electron entitlements or default app settings")
    for field, value in fields.items():
        require(info.get(field) == value, f"Unexpected {field} for {name}")
    return app.macho(prefix + "MacOS/" + name, 2, cpu)


def check_binaries(app, version):
    identifier = "com.scabera.marketing.personal"
    cpu = check_bundle(app, "Contents/", app.product, identifier, version)
    for role in ("", "Renderer", "GPU", "Plugin"):
        helper = app.product + " Helper" + (f" ({role})" if role else "")
        suffix = ".helper" + ("." + role if role else "")
        check_bundle(app, FRAMEWORK + helper + ".app/Contents/", helper, identifier + suffix, version, cpu)
    app.macho(FRAMEWORK + "Electron Framework.framework/Versions/A/Electron Framework", 6, cpu)
    return cpu


def upstream_name(name, product):
    if name == "LICENSE":
        return RES + "LICENSE-electron"
    if name == "LICENSES.chromium.html":
        return RES + name
    require(name.startswith("Electron.app/"), "Unrecognized runtime file: " + name)
    relative = name[len("Electron.app/"):]
    if relative == "Contents/MacOS/Electron":
        return "Contents/MacOS/" + product
    return relative.replace("Electron Helper", product + " Helper")


def match_streams(left, right, name):
    while True:
        chunk = left.read(1024 * 1024)
        require(chunk == right.read(1024 * 1024), "Runtime bytes changed: " + name)
        if not chunk:
            return


def compare_runtime(app, cpu, directory):
    """Use the exact Electron release as the allowlist. Compare bytes without extracting."""
    installed = ROOT / "node_modules" / "electron"
    version = decode((ROOT / "package-lock.json").read_bytes())["packages"]["node_modules/electron"]["version"]
    require(decode((installed / "package.json").read_bytes())["version"] == version, "Installed Electron version differs from lock")
    filename = f"electron-v{version}-darwin-{cpu}.zip"
    expected = decode((installed / "checksums.json").read_bytes())[filename]
    runtime_files, links, dirs = set(), {}, set()
    with (directory / filename).open("rb") as stream:
        digest = sha256()
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
        require(digest.hexdigest() == expected, "Electron ZIP differs from the installed checksums")
        stream.seek(0)
        with zipfile.ZipFile(stream) as upstream:
            for entry in upstream.infolist():
                original = entry.filename
                if original in ("version", "Electron.app/Contents/Resources/electron.icns",
                                "Electron.app/Contents/Resources/default_app.asar"):
                    continue
                name = upstream_name(original, app.product)
                if entry.is_dir():
                    dirs.add(name.rstrip("/"))
                    continue
                if stat.S_ISLNK(entry.external_attr >> 16):
                    links[name] = upstream.read(entry).decode("utf-8")
                    continue
                runtime_files.add(name)
                require(name in app.files, "Missing Electron file: " + name)
                actual = app.files[name]
                require((actual.external_attr >> 16) & 0o777 == (entry.external_attr >> 16) & 0o777,
                        "Runtime permissions changed: " + name)
                if original.endswith(".app/Contents/Info.plist"):
                    # Check everything outside the known identity fields, including new plist keys.
                    exempt = {"CFBundleIdentifier", "CFBundleName", "CFBundleDisplayName", "CFBundleExecutable",
                              "CFBundleVersion", "CFBundleShortVersionString"}
                    original_info = plistlib.loads(upstream.read(entry))
                    if name == "Contents/Info.plist":
                        exempt.update({"CFBundleIconFile", "LSApplicationCategoryType", "NSAppTransportSecurity",
                                       "ElectronAsarIntegrity"})
                        exempt.update(k for k in original_info if k.endswith("UsageDescription"))
                    def retained(data):
                        return {k: v for k, v in data.items() if k not in exempt}
                    require(retained(original_info) == retained(app.plist(name)), "Unexpected plist delta: " + name)
                    continue
                require(actual.file_size == entry.file_size, "Runtime size changed: " + name)
                with upstream.open(entry) as left, app.zip.open(actual) as right:
                    match_streams(left, right, name)
    require(app.links == links, "Flattened, missing or unexpected framework links")
    require(dirs.issubset(app.dirs), "Missing Electron directories")
    return runtime_files, dirs


def check_assets(app):
    stem, page, icon = "marketing", "marketing.html", "marketing.png"
    files = {"main.cjs", "preload.cjs", "local-host.cjs", "LICENSE", "SOURCE-SCOPE.md",
             "THIRD_PARTY_NOTICES.md", stem + ".css", stem + ".js", page, icon}
    png = app.read(BUILD + icon)
    require(png == (ROOT / 'ui/brand.png').read_bytes(), "Expected the Scabera hat")
    require(png.startswith(b"\x89PNG\r\n\x1a\n") and png[16:24] == struct.pack(">II", 256, 256),
            "Missing 256px edition PNG")
    icon_data = app.read(RES + "scabera.icns")
    require(icon_data[8:12] == b"ic08" and int.from_bytes(icon_data[12:16], "big") == len(png) + 8
            and icon_data[16:] == png, "App icon differs from the renderer asset")
    html = (ROOT / "ui/index.html").read_bytes()
    require(app.read(BUILD + page) == html, "Unexpected renderer entry point")
    require(app.read(BUILD + "preload.cjs") == (ROOT / "src/preload.cjs").read_bytes(), "Unexpected preload bridge")
    main = app.read(BUILD + "main.cjs")
    require(app.product.encode() in main and page.encode() in main and
            b"com.scabera.marketing.personal" in main and re.search(rb"\bpersonal:\s*true\b", main) and
            all(b"src/providers/" + name + b".mjs" in main for name in (b"local", b"unsloth", b"acp", b"claude", b"codex", b"process", b"rpc")),
            "Wrong app identity or Personal mode")
    for name in ("main.cjs", "local-host.cjs", stem + ".js"):
        script = app.read(BUILD + name)
        require(not re.search(rb"[a-z]:[\\/]+(?:Users|Scabera-local-build)[\\/]+", script, re.I),
                "Workstation path in " + name)
        if name != "main.cjs":
            require(not re.search(rb"src/(?:integrations|providers/(?:claude|codex|acp|rpc|process))\.mjs", script, re.I),
                    "Unexpected subscription connector in " + name)
    fonts = re.findall(r'url\(["\']?\./([\w-]+\.woff2)["\']?\)', app.read(BUILD + stem + ".css").decode("utf-8"))
    expected_fonts = {f"poppins-{subset}-{weight}-normal" for subset in ("latin", "latin-ext", "devanagari", "extra")
                      for weight in (400, 500, 600, 700)}
    require({font.rsplit("-", 1)[0] for font in fonts} == expected_fonts and len(set(fonts)) == len(expected_fonts),
            "Incorrect local font inventory")
    for font in fonts:
        original = ROOT / "node_modules/@fontsource/poppins/files" / (font.rsplit("-", 1)[0] + ".woff2")
        require(app.read(BUILD + font) == original.read_bytes(), "Invalid font: " + font)
    files.update(fonts)
    for name in ("skills/catalog.json", "skills/README.md",
                 "skills/licenses/anthropics-Apache-2.0.txt",
                 "skills/licenses/coreyhaines31-MIT.txt",
                 "skills/licenses/Infinite-Labs-AI-MIT.txt",
                 "skills/licenses/JimLiu-MIT.txt",
                 "skills/licenses/resend-MIT.txt"):
        data = app.read(BUILD + name)
        require(data == (ROOT / name).read_bytes(), "Skill content or attribution mismatch: " + name)
        files.add(name)
    catalog = decode(app.read(BUILD + "skills/catalog.json"))
    require(catalog and len(set(row["id"] for row in catalog)) == len(catalog), "Invalid skill catalog")
    return {BUILD + name for name in files}, catalog


def check_license(app, data, expected_digest=None):
    if expected_digest is not None:
        require(sha256(data).hexdigest() == expected_digest, "Mac license digest differs from LICENSE")
    text = data.decode("utf-8").replace("\r\n", "\n")
    require(text.startswith("Scabera Personal Use License\nVersion 1.0\n"), "Unknown Personal license")
    for name in (RES + "LICENSE-Scabera", BUILD + "LICENSE"):
        require(app.read(name) == data, "License mismatch: " + name)
    return text


def check_application(app, version):
    expected = {RES + name for name in ("app/package.json", "scabera.icns", "Dependency-Licenses.txt",
                "SBOM.cdx.json", "LICENSE-Scabera", "EDITION.md", "THIRD_PARTY_NOTICES.md", "SOURCE-SCOPE.md")}
    package = decode(app.read(RES + "app/package.json"))
    require(package == {"name": "scabera-" + app.edition.lower(), "productName": "Scabera " + app.edition,
                        "version": version, "main": "build/main.cjs"}, "Unexpected application manifest")
    icon = app.read(RES + "scabera.icns")
    require(icon[:4] == b"icns" and int.from_bytes(icon[4:8], "big") == len(icon) and len(icon) > 16,
            "Missing application icns")
    for source, external in (("docs/EDITION.md", "EDITION.md"),
                             ("docs/SOURCE-SCOPE.md", "SOURCE-SCOPE.md"), ("THIRD_PARTY_NOTICES.md", "THIRD_PARTY_NOTICES.md")):
        data = (ROOT / source).read_bytes()
        require(data.strip() and app.read(RES + external) == data, "Document mismatch: " + external)
        if source != "docs/EDITION.md":
            require(app.read(BUILD + Path(source).name) == data, "Embedded terms mismatch: " + source)
    assets, catalog = check_assets(app)
    dependencies = check_bill(app, version, catalog)
    return expected | assets, dependencies, len(catalog)


def verify(path, runtime_dir=None, production=False, license_sha256=None):
    version = decode((ROOT / "package.json").read_bytes())["version"]
    with zipfile.ZipFile(path) as source:
        app = Archive(source)
        license_text = check_license(app, (ROOT / "LICENSE").read_bytes(), license_sha256)
        cpu = check_binaries(app, version)
        require(path.name == f"{app.product.replace(' ', '-')}-{version}-mac-{cpu}-private.zip",
                "Archive filename does not match app, version, architecture and private channel")
        application, packages, guides = check_application(app, version)
        runtime, dirs = compare_runtime(app, cpu, runtime_dir or path.parent)
        compare_files(set(app.files), runtime | application, "regular file")
        for file in application:
            parts = file.split("/")
            dirs.update("/".join(parts[:index]) for index in range(1, len(parts)))
            require(not (app.files[file].external_attr >> 16) & 0o111, "Executable application data: " + file)
        compare_files(app.dirs, dirs, "directory")
        require(source.testzip() is None, "ZIP CRC check failed")
    summary = (f"{app.product} {version} {cpu} | {len(app.files)} files | {len(app.links)} framework links | "
               f"{packages} libraries | {guides} guides")
    status = "Unsigned private preview. Native macOS launch, signing, notarization and Gatekeeper checks are still required."
    if re.search(r"\bdraft\b|no license granted|\[[^\n]*\]", license_text, re.I):
        status += " The draft or incomplete license blocks distribution."
    if production:
        raise ValueError("Production blocked. " + status)
    return summary + "\n" + status


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path)
    parser.add_argument("--runtime-dir", type=Path, help="Local Electron release ZIP directory. Defaults to the application ZIP directory.")
    parser.add_argument("--license-sha256", help="Expected lowercase SHA-256 of the exact LICENSE bytes.")
    parser.add_argument("--production", action="store_true", help="Reject these unsigned private archives for distribution.")
    args = parser.parse_args()
    try:
        print(verify(args.zip, args.runtime_dir, args.production, args.license_sha256))
    except Exception as exc:
        print(f"Verification failed. {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
