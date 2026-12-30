"""Assemble a private .app ZIP without materializing framework symlinks on Windows."""
import argparse
import hashlib
import json
from pathlib import Path
import plistlib
import re
import shutil
import stat
import struct
import zipfile


def entry(path, mode=0o100644):
    item = zipfile.ZipInfo(path)
    item.create_system = 3
    item.external_attr = mode << 16
    if stat.S_ISDIR(mode):
        item.external_attr |= 16
    elif stat.S_ISREG(mode):
        item.compress_type = zipfile.ZIP_DEFLATED
    return item


def bundle(edition, arch, runtime_dir, resources, output):
    pkg = json.loads(Path("package.json").read_bytes())
    version = pkg["version"]
    electron = pkg["devDependencies"]["electron"]
    filename = f"electron-v{electron}-darwin-{arch}.zip"
    checksums = json.loads(Path("node_modules/electron/checksums.json").read_bytes())
    product = f"Scabera {edition}"
    if (edition != "Marketing" or pkg["name"] != "scabera-marketing" or
            pkg["productName"] != "Scabera Marketing"):
        raise ValueError("Unexpected product or package identity")
    identifier = "com.scabera.marketing.personal"
    root = product + ".app/Contents/"
    res = root + "Resources/"
    icon = "marketing.png"
    png = (resources / "app/build" / icon).read_bytes()
    if png[:8] != b"\x89PNG\r\n\x1a\n" or struct.unpack(">II", png[16:24]) != (256, 256):
        raise ValueError("Expected the desktop build's 256px app icon")
    icns = struct.pack(">4sI4sI", b"icns", 16 + len(png), b"ic08", 8 + len(png)) + png

    def metadata(data, helper=None):
        info = plistlib.loads(data)
        name, app_id = product, identifier
        if helper:
            name += helper
            app_id += ".helper"
            if "(" in helper:
                app_id += "." + helper.split("(")[1].rstrip(")")
        else:
            info["CFBundleIconFile"] = "scabera.icns"
            info["LSApplicationCategoryType"] = "public.app-category.business"
            # No default ASAR, camera, microphone, Bluetooth or external browsing.
            for key in list(info):
                if key in ("ElectronAsarIntegrity", "NSAppTransportSecurity") or key.endswith("UsageDescription"):
                    del info[key]
        info.update(CFBundleName=name, CFBundleExecutable=name, CFBundleDisplayName=name,
                    CFBundleIdentifier=app_id, CFBundleShortVersionString=version, CFBundleVersion=version)
        return plistlib.dumps(info)

    def transfer(src, dest, item):
        original = item.filename
        if original in ("version", "Electron.app/Contents/Resources/default_app.asar",
                        "Electron.app/Contents/Resources/electron.icns"):
            return
        if original in ("LICENSE", "LICENSES.chromium.html"):
            target = res + ("LICENSE-electron" if original == "LICENSE" else original)
        elif original.startswith("Electron.app/"):
            target = product + original[len("Electron"):]
            target = target.replace("/MacOS/Electron", "/MacOS/" + product)
            target = target.replace("/Frameworks/Electron Helper", "/Frameworks/" + product + " Helper")
        else:
            raise ValueError(f"Unknown runtime entry {original}")
        mode = item.external_attr >> 16
        member = entry(target, mode)
        if original.endswith(".app/Contents/Info.plist"):
            match = re.search(r"/Electron( Helper(?: \((?:Renderer|GPU|Plugin)\))?)\.app/", original)
            if not match and original != "Electron.app/Contents/Info.plist":
                raise ValueError(f"Unexpected nested application {original}")
            dest.writestr(member, metadata(src.read(item), match[1] if match else None))
        elif stat.S_ISDIR(mode) or stat.S_ISLNK(mode):
            dest.writestr(member, src.read(item))
        elif stat.S_ISREG(mode):
            with src.open(item) as inp, dest.open(member, "w") as out:
                shutil.copyfileobj(inp, out, length=1024 * 1024)
        else:
            raise ValueError(f"Unsupported runtime entry {original}")

    with (runtime_dir / filename).open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != checksums[filename]:
            raise ValueError("Electron runtime checksum mismatch")
        stream.seek(0)
        with zipfile.ZipFile(stream) as src, zipfile.ZipFile(output, "x") as dest:
            if src.read("version").decode().strip() != electron:
                raise ValueError("Electron version mismatch")
            for item in src.infolist():
                transfer(src, dest, item)
            dest.writestr(entry(res + "scabera.icns"), icns)
            for path in sorted(resources.rglob("*")):
                if path.is_symlink():
                    raise ValueError("Only ordinary application files may be added")
                if path.is_file():
                    dest.writestr(entry(res + path.relative_to(resources).as_posix()), path.read_bytes())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("edition", choices=["Marketing"])
    parser.add_argument("arch", choices=["arm64", "x64"])
    for arg in ("runtime_dir", "resources", "output"):
        parser.add_argument(arg, type=Path)
    bundle(**vars(parser.parse_args()))
