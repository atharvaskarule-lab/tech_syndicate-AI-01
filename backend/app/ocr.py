from __future__ import annotations

import io
import logging
import os
import shutil
import tempfile
from pathlib import Path
from typing import Any

import httpx
from fastapi import HTTPException
from pypdf import PdfReader

logger = logging.getLogger("truthengine.ocr")

ALLOWED_OCR_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".pdf"}
ALLOWED_OCR_LANGUAGES = {"eng", "hin", "mar"}
MAX_OCR_FILE_BYTES = 10 * 1024 * 1024  # 10 MB
_OCR_SPACE_LANG_MAP = {"eng": "eng", "hin": "hin", "mar": "mar"}


def _windows_tesseract_candidates() -> list[Path]:
    candidates = [
        Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe"),
        Path(r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe"),
    ]
    local_app_data = os.getenv("LOCALAPPDATA", "").strip()
    if local_app_data:
        candidates.append(
            Path(local_app_data) / "Programs" / "Tesseract-OCR" / "tesseract.exe"
        )
    return candidates


def _configure_tesseract_cmd(pytesseract_mod: Any) -> str | None:
    env_cmd = os.getenv("TESSERACT_CMD", "").strip()
    if env_cmd:
        resolved = shutil.which(env_cmd) or (env_cmd if Path(env_cmd).is_file() else None)
        if resolved:
            pytesseract_mod.pytesseract.tesseract_cmd = resolved
            logger.info("Configured Tesseract binary from TESSERACT_CMD: %s", resolved)
            return resolved

    current_cmd = getattr(pytesseract_mod.pytesseract, "tesseract_cmd", "") or ""
    if current_cmd:
        if Path(current_cmd).is_file() or shutil.which(current_cmd):
            return current_cmd

    path_cmd = shutil.which("tesseract")
    if path_cmd:
        pytesseract_mod.pytesseract.tesseract_cmd = path_cmd
        return path_cmd

    if os.name == "nt":
        for candidate in _windows_tesseract_candidates():
            if candidate.is_file():
                resolved = str(candidate)
                pytesseract_mod.pytesseract.tesseract_cmd = resolved
                logger.info("Discovered Windows Tesseract binary: %s", resolved)
                return resolved

    return None


def get_ocr_health() -> dict[str, Any]:
    provider = os.getenv("OCR_FALLBACK_PROVIDER", "").strip().lower()
    ocr_space_key = os.getenv("OCR_SPACE_API_KEY", "").strip()
    generic_url = os.getenv("OCR_FALLBACK_URL", "").strip()

    cloud_provider: str | None = None
    if ocr_space_key and provider in ("", "ocrspace", "ocr.space"):
        cloud_provider = "ocrspace"
    elif generic_url and provider in ("", "http", "custom"):
        cloud_provider = "http"

    tesseract_cmd: str | None = None
    available_langs: list[str] = []
    try:
        import pytesseract

        tesseract_cmd = _configure_tesseract_cmd(pytesseract)
        if tesseract_cmd:
            try:
                available_langs = sorted(
                    str(item) for item in pytesseract.get_languages(config="") if item
                )
            except Exception:
                available_langs = []
    except ImportError:
        tesseract_cmd = None

    return {
        "tesseract_found": bool(tesseract_cmd),
        "tesseract_cmd": tesseract_cmd,
        "available_langs": available_langs,
        "cloud_fallback_configured": cloud_provider is not None,
        "cloud_fallback_provider": cloud_provider,
    }


def _extract_via_cloud_fallback(
    filename: str,
    raw_bytes: bytes,
    lang: str,
) -> dict[str, Any] | None:
    provider = os.getenv("OCR_FALLBACK_PROVIDER", "").strip().lower()
    ocr_space_key = os.getenv("OCR_SPACE_API_KEY", "").strip()
    generic_url = os.getenv("OCR_FALLBACK_URL", "").strip()
    generic_key = os.getenv("OCR_FALLBACK_API_KEY", "").strip()

    if ocr_space_key and provider in ("", "ocrspace", "ocr.space"):
        ocr_space_lang = _OCR_SPACE_LANG_MAP.get(lang, "eng")
        try:
            with httpx.Client(timeout=30.0) as client:
                response = client.post(
                    "https://api.ocr.space/parse/image",
                    headers={"apikey": ocr_space_key},
                    data={
                        "language": ocr_space_lang,
                        "isOverlayRequired": "false",
                        "OCREngine": "2",
                    },
                    files={"file": (filename, raw_bytes)},
                )
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=502,
                detail="Cloud OCR fallback service is unreachable.",
            ) from exc

        if response.status_code >= 400:
            raise HTTPException(
                status_code=502,
                detail=f"Cloud OCR fallback returned HTTP {response.status_code}.",
            )

        try:
            payload = response.json()
        except ValueError as exc:
            raise HTTPException(
                status_code=502,
                detail="Cloud OCR fallback returned an invalid response.",
            ) from exc

        if payload.get("IsErroredOnProcessing"):
            raise HTTPException(
                status_code=502,
                detail="Cloud OCR fallback failed to process the uploaded file.",
            )

        parsed_results = payload.get("ParsedResults") or []
        extracted = "\n".join(
            str(item.get("ParsedText") or "").strip()
            for item in parsed_results
            if isinstance(item, dict)
        ).strip()
        return {
            "extracted_text": extracted,
            "char_count": len(extracted),
            "language": lang,
            "confidence": None,
            "filename": filename,
        }

    if generic_url and provider in ("", "http", "custom"):
        headers: dict[str, str] = {}
        if generic_key:
            headers["Authorization"] = f"Bearer {generic_key}"
        try:
            with httpx.Client(timeout=30.0) as client:
                response = client.post(
                    generic_url,
                    headers=headers,
                    data={"lang": lang},
                    files={"file": (filename, raw_bytes)},
                )
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=502,
                detail="Cloud OCR fallback endpoint is unreachable.",
            ) from exc

        if response.status_code >= 400:
            raise HTTPException(
                status_code=502,
                detail=f"Cloud OCR fallback returned HTTP {response.status_code}.",
            )

        try:
            payload = response.json()
        except ValueError as exc:
            raise HTTPException(
                status_code=502,
                detail="Cloud OCR fallback returned an invalid JSON payload.",
            ) from exc

        extracted = str(
            payload.get("extracted_text") or payload.get("text") or ""
        ).strip()
        raw_conf = payload.get("confidence")
        conf = float(raw_conf) if isinstance(raw_conf, (int, float)) else None
        return {
            "extracted_text": extracted,
            "char_count": len(extracted),
            "language": lang,
            "confidence": conf,
            "filename": filename,
        }

    return None


def get_ocr_health() -> dict[str, Any]:
    provider = os.getenv("OCR_FALLBACK_PROVIDER", "").strip().lower()
    ocr_space_key = os.getenv("OCR_SPACE_API_KEY", "").strip()
    generic_url = os.getenv("OCR_FALLBACK_URL", "").strip()

    cloud_provider: str | None = None
    if ocr_space_key and provider in ("", "ocrspace", "ocr.space"):
        cloud_provider = "ocrspace"
    elif generic_url and provider in ("", "http", "custom"):
        cloud_provider = "http"

    tesseract_cmd: str | None = None
    available_langs: list[str] = []
    try:
        import pytesseract

        tesseract_cmd = _configure_tesseract_cmd(pytesseract)
        if tesseract_cmd:
            try:
                available_langs = sorted(
                    str(item) for item in pytesseract.get_languages(config="") if item
                )
            except Exception:
                available_langs = []
    except ImportError:
        tesseract_cmd = None

    return {
        "tesseract_found": bool(tesseract_cmd),
        "tesseract_cmd": tesseract_cmd,
        "available_langs": available_langs,
        "cloud_fallback_configured": cloud_provider is not None,
        "cloud_fallback_provider": cloud_provider,
    }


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
            if str(c).strip() not in ("", "-1") and float(c) >= 0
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
        fallback = _extract_via_cloud_fallback(clean_name, raw_bytes, normalized_lang)
        if fallback is not None:
            return fallback
        raise HTTPException(
            status_code=503,
            detail="OCR dependencies (pytesseract/Pillow) are not installed and no cloud OCR fallback is configured.",
        ) from exc

    tesseract_cmd = _configure_tesseract_cmd(pytesseract)
    if not tesseract_cmd:
        fallback = _extract_via_cloud_fallback(clean_name, raw_bytes, normalized_lang)
        if fallback is not None:
            return fallback
        raise HTTPException(
            status_code=503,
            detail="Tesseract OCR binary is not installed or on PATH, and no cloud OCR fallback is configured.",
        )

    temp_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
            tmp.write(raw_bytes)
            temp_path = tmp.name

        if ext == ".pdf":
            try:
                from pdf2image import convert_from_path
            except ImportError as exc:
                fallback = _extract_via_cloud_fallback(
                    clean_name, raw_bytes, normalized_lang
                )
                if fallback is not None:
                    return fallback
                raise HTTPException(
                    status_code=503,
                    detail="Scanned PDF OCR requires pdf2image/poppler on the server. Please upload a PNG/JPG/WebP image or a text-based PDF.",
                ) from exc

            try:
                pages = convert_from_path(temp_path)
            except Exception as exc:
                fallback = _extract_via_cloud_fallback(
                    clean_name, raw_bytes, normalized_lang
                )
                if fallback is not None:
                    return fallback
                raise HTTPException(
                    status_code=503,
                    detail="Unable to rasterize scanned PDF on this host.",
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
        fallback = _extract_via_cloud_fallback(clean_name, raw_bytes, normalized_lang)
        if fallback is not None:
            return fallback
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
