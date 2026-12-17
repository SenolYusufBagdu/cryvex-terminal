import os
import tempfile

# Testler gerçek veri klasörüne (data/) yazmasın.
os.environ.setdefault("BGD_DATA_DIR", tempfile.mkdtemp(prefix="bgd-test-"))
os.environ.pop("TELEGRAM_BOT_TOKEN", None)
os.environ.pop("TELEGRAM_CHAT_ID", None)
