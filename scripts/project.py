"""Project-local Android build and install tasks for this Apple Silicon Mac."""
import argparse
import hashlib
import os
from pathlib import Path
import platform
import secrets
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
TOOLS = ROOT / ".toolchain"
SDK = TOOLS / "android-sdk"
JAVA = TOOLS / "jdk" / "Contents" / "Home"
BT = SDK / "build-tools" / "34.0.0"
ANDROID_JAR = SDK / "platforms" / "android-34" / "android.jar"
SRC = ROOT / "app" / "src" / "main"
BUILD = ROOT / "build"
APK = BUILD / "shixu.apk"
GOOGLE = "https://dl.google.com/android/repository/"
ZULU = "https://cdn.azul.com/zulu/bin/"
# Each archive, its digest, archive root and project-local install path.
PACKAGES = [
    (ZULU + "zulu17.70.201-ca-jdk17.0.21.1-macosx_aarch64.tar.gz",
     "098dbf65069d8e0886aaa7f1fd90adc8d8e41e4b80a1bca8d88e308f3c91f97c",
     "zulu17.70.201-ca-jdk17.0.21.1-macosx_aarch64", TOOLS / "jdk", JAVA / "bin" / "javac"),
    (GOOGLE + "platform-34-ext12_r01.zip",
     "b8349ff89d0bc40d26c712dcc5eb36ee60f40e203d7589bd4599b9237e98329a",
     "android-34-ext12", ANDROID_JAR.parent, ANDROID_JAR),
    (GOOGLE + "build-tools_r34-macosx.zip",
     "76bf668fe037b1a69197e298ddae5633d4d7f0f41af7ed17e537c80c1ed8a6f3",
     "android-14", BT, BT / "aapt2"),
    (GOOGLE + "platform-tools_r37.0.3-darwin.zip",
     "df21339b9371fef9b19264404338dc686f59a88a1dce634b963da344909001d6",
     "platform-tools", SDK / "platform-tools", SDK / "platform-tools" / "adb")
]


def run(*args, env=None):
    subprocess.run(list(map(str, args)), check=True, cwd=ROOT, env=env)


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def setup():
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        raise SystemExit("此环境配置适用于 Apple Silicon Mac。")
    venv_python = ROOT / ".venv" / "bin" / "python"
    if not venv_python.is_file():
        run(sys.executable, "-m", "venv", "--without-pip", ROOT / ".venv")
    cache = TOOLS / "downloads"
    cache.mkdir(parents=True, exist_ok=True)
    for url, digest, folder, destination, marker in PACKAGES:
        if marker.is_file():
            continue
        archive = cache / url.rsplit("/", 1)[1]
        if not archive.is_file() or sha256(archive) != digest:
            partial = archive.with_suffix(archive.suffix + ".part")
            run("curl", "--fail", "--location", "--retry", "2", "--output", partial, url)
            if sha256(partial) != digest:
                raise SystemExit(f"下载校验未通过，请重试：{archive.name}")
            partial.replace(archive)
        destination.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=TOOLS) as stage:
            if archive.suffix == ".zip":
                run("unzip", "-q", archive, "-d", stage)
            else:
                run("tar", "-xzf", archive, "-C", stage)
            (Path(stage) / folder).rename(destination)


def environment():
    state = TOOLS / "state"
    for folder in ["java", "android", "tmp"]:
        (state / folder).mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env.update(JAVA_HOME=str(JAVA), ANDROID_HOME=str(SDK), ANDROID_SDK_ROOT=str(SDK),
               ANDROID_USER_HOME=str(state / "android"), TMPDIR=str(state / "tmp"),
               ADB_MDNS_AUTO_CONNECT="0", PATH=str(JAVA / "bin") + os.pathsep + env["PATH"])
    env["JAVA_TOOL_OPTIONS"] = f'-XX:-UsePerfData "-Duser.home={state / "java"}" "-Djava.io.tmpdir={state / "tmp"}"'
    return env


def signing_key(env):
    directory = ROOT / ".signing"
    directory.mkdir(mode=0o700, exist_ok=True)
    keystore = directory / "shixu.p12"
    password = directory / "password"
    if not password.exists() and not keystore.exists():
        with password.open("x") as f:
            os.chmod(password, 0o600)
            f.write(secrets.token_urlsafe(32) + "\n")
    if not password.exists():
        raise SystemExit("缺少 .signing/password。请从项目备份恢复签名密码。")
    if not keystore.exists():
        run(JAVA / "bin" / "keytool", "-genkeypair", "-storetype", "PKCS12",
            "-keystore", keystore, "-storepass:file", password, "-alias", "shixu",
            "-keyalg", "RSA", "-keysize", "3072", "-validity", "10000",
            "-dname", "CN=Shixu Personal Android", env=env)
        os.chmod(keystore, 0o600)
    return keystore, password


def build():
    setup()
    env = environment()
    BUILD.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=BUILD) as stage:
        work = Path(stage)
        classes = work / "classes"
        classes.mkdir()
        run(BT / "aapt2", "compile", "--dir", SRC / "res", "-o", work / "res.zip", env=env)
        run(BT / "aapt2", "link", "-o", work / "base.apk", "-I", ANDROID_JAR, "--manifest",
            SRC / "AndroidManifest.xml", "-A", SRC / "assets", work / "res.zip", env=env)
        run(JAVA / "bin" / "javac", "--release", "8", "-encoding", "UTF-8", "-classpath",
            ANDROID_JAR, "-d", classes, *sorted((SRC / "java").rglob("*.java")), env=env)
        run(JAVA / "bin" / "jar", "cf", work / "classes.jar", "-C", classes, ".", env=env)
        run(BT / "d8", "--min-api", "26", "--lib", ANDROID_JAR, "--output", work,
            work / "classes.jar", env=env)
        with zipfile.ZipFile(work / "base.apk", "a", zipfile.ZIP_DEFLATED) as package:
            package.write(work / "classes.dex", "classes.dex")
        run(BT / "zipalign", "-f", "4", work / "base.apk", work / "aligned.apk", env=env)
        keystore, password = signing_key(env)
        run(BT / "apksigner", "sign", "--ks", keystore, "--ks-pass", "file:" + str(password),
            "--v4-signing-enabled", "false", "--out", work / "signed.apk", work / "aligned.apk", env=env)
        run(BT / "apksigner", "verify", "--verbose", work / "signed.apk", env=env)
        (work / "signed.apk").replace(APK)
    print(f"APK 生成成功 {APK}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["setup", "build", "install", "preview"])
    command = parser.parse_args().command
    if command == "preview":
        from functools import partial
        from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
        handler = partial(SimpleHTTPRequestHandler, directory=str(SRC / "assets"))
        with ThreadingHTTPServer(("127.0.0.1", 8765), handler) as server:
            print("预览地址 http://127.0.0.1:8765", flush=True)
            server.serve_forever()
    elif command == "setup":
        setup()
        print("项目本地工具已就绪。")
    else:
        build()
        if command == "install":
            adb = SDK / "platform-tools" / "adb"
            # Use a separate project-owned adb daemon and credentials.
            env = environment()
            run(adb, "-P", "5041", "install", "-r", APK, env=env)
            run(adb, "-P", "5041", "shell", "am", "start", "-n",
                "cn.shiji.health/.MainActivity", env=env)


if __name__ == "__main__":
    main()
