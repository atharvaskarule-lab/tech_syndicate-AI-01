from __future__ import annotations

import io
import os
import tempfile
from pathlib import Path
from typing import Any

from fastapi import HTTPException
from pypdf import PdfReader

ALLOWED_OCR_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".pdf"}
ALLOWED_OCR_LANGUAGES = {"eng", "hin", "mar"}
MAX_OCR_FILE_BYTES = 10 * 1024 * 1024  # 10 MB


def _ocr_pil_image(img: Any, lang: str, pytesseract_mod: Any) -> tuple[str, float | None]:
    text = (pytesseract_mod.image_to_string(img, lang=lang) or "").strip()
    confidence: float | None = None
    try:
        data = pytesseract_mod.image_to_data(
            img, lang=lang, output_type=pytesseract_mod.Output.DICT
        )
        confs = [
            float(c)
            for c in data.get("conf", [])
            if str(c).strip() not in ("", "-1")
            and float(c) >= 0
        ]
        if confs:
            confidence = round(sum(confs) / len(confs), 1)
    except Exception:
        confidence = None
    return text, confidence


def extract_text_via_ocr(
    filename: str,
    raw_bytes: bytes,
    lang: str = "eng",
) -> dict[str, Any]:
    clean_name = Path(filename or "upload").name
    ext = Path(clean_name).suffix.lower()
    if ext not in ALLOWED_OCR_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Allowed formats: PNG, JPG, JPEG, WebP, PDF.",
        )

    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    if len(raw_bytes) > MAX_OCR_FILE_BYTES:
        raise HTTPException(
            status_code=400,
            detail="File exceeds the 10 MB maximum size limit.",
        )

    normalized_lang = (lang or "eng").strip().lower()
    if normalized_lang not in ALLOWED_OCR_LANGUAGES:
        raise HTTPException(
            status_code=400,
            detail="Unsupported OCR language. Allowed values: eng, hin, mar.",
        )

    # Fast path for digital PDFs with embedded text.
    if ext == ".pdf":
        try:
            reader = PdfReader(io.BytesIO(raw_bytes))
            pdf_text = "\n".join(
                (page.extract_text() or "").strip() for page in reader.pages
            ).strip()
            if pdf_text:
                return {
                    "extracted_text": pdf_text,
                    "char_count": len(pdf_text),
                    "language": normalized_lang,
                    "confidence": 100.0,
                    "filename": clean_name,
                }
        except Exception:
            # Fall through to raster OCR if PDF text extraction fails.
            pass

    try:
        import pytesseract
        from PIL import Image
    except ImportError as exc:
        raise HTTPException(
            status_code=503,
            detail="OCR dependencies (pytesseract and Pillow) are not installed on the server.",
        ) from exc

    temp_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
            tmp.write(raw_bytes)
            temp_path = tmp.name

        if ext == ".pdf":
            try:
                from pdf2image import convert_from_path
            except ImportError as exc:
                raise HTTPException(
                    status_code=503,
                    detail="Scanned PDF OCR requires pdf2image/poppler on the server. Please upload a PNG/JPG/WebP image or a text-based PDF.",
                ) from exc

            try:
                pages = convert_from_path(temp_path)
            except Exception as exc:
                raise HTTPException(
                    status_code=503,
                    detail=f"Unable to rasterize scanned PDF: {exc}",
                ) from exc

            page_texts: list[str] = []
            page_confs: list[float] = []
            for page_img in pages:
                page_text, page_conf = _ocr_pil_image(
                    page_img, normalized_lang, pytesseract
                )
                if page_text:
                    page_texts.append(page_text)
                if page_conf is not None:
                    page_confs.append(page_conf)

            extracted = "\n\n".join(page_texts).strip()
            avg_conf = (
                round(sum(page_confs) / len(page_confs), 1) if page_confs else None
            )
        else:
            with Image.open(temp_path) as img:
                extracted, avg_conf = _ocr_pil_image(img, normalized_lang, pytesseract)

        return {
            "extracted_text": extracted,
            "char_count": len(extracted),
            "language": normalized_lang,
            "confidence": avg_conf,
            "filename": clean_name,
        }
    except HTTPException:
        raise
    except pytesseract.TesseractNotFoundError as exc:
        raise HTTPException(
            status_code=503,
            detail="Tesseract OCR binary is not installed or not available on PATH.",
        ) from exc
    except pytesseract.TesseractError as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Tesseract OCR failed ({normalized_lang}): {exc}",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Unable to process image/PDF for OCR: {exc}",
        ) from exc
    finally:
        if temp_path and os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass
