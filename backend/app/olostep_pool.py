import os
import threading
from olostep import Olostep


class OlostepKeyPool:
    def __init__(self) -> None:
        raw = os.getenv("OLOSTEP_API_KEYS") or os.getenv("OLOSTEP_API_KEY", "")
        self._keys = [k.strip() for k in raw.split(",") if k.strip()]
        if not self._keys:
            raise ValueError("No Olostep API keys configured in OLOSTEP_API_KEYS")
        self._index = 0
        self._lock = threading.Lock()

    def _ordered_keys(self) -> list[tuple[int, str]]:
        with self._lock:
            n = len(self._keys)
            start = self._index % n
            self._index = (self._index + 1) % n
            rotated = [((start + i) % n + 1, self._keys[(start + i) % n]) for i in range(n)]
            return rotated

    def scrape_markdown(self, url: str) -> tuple[str, int]:
        last_err: Exception | None = None
        for slot, key in self._ordered_keys():
            try:
                client = Olostep(api_key=key)
                result = client.scrapes.create(
                    url_to_scrape=url,
                    formats=["markdown"],
                )
                markdown = getattr(result, "markdown_content", None) or ""
                if markdown:
                    return markdown, slot
                last_err = RuntimeError("Olostep returned empty markdown_content")
            except Exception as exc:
                last_err = exc
                continue
        raise RuntimeError(f"All {len(self._keys)} Olostep API keys failed: {last_err}")


olostep_pool = OlostepKeyPool()