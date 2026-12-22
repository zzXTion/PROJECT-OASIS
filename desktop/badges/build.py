"""Build the x64 VISE adapter with Python 3.10+ and MinGW-w64."""
import hashlib
import argparse
from pathlib import Path
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
FLAGS = ["-std=c++17", "-O2", "-Wall", "-Wextra", "-Werror", "-fno-exceptions",
         "-fno-rtti", "-static", "-static-libgcc", "-static-libstdc++", "-Wl,--no-insert-timestamp"]
VENDOR = HERE.parent / "vendor"


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def run(*args):
    subprocess.run(args, cwd=HERE, check=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--combined", action="store_true", help="Roma 75 plus workshop badge provider")
    combined = parser.parse_args().combined
    flags = [*FLAGS, "-DWORKSHOP_COMBINED"] if combined else FLAGS
    output = VENDOR / ("workshop-combined.asi" if combined else "workshop-badges.asi")
    check(hashlib.sha256((HERE / "sdk/vise.h").read_bytes()).hexdigest() ==
          "8d52d2aeb76ff11b6d528bbde7db51ba9e62ecf1f6231f14567b5a20a15c3494", "Unexpected VISE SDK")
    check(subprocess.check_output(["g++", "-dumpmachine"]).strip() == b"x86_64-w64-mingw32",
          "MinGW-w64 x64 required")
    output.parent.mkdir(exist_ok=True)
    check(output.resolve() == output and (not output.exists() or output.stat().st_nlink == 1),
          "Refusing redirected or shared build target")
    with tempfile.TemporaryDirectory(prefix="badge-build-", dir=output.parent) as tmp:
        candidate = Path(tmp) / output.name
        # MinGW otherwise chooses an image base from the random temporary path.
        # Keep the ordinary dynamic-base flag, only fix the preferred base.
        options = [*flags, "-Wl,--disable-auto-image-base", "-s", "-shared", "plugin.cpp"]
        run("g++", *options, "-o", candidate)
        content = candidate.read_bytes()
        check_path = Path(tmp) / "repeat" / output.name
        check_path.parent.mkdir()
        run("g++", *options, "-o", check_path)
        check(check_path.read_bytes() == content, "Non-reproducible x64 adapter")
        digest = hashlib.sha256(content).hexdigest()
        if not combined:
            check(digest == "fa9093d721291fa73fc0a3a545fbac57920aaef91b0de99b286295b5e1015f7d",
                  "Unexpected solo provider digest; original retained")
        if not output.exists() or output.read_bytes() != content:
            candidate.replace(output)
        print(output.name, digest)


if __name__ == "__main__":
    main()
