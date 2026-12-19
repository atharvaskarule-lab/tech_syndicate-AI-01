from __future__ import annotations

from io import BytesIO
from docx import Document as DocxDocument
from pypdf import PdfReader


def extract_text_from_upload(filename: str, data: bytes) -> str:
    lower = filename.lower()
    if lower.endswith(".pdf"):
        reader = PdfReader(BytesIO(data))
        return "\n".join((page.extract_text() or "") for page in reader.pages).strip()
    if lower.endswith(".docx"):
        doc = DocxDocument(BytesIO(data))
        return "\n".join(p.text for p in doc.paragraphs if p.text.strip()).strip()
    return data.decode("utf-8", errors="ignore").strip()


def chunk_text(text: str, chunk_size: int = 800, overlap: int = 120) -> list[str]:
    normalized = " ".join(text.split())
    if not normalized:
        return []
    step = max(1, chunk_size - overlap)
    return [
        normalized[i : i + chunk_size]
        for i in range(0, len(normalized), step)
        if normalized[i : i + chunk_size]
    ]