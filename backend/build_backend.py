"""Backend'i tek dosyalık çalıştırılabilire paketler (PyInstaller). Windows'ta .exe, Linux'ta ikili üretir:
    python build_backend.py        ->  backend/dist/bgd-backend(.exe)
Python gerektirmeden çalışır; Electron paketi bunu `resources/backend/` altına koyar."""
import PyInstaller.__main__ as pi
import pathlib

here = pathlib.Path(__file__).parent
pi.run([
    str(here / "run.py"), "--onefile", "--name", "bgd-backend", "--noconfirm", "--clean",
    "--paths", str(here), "--distpath", str(here / "dist"), "--workpath", str(here / "build"), "--specpath", str(here / "build"),
    "--collect-submodules", "app", "--collect-submodules", "uvicorn", "--collect-submodules", "websockets",
    "--hidden-import", "keyring.backends", "--collect-submodules", "keyring.backends", "--copy-metadata", "keyring",
])
