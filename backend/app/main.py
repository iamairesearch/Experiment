import base64
import io
import uuid

import fitz
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from PIL import Image
from pydantic import BaseModel

app = FastAPI(title="NotebookLM PDF Viewer API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

pdf_storage: dict[str, bytes] = {}


class TextBlock(BaseModel):
    page: int
    text: str
    bbox: tuple[float, float, float, float]


class ImageBlock(BaseModel):
    page: int
    image_data: str
    width: int
    height: int
    bbox: tuple[float, float, float, float]


class ExtractedContent(BaseModel):
    pdf_id: str
    filename: str
    total_pages: int
    text_blocks: list[TextBlock]
    images: list[ImageBlock]
    full_text: str


class UploadResponse(BaseModel):
    pdf_id: str
    filename: str
    message: str


class PDFInfo(BaseModel):
    pdf_id: str
    filename: str
    total_pages: int


@app.get("/")
async def root():
    return {"message": "NotebookLM PDF Viewer API", "version": "1.0.0"}


@app.post("/upload", response_model=UploadResponse)
async def upload_pdf(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are allowed")

    content = await file.read()
    pdf_id = str(uuid.uuid4())
    pdf_storage[pdf_id] = content

    return UploadResponse(
        pdf_id=pdf_id,
        filename=file.filename,
        message="PDF uploaded successfully",
    )


@app.get("/pdf/{pdf_id}")
async def get_pdf(pdf_id: str):
    if pdf_id not in pdf_storage:
        raise HTTPException(status_code=404, detail="PDF not found")

    return Response(
        content=pdf_storage[pdf_id],
        media_type="application/pdf",
        headers={"Content-Disposition": f"inline; filename={pdf_id}.pdf"},
    )


@app.get("/pdf/{pdf_id}/info", response_model=PDFInfo)
async def get_pdf_info(pdf_id: str):
    if pdf_id not in pdf_storage:
        raise HTTPException(status_code=404, detail="PDF not found")

    doc = fitz.open(stream=pdf_storage[pdf_id], filetype="pdf")
    total_pages = len(doc)
    doc.close()

    return PDFInfo(pdf_id=pdf_id, filename=f"{pdf_id}.pdf", total_pages=total_pages)


@app.get("/extract/{pdf_id}", response_model=ExtractedContent)
async def extract_content(pdf_id: str, include_images: bool = True):
    if pdf_id not in pdf_storage:
        raise HTTPException(status_code=404, detail="PDF not found")

    doc = fitz.open(stream=pdf_storage[pdf_id], filetype="pdf")
    text_blocks: list[TextBlock] = []
    images: list[ImageBlock] = []
    full_text_parts: list[str] = []

    total_pages = len(doc)
    
    for page_num in range(total_pages):
        page = doc[page_num]

        blocks = page.get_text("dict")["blocks"]
        page_text_parts: list[str] = []

        for block in blocks:
            if block["type"] == 0:
                block_text = ""
                for line in block.get("lines", []):
                    for span in line.get("spans", []):
                        block_text += span.get("text", "")
                    block_text += "\n"

                if block_text.strip():
                    bbox = block["bbox"]
                    text_blocks.append(
                        TextBlock(
                            page=page_num + 1,
                            text=block_text.strip(),
                            bbox=(bbox[0], bbox[1], bbox[2], bbox[3]),
                        )
                    )
                    page_text_parts.append(block_text.strip())

        if page_text_parts:
            full_text_parts.append(f"--- Page {page_num + 1} ---\n" + "\n\n".join(page_text_parts))

        if include_images:
            image_list = page.get_images(full=True)
            for img_index, img in enumerate(image_list):
                try:
                    xref = img[0]
                    base_image = doc.extract_image(xref)
                    image_bytes = base_image["image"]
                    image_ext = base_image["ext"]

                    img_data = base64.b64encode(image_bytes).decode("utf-8")

                    pil_image = Image.open(io.BytesIO(image_bytes))
                    width, height = pil_image.size

                    img_rects = page.get_image_rects(xref)
                    if img_rects:
                        rect = img_rects[0]
                        bbox = (rect.x0, rect.y0, rect.x1, rect.y1)
                    else:
                        bbox = (0, 0, width, height)

                    images.append(
                        ImageBlock(
                            page=page_num + 1,
                            image_data=f"data:image/{image_ext};base64,{img_data}",
                            width=width,
                            height=height,
                            bbox=bbox,
                        )
                    )
                except Exception:
                    continue

    doc.close()

    return ExtractedContent(
        pdf_id=pdf_id,
        filename=f"{pdf_id}.pdf",
        total_pages=total_pages,
        text_blocks=text_blocks,
        images=images,
        full_text="\n\n".join(full_text_parts),
    )


@app.delete("/pdf/{pdf_id}")
async def delete_pdf(pdf_id: str):
    if pdf_id not in pdf_storage:
        raise HTTPException(status_code=404, detail="PDF not found")

    del pdf_storage[pdf_id]
    return {"message": "PDF deleted successfully"}


@app.get("/health")
async def health_check():
    return {"status": "healthy"}
