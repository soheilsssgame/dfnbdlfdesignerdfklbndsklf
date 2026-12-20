import asyncio
import hmac
import os
import tempfile
from pathlib import Path
from threading import Lock

from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from pypdf import PdfReader, PdfWriter
from PIL import Image
from paddleocr import PaddleOCRVL

MAX_BYTES = 15 * 1024 * 1024
MAX_PAGES = 30
MAX_CHARS = 24_000
MAX_IMAGE_PIXELS = 24_000_000
MAX_PDF_PAGE_POINTS = 1_300_000
OCR_TOKEN = os.environ.get("OCR_SHARED_TOKEN", "")
app = FastAPI(title="Naghshegar OCR", docs_url=None, redoc_url=None)
_pipeline = None
_pipeline_lock = Lock()
_inference_lock = asyncio.Lock()


def get_pipeline():
    global _pipeline
    if _pipeline is None:
        with _pipeline_lock:
            if _pipeline is None:
                _pipeline = PaddleOCRVL(
                    pipeline_version="v1.8",
                    device=os.environ.get("OCR_DEVICE", "cpu"),
                    use_layout_deform=True,
                )
    return _pipeline


def markdown_from_results(results):
    pages = []
    for result in results:
        value = getattr(result, "markdown", None)
        if callable(value):
            value = value()
        if isinstance(value, dict):
            candidates = value.get("markdown_texts") or value.get("text") or []
            if isinstance(candidates, str):
                pages.append(candidates)
            elif isinstance(candidates, list):
                pages.extend(str(item) for item in candidates if item)
        elif isinstance(value, str):
            pages.append(value)
    return "\n\n".join(page.strip() for page in pages if page.strip()).strip()


@app.get("/health")
def health():
    return {"ok": True, "modelLoaded": _pipeline is not None}


@app.post("/v1/ocr")
async def ocr_document(
    file: UploadFile = File(...),
    authorization: str | None = Header(default=None),
):
    if not OCR_TOKEN or not authorization or not hmac.compare_digest(
        authorization.removeprefix("Bearer "), OCR_TOKEN
    ):
        raise HTTPException(status_code=401, detail="Unauthorized")

    media_type = (file.content_type or "").lower()
    if media_type not in {"application/pdf", "image/png", "image/jpeg"}:
        raise HTTPException(status_code=415, detail="PDF, PNG, or JPEG required")

    data = await file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 15 MB")
    if not data:
        raise HTTPException(status_code=400, detail="Empty file")

    suffix = {"application/pdf": ".pdf", "image/png": ".png", "image/jpeg": ".jpg"}[media_type]
    with tempfile.TemporaryDirectory(prefix="naghshegar-ocr-") as temp_dir:
        input_path = Path(temp_dir) / f"source{suffix}"
        input_path.write_bytes(data)
        page_count = 1
        if media_type == "application/pdf":
            try:
                reader = PdfReader(input_path, strict=False)
                page_count = len(reader.pages)
                if page_count < 1:
                    raise HTTPException(status_code=422, detail="PDF has no pages")
                pages = reader.pages[:MAX_PAGES]
                for page in pages:
                    width = float(page.mediabox.width)
                    height = float(page.mediabox.height)
                    if (
                        width <= 0
                        or height <= 0
                        or width > 4000
                        or height > 4000
                        or width * height > MAX_PDF_PAGE_POINTS
                    ):
                        raise HTTPException(
                            status_code=413, detail="PDF page dimensions exceed limits"
                        )
                if page_count > MAX_PAGES:
                    writer = PdfWriter()
                    for page in pages:
                        writer.add_page(page)
                    limited_path = Path(temp_dir) / "limited.pdf"
                    with limited_path.open("wb") as output:
                        writer.write(output)
                    input_path = limited_path
            except HTTPException:
                raise
            except Exception as exc:
                raise HTTPException(status_code=422, detail="Invalid PDF") from exc
        else:
            try:
                with Image.open(input_path) as image:
                    width, height = image.size
                    if width < 1 or height < 1 or width * height > MAX_IMAGE_PIXELS:
                        raise HTTPException(
                            status_code=413, detail="Image dimensions exceed limits"
                        )
                    image.verify()
            except HTTPException:
                raise
            except Exception as exc:
                raise HTTPException(status_code=422, detail="Invalid image") from exc
            except HTTPException:
                raise
            except Exception as exc:
                raise HTTPException(status_code=422, detail="Invalid PDF") from exc

        try:
            async with _inference_lock:
                pipeline = await asyncio.to_thread(get_pipeline)
                results = await asyncio.to_thread(
                    lambda: list(
                        pipeline.predict(str(input_path), use_layout_deform=True)
                    )
                )
            text = markdown_from_results(results)
            if not text:
                raise HTTPException(status_code=422, detail="No readable text detected")
        except HTTPException:
            raise
        except Exception as exc:
            # Do not return local paths, model internals, or source document data.
            raise HTTPException(status_code=503, detail="OCR inference failed") from exc

    return {
        "text": text[:MAX_CHARS],
        "pages": min(page_count, MAX_PAGES),
        "pageLimitApplied": page_count > MAX_PAGES,
        "truncated": len(text) > MAX_CHARS,
    }
