param(
    [string]$TessDataDir = ""
)

$ErrorActionPreference = "Stop"

if (-not $TessDataDir) {
    if ($env:TESSDATA_PREFIX) {
        $TessDataDir = $env:TESSDATA_PREFIX
    } else {
        $TessDataDir = "C:\Program Files\Tesseract-OCR\tessdata"
    }
}

if (-not (Test-Path -LiteralPath $TessDataDir)) {
    New-Item -ItemType Directory -Path $TessDataDir -Force | Out-Null
}

$BaseUrl = "https://github.com/tesseract-ocr/tessdata_fast/raw/main"
$Languages = @("hin", "mar")

foreach ($lang in $Languages) {
    $fileName = "$lang.traineddata"
    $url = "$BaseUrl/$fileName"
    $destPath = Join-Path $TessDataDir $fileName
    $tmpPath = Join-Path $env:TEMP "$fileName.download"

    Write-Host "Downloading $fileName from $url ..."
    Invoke-WebRequest -Uri $url -OutFile $tmpPath -UseBasicParsing

    if (-not (Test-Path -LiteralPath $tmpPath)) {
        throw "Download failed for $fileName (file missing)."
    }

    $item = Get-Item -LiteralPath $tmpPath
    if ($item.Length -le 0) {
        Remove-Item -LiteralPath $tmpPath -Force -ErrorAction SilentlyContinue
        throw "Downloaded $fileName is empty (0 bytes)."
    }

    # Guard against HTML error pages saved as .traineddata.
    $headBytes = [System.IO.File]::ReadAllBytes($tmpPath)[0..([Math]::Min(15, [int]$item.Length - 1))]
    $headText = [System.Text.Encoding]::ASCII.GetString($headBytes).TrimStart()
    if ($headText.StartsWith("<")) {
        Remove-Item -LiteralPath $tmpPath -Force -ErrorAction SilentlyContinue
        throw "Downloaded $fileName appears to be HTML instead of a traineddata binary."
    }

    Move-Item -LiteralPath $tmpPath -Destination $destPath -Force
    Write-Host "Installed $destPath ($($item.Length) bytes)"
}

$tesseractCmd = Get-Command tesseract -ErrorAction SilentlyContinue
$tesseractExe = if ($tesseractCmd) {
    $tesseractCmd.Source
} elseif (Test-Path -LiteralPath "C:\Program Files\Tesseract-OCR\tesseract.exe") {
    "C:\Program Files\Tesseract-OCR\tesseract.exe"
} else {
    $null
}

if ($tesseractExe) {
    Write-Host "`nAvailable Tesseract languages:"
    & $tesseractExe --list-langs
} else {
    Write-Warning "tesseract binary not found on PATH; verify installed languages with: tesseract --list-langs"
}
