# TruthEngine Backend (FastAPI)

## Local Development

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8001
```

## OCR Setup (`POST /api/ocr/extract`)

Digital PDFs with embedded text are extracted directly via `pypdf`. For image OCR (`.png`, `.jpg`, `.jpeg`, `.webp`) and scanned PDFs, `backend/app/ocr.py` resolves OCR in this order:

1. **Tesseract binary** (`TESSERACT_CMD`, `PATH`, or standard Windows install directories):
   - `C:\Program Files\Tesseract-OCR\tesseract.exe`
   - `C:\Program Files (x86)\Tesseract-OCR\tesseract.exe`
   - `%LOCALAPPDATA%\Programs\Tesseract-OCR\tesseract.exe`
2. **Optional backend-only cloud OCR fallback** (used only when local Tesseract is unavailable).
3. **HTTP 503** if neither local Tesseract nor a cloud OCR fallback is configured.

### Windows Tesseract Installation

Install via `winget` (UB-Mannheim):

```powershell
winget install --id UB-Mannheim.TesseractOCR -e
```

Verify on `PATH` (open a new terminal after installing):

```powershell
tesseract --version
```

If `tesseract` is installed in a non-standard directory, set `TESSERACT_CMD` in `backend/.env`:

```env
TESSERACT_CMD=C:\Path\To\Tesseract-OCR\tesseract.exe
```

To support Hindi (`hin`) and Marathi (`mar`) OCR locally, run the helper script (as Administrator if writing to `C:\Program Files\Tesseract-OCR\tessdata`):

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\install_tessdata_win.ps1
```

Or pass a custom directory with `-TessDataDir`:

```powershell
.\backend\scripts\install_tessdata_win.ps1 -TessDataDir "C:\Path\To\tessdata"
```

Verify installed languages (`eng`, `hin`, `mar`):

```powershell
tesseract --list-langs
```

### Optional Cloud OCR Fallback (Backend-Only)

For PaaS hosts without a Tesseract binary (never expose these keys in `frontend/`):

- **OCR.space**:
  ```env
  OCR_FALLBACK_PROVIDER=ocrspace
  OCR_SPACE_API_KEY=your_key_here
  ```
- **Generic HTTP OCR endpoint** (receives multipart `file` and `lang`, returns `{ "extracted_text": "...", "confidence": 95.0 }`):
  ```env
  OCR_FALLBACK_PROVIDER=http
  OCR_FALLBACK_URL=https://your-ocr-service.example/extract
  OCR_FALLBACK_API_KEY=optional_bearer_token
  ```

### Docker (Linux with Tesseract + Poppler)

```bash
docker build -t truthengine-backend ./backend
docker run --rm -p 8001:8001 --env-file ./backend/.env truthengine-backend
```
