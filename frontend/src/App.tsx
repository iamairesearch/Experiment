import { useState, useCallback, useRef, useEffect } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import { 
  Upload, 
  FileText, 
  Image, 
  ChevronLeft, 
  ChevronRight, 
  ZoomIn, 
  ZoomOut, 
  Highlighter,
  BookOpen,
  Layers,
  X,
  Check,
  AlertCircle,
  File,
  Trash2
} from 'lucide-react'
import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'

pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000'

const HIGHLIGHT_COLORS = [
  { name: 'Yellow', color: 'rgba(255, 235, 59, 0.4)', border: 'rgb(255, 235, 59)' },
  { name: 'Green', color: 'rgba(76, 175, 80, 0.4)', border: 'rgb(76, 175, 80)' },
  { name: 'Blue', color: 'rgba(33, 150, 243, 0.4)', border: 'rgb(33, 150, 243)' },
  { name: 'Pink', color: 'rgba(233, 30, 99, 0.4)', border: 'rgb(233, 30, 99)' },
  { name: 'Orange', color: 'rgba(255, 152, 0, 0.4)', border: 'rgb(255, 152, 0)' },
]

interface Highlight {
  id: string
  page: number
  text: string
  color: string
  rects: { top: number; left: number; width: number; height: number }[]
}

interface TextBlock {
  page: number
  text: string
  bbox: [number, number, number, number]
}

interface ImageBlock {
  page: number
  image_data: string
  width: number
  height: number
  bbox: [number, number, number, number]
}

interface ExtractedContent {
  pdf_id: string
  filename: string
  total_pages: number
  text_blocks: TextBlock[]
  images: ImageBlock[]
  full_text: string
}

interface UploadResponse {
  pdf_id: string
  filename: string
  message: string
}

function App() {
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [numPages, setNumPages] = useState<number>(0)
  const [currentPage, setCurrentPage] = useState<number>(1)
  const [scale, setScale] = useState<number>(1.0)
  const [extractedContent, setExtractedContent] = useState<ExtractedContent | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'text' | 'images' | 'overview' | 'highlights'>('text')
  const [highlightMode, setHighlightMode] = useState<boolean>(false)
  const [fileName, setFileName] = useState<string>('')
  const [isDragging, setIsDragging] = useState<boolean>(false)
  const [uploadSuccess, setUploadSuccess] = useState<boolean>(false)
  const [highlights, setHighlights] = useState<Highlight[]>([])
  const [showColorPicker, setShowColorPicker] = useState<boolean>(false)
  const [selectionPosition, setSelectionPosition] = useState<{ x: number; y: number } | null>(null)
  const [selectedText, setSelectedText] = useState<string>('')
  const [pageTransition, setPageTransition] = useState<'none' | 'left' | 'right'>('none')
  
  const pdfContainerRef = useRef<HTMLDivElement>(null)
  const wheelTimeoutRef = useRef<number | null>(null)

  const handleFileUpload= useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setError('Please upload a PDF file')
      return
    }

    setIsLoading(true)
    setError(null)
    setFileName(file.name)
    setUploadSuccess(false)

    // Create a local URL for the PDF file to display it directly in the browser
    // This avoids CORS issues and backend persistence problems
    const localPdfUrl = URL.createObjectURL(file)
    setPdfUrl(localPdfUrl)

    const formData = new FormData()
    formData.append('file', file)

    try {
      const uploadResponse = await fetch(`${API_URL}/upload`, {
        method: 'POST',
        body: formData,
      })

      if (!uploadResponse.ok) {
        throw new Error('Failed to upload PDF')
      }

      const uploadData: UploadResponse = await uploadResponse.json()

      const extractResponse = await fetch(`${API_URL}/extract/${uploadData.pdf_id}?include_images=true`)
      if (!extractResponse.ok) {
        throw new Error('Failed to extract content')
      }

      const extractData: ExtractedContent = await extractResponse.json()
      setExtractedContent(extractData)
      setCurrentPage(1)
      setUploadSuccess(true)
      setTimeout(() => setUploadSuccess(false), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
      // Even if extraction fails, we can still show the PDF
    } finally {
      setIsLoading(false)
    }
  }, [])

  const onDocumentLoadSuccess = ({ numPages }: { numPages: number }) => {
    setNumPages(numPages)
  }

  const goToPrevPage = () => {
    setCurrentPage((prev) => Math.max(prev - 1, 1))
  }

  const goToNextPage = () => {
    setCurrentPage((prev) => Math.min(prev + 1, numPages))
  }

  const zoomIn = () => {
    setScale((prev) => Math.min(prev + 0.25, 3))
  }

  const zoomOut = () => {
    setScale((prev) => Math.max(prev - 0.25, 0.5))
  }

  const resetZoom = () => {
    setScale(1.0)
  }

  const toggleHighlightMode = () => {
    setHighlightMode((prev) => !prev)
  }

  const handleDrop = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (file && file.name.toLowerCase().endsWith('.pdf')) {
      const input = document.createElement('input')
      input.type = 'file'
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(file)
      input.files = dataTransfer.files
      const changeEvent = { target: input } as React.ChangeEvent<HTMLInputElement>
      handleFileUpload(changeEvent)
    } else {
      setError('Please upload a PDF file')
    }
  }, [handleFileUpload])

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = () => {
    setIsDragging(false)
  }

  const getPageTextBlocks = (pageNum: number) => {
    if (!extractedContent) return []
    return extractedContent.text_blocks.filter((block) => block.page === pageNum)
  }

  const getPageImages = (pageNum: number) => {
    if (!extractedContent) return []
    return extractedContent.images.filter((img) => img.page === pageNum)
  }

  const clearError = () => {
    setError(null)
  }

  const goToPage = (page: number) => {
    setCurrentPage(page)
  }

  const handleTextSelection = useCallback(() => {
    if (!highlightMode) return
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed) {
      setShowColorPicker(false)
      return
    }
    const text = selection.toString().trim()
    if (text) {
      const range = selection.getRangeAt(0)
      const rect = range.getBoundingClientRect()
      setSelectedText(text)
      setSelectionPosition({ x: rect.left + rect.width / 2, y: rect.bottom + 10 })
      setShowColorPicker(true)
    }
  }, [highlightMode])

  const applyHighlight = useCallback((colorIndex: number) => {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed) return
    
    const range = selection.getRangeAt(0)
    const rects = Array.from(range.getClientRects()).map(rect => {
      const container = pdfContainerRef.current
      if (!container) return { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
      const containerRect = container.getBoundingClientRect()
      return {
        top: rect.top - containerRect.top + container.scrollTop,
        left: rect.left - containerRect.left + container.scrollLeft,
        width: rect.width,
        height: rect.height
      }
    })
    
    const newHighlight: Highlight = {
      id: Date.now().toString(),
      page: currentPage,
      text: selectedText,
      color: HIGHLIGHT_COLORS[colorIndex].color,
      rects
    }
    
    setHighlights(prev => [...prev, newHighlight])
    setShowColorPicker(false)
    setSelectedText('')
    selection.removeAllRanges()
  }, [currentPage, selectedText])

  const removeHighlight = (id: string) => {
    setHighlights(prev => prev.filter(h => h.id !== id))
  }

  const clearAllHighlights = () => {
    setHighlights([])
  }

  const navigateWithTransition = useCallback((direction: 'prev' | 'next') => {
    if (direction === 'prev' && currentPage > 1) {
      setPageTransition('right')
      setTimeout(() => {
        setCurrentPage(prev => prev - 1)
        setPageTransition('none')
      }, 150)
    } else if (direction === 'next' && currentPage < numPages) {
      setPageTransition('left')
      setTimeout(() => {
        setCurrentPage(prev => prev + 1)
        setPageTransition('none')
      }, 150)
    }
  }, [currentPage, numPages])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!pdfUrl) return
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault()
        navigateWithTransition('prev')
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault()
        navigateWithTransition('next')
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [pdfUrl, navigateWithTransition])

  useEffect(() => {
    const container = pdfContainerRef.current
    if (!container) return
    
    const handleWheel = (e: WheelEvent) => {
      const { scrollTop, scrollHeight, clientHeight } = container
      const atTop = scrollTop === 0
      const atBottom = scrollTop + clientHeight >= scrollHeight - 5
      
      if ((e.deltaY < 0 && atTop) || (e.deltaY > 0 && atBottom)) {
        if (wheelTimeoutRef.current) return
        
        wheelTimeoutRef.current = window.setTimeout(() => {
          wheelTimeoutRef.current = null
        }, 500)
        
        if (e.deltaY < 0 && atTop) {
          navigateWithTransition('prev')
        } else if (e.deltaY > 0 && atBottom) {
          navigateWithTransition('next')
        }
      }
    }
    
    container.addEventListener('wheel', handleWheel, { passive: true })
    return () => container.removeEventListener('wheel', handleWheel)
  }, [navigateWithTransition])

  useEffect(() => {
    document.addEventListener('mouseup', handleTextSelection)
    return () => document.removeEventListener('mouseup', handleTextSelection)
  }, [handleTextSelection])

  const currentPageHighlights = highlights.filter(h => h.page === currentPage)

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100">
      <header className="bg-white/80 backdrop-blur-md shadow-sm border-b border-slate-200 sticky top-0 z-50">
        <div className="max-w-screen-2xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-200">
                <BookOpen className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold bg-gradient-to-r from-slate-800 to-slate-600 bg-clip-text text-transparent">
                  NotebookLM
                </h1>
                <p className="text-xs text-slate-500">PDF Viewer & Extractor</p>
              </div>
            </div>
            {pdfUrl && (
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2 px-4 py-2 bg-slate-100 rounded-lg">
                  <File className="w-4 h-4 text-slate-500" />
                  <span className="text-sm font-medium text-slate-700 max-w-xs truncate">{fileName}</span>
                </div>
                <label className="cursor-pointer bg-gradient-to-r from-indigo-500 to-purple-600 text-white px-5 py-2.5 rounded-xl hover:from-indigo-600 hover:to-purple-700 transition-all duration-200 shadow-lg shadow-indigo-200 hover:shadow-indigo-300 flex items-center gap-2 font-medium">
                  <Upload className="w-4 h-4" />
                  Upload New
                  <input
                    type="file"
                    accept=".pdf"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-screen-2xl mx-auto px-6 py-8">
        {error && (
          <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-red-100 rounded-full flex items-center justify-center">
                <AlertCircle className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <p className="font-medium text-red-800">Error</p>
                <p className="text-sm text-red-600">{error}</p>
              </div>
            </div>
            <button onClick={clearError} className="p-2 hover:bg-red-100 rounded-lg transition-colors">
              <X className="w-5 h-5 text-red-600" />
            </button>
          </div>
        )}

        {uploadSuccess && (
          <div className="mb-6 p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-3">
            <div className="w-10 h-10 bg-emerald-100 rounded-full flex items-center justify-center">
              <Check className="w-5 h-5 text-emerald-600" />
            </div>
            <div>
              <p className="font-medium text-emerald-800">Success</p>
              <p className="text-sm text-emerald-600">PDF uploaded and processed successfully</p>
            </div>
          </div>
        )}

        {!pdfUrl ? (
          <div
            className={`border-2 border-dashed rounded-2xl p-16 text-center bg-white transition-all duration-300 ${
              isDragging 
                ? 'border-indigo-500 bg-indigo-50 scale-102' 
                : 'border-slate-300 hover:border-indigo-400 hover:bg-slate-50'
            }`}
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
          >
            <div className="max-w-md mx-auto">
              <div className="w-20 h-20 mx-auto mb-6 bg-gradient-to-br from-indigo-100 to-purple-100 rounded-2xl flex items-center justify-center">
                <Upload className={`w-10 h-10 transition-colors duration-300 ${isDragging ? 'text-indigo-600' : 'text-slate-400'}`} />
              </div>
              <h2 className="text-2xl font-bold text-slate-800 mb-3">
                Upload your PDF
              </h2>
              <p className="text-slate-500 mb-8 leading-relaxed">
                Drag and drop your PDF file here, or click the button below to browse. 
                We'll extract text and images automatically.
              </p>
              <label className="cursor-pointer inline-flex items-center gap-2 bg-gradient-to-r from-indigo-500 to-purple-600 text-white px-8 py-4 rounded-xl hover:from-indigo-600 hover:to-purple-700 transition-all duration-200 shadow-xl shadow-indigo-200 hover:shadow-indigo-300 font-semibold text-lg">
                <Upload className="w-5 h-5" />
                Select PDF File
                <input
                  type="file"
                  accept=".pdf"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
              <p className="mt-6 text-xs text-slate-400">
                Supported format: PDF (up to 50MB)
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <div className="xl:col-span-8 bg-white rounded-2xl shadow-xl shadow-slate-200/50 overflow-hidden border border-slate-200">
              <div className="bg-gradient-to-r from-slate-50 to-slate-100 border-b border-slate-200 px-6 py-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={goToPrevPage}
                      disabled={currentPage <= 1}
                      className="p-2.5 rounded-xl hover:bg-white hover:shadow-md disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200"
                    >
                      <ChevronLeft className="w-5 h-5 text-slate-600" />
                    </button>
                    <div className="flex items-center gap-2 px-4 py-2 bg-white rounded-xl shadow-sm border border-slate-200">
                      <span className="text-sm font-semibold text-slate-700">
                        {currentPage}
                      </span>
                      <span className="text-sm text-slate-400">/</span>
                      <span className="text-sm text-slate-500">{numPages}</span>
                    </div>
                    <button
                      onClick={goToNextPage}
                      disabled={currentPage >= numPages}
                      className="p-2.5 rounded-xl hover:bg-white hover:shadow-md disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200"
                    >
                      <ChevronRight className="w-5 h-5 text-slate-600" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center bg-white rounded-xl shadow-sm border border-slate-200 p-1">
                      <button
                        onClick={zoomOut}
                        className="p-2 rounded-lg hover:bg-slate-100 transition-colors"
                        title="Zoom out"
                      >
                        <ZoomOut className="w-4 h-4 text-slate-600" />
                      </button>
                      <button
                        onClick={resetZoom}
                        className="px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors min-w-16"
                      >
                        {Math.round(scale * 100)}%
                      </button>
                      <button
                        onClick={zoomIn}
                        className="p-2 rounded-lg hover:bg-slate-100 transition-colors"
                        title="Zoom in"
                      >
                        <ZoomIn className="w-4 h-4 text-slate-600" />
                      </button>
                    </div>
                    <button
                      onClick={toggleHighlightMode}
                      className={`p-2.5 rounded-xl transition-all duration-200 ${
                        highlightMode 
                          ? 'bg-amber-100 text-amber-700 shadow-md shadow-amber-100' 
                          : 'bg-white hover:bg-slate-100 text-slate-600 shadow-sm border border-slate-200'
                      }`}
                      title="Toggle text selection mode for highlighting"
                    >
                      <Highlighter className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              </div>
              <div 
                ref={pdfContainerRef}
                className={`p-6 overflow-auto bg-slate-100/50 flex justify-center min-h-96 relative ${highlightMode ? 'text-selection-enabled cursor-text' : ''}`} 
                style={{ maxHeight: 'calc(100vh - 280px)' }}
              >
                {isLoading ? (
                  <div className="flex flex-col items-center justify-center h-96 gap-4">
                    <div className="w-12 h-12 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin"></div>
                    <p className="text-slate-500 font-medium">Loading PDF...</p>
                  </div>
                ) : (
                  <div className={`shadow-2xl shadow-slate-300/50 rounded-lg overflow-hidden relative transition-all duration-150 ${
                    pageTransition === 'left' ? 'opacity-0 -translate-x-4' : 
                    pageTransition === 'right' ? 'opacity-0 translate-x-4' : 
                    'opacity-100 translate-x-0'
                  }`}>
                    <Document
                      file={pdfUrl}
                      onLoadSuccess={onDocumentLoadSuccess}
                      loading={
                        <div className="flex flex-col items-center justify-center h-96 gap-4">
                          <div className="w-12 h-12 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin"></div>
                          <p className="text-slate-500 font-medium">Loading PDF...</p>
                        </div>
                      }
                      error={
                        <div className="flex flex-col items-center justify-center h-96 gap-4 p-8">
                          <AlertCircle className="w-12 h-12 text-red-400" />
                          <p className="text-red-600 font-medium">Failed to load PDF</p>
                        </div>
                      }
                    >
                      <Page
                        pageNumber={currentPage}
                        scale={scale}
                        renderTextLayer={true}
                        renderAnnotationLayer={true}
                        className="pdf-page"
                      />
                    </Document>
                    {currentPageHighlights.map(highlight => (
                      highlight.rects.map((rect, idx) => (
                        <div
                          key={`${highlight.id}-${idx}`}
                          className="absolute pointer-events-none rounded-sm"
                          style={{
                            top: rect.top,
                            left: rect.left,
                            width: rect.width,
                            height: rect.height,
                            backgroundColor: highlight.color,
                          }}
                        />
                      ))
                    ))}
                  </div>
                )}
                {showColorPicker && selectionPosition && (
                  <div 
                    className="fixed z-50 bg-white rounded-xl shadow-2xl border border-slate-200 p-3 flex gap-2"
                    style={{ 
                      left: selectionPosition.x, 
                      top: selectionPosition.y,
                      transform: 'translateX(-50%)'
                    }}
                  >
                    {HIGHLIGHT_COLORS.map((color, idx) => (
                      <button
                        key={color.name}
                        onClick={() => applyHighlight(idx)}
                        className="w-8 h-8 rounded-full border-2 hover:scale-110 transition-transform"
                        style={{ 
                          backgroundColor: color.color,
                          borderColor: color.border
                        }}
                        title={color.name}
                      />
                    ))}
                    <button
                      onClick={() => setShowColorPicker(false)}
                      className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center transition-colors"
                      title="Cancel"
                    >
                      <X className="w-4 h-4 text-slate-500" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="xl:col-span-4 bg-white rounded-2xl shadow-xl shadow-slate-200/50 overflow-hidden border border-slate-200 flex flex-col" style={{ maxHeight: 'calc(100vh - 180px)' }}>
              <div className="border-b border-slate-200 bg-gradient-to-r from-slate-50 to-slate-100">
                <div className="flex">
                  <button
                    onClick={() => setActiveTab('text')}
                    className={`flex-1 px-4 py-4 text-sm font-semibold transition-all duration-200 flex items-center justify-center gap-2 ${
                      activeTab === 'text'
                        ? 'text-indigo-600 border-b-2 border-indigo-600 bg-white'
                        : 'text-slate-500 hover:text-slate-700 hover:bg-white/50'
                    }`}
                  >
                    <FileText className="w-4 h-4" />
                    Text
                  </button>
                  <button
                    onClick={() => setActiveTab('images')}
                    className={`flex-1 px-4 py-4 text-sm font-semibold transition-all duration-200 flex items-center justify-center gap-2 ${
                      activeTab === 'images'
                        ? 'text-indigo-600 border-b-2 border-indigo-600 bg-white'
                        : 'text-slate-500 hover:text-slate-700 hover:bg-white/50'
                    }`}
                  >
                    <Image className="w-4 h-4" />
                    Images
                    {extractedContent && extractedContent.images.length > 0 && (
                      <span className="ml-1 px-2 py-0.5 bg-indigo-100 text-indigo-600 rounded-full text-xs">
                        {extractedContent.images.length}
                      </span>
                    )}
                  </button>
                  <button
                    onClick={() => setActiveTab('overview')}
                    className={`flex-1 px-4 py-4 text-sm font-semibold transition-all duration-200 flex items-center justify-center gap-2 ${
                      activeTab === 'overview'
                        ? 'text-indigo-600 border-b-2 border-indigo-600 bg-white'
                        : 'text-slate-500 hover:text-slate-700 hover:bg-white/50'
                    }`}
                  >
                    <Layers className="w-4 h-4" />
                    Pages
                  </button>
                  <button
                    onClick={() => setActiveTab('highlights')}
                    className={`flex-1 px-4 py-4 text-sm font-semibold transition-all duration-200 flex items-center justify-center gap-2 ${
                      activeTab === 'highlights'
                        ? 'text-indigo-600 border-b-2 border-indigo-600 bg-white'
                        : 'text-slate-500 hover:text-slate-700 hover:bg-white/50'
                    }`}
                  >
                    <Highlighter className="w-4 h-4" />
                    Highlights
                    {highlights.length > 0 && (
                      <span className="ml-1 px-2 py-0.5 bg-amber-100 text-amber-600 rounded-full text-xs">
                        {highlights.length}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto p-5">
                {activeTab === 'text' && (
                  <div className="space-y-6">
                    <div>
                      <div className="flex items-center gap-2 mb-4">
                        <div className="w-8 h-8 bg-indigo-100 rounded-lg flex items-center justify-center">
                          <FileText className="w-4 h-4 text-indigo-600" />
                        </div>
                        <h3 className="font-bold text-slate-800">
                          Page {currentPage} Content
                        </h3>
                      </div>
                      {getPageTextBlocks(currentPage).length > 0 ? (
                        <div className="space-y-3">
                          {getPageTextBlocks(currentPage).map((block, index) => (
                            <div
                              key={index}
                              className="p-4 bg-gradient-to-br from-slate-50 to-slate-100 rounded-xl border border-slate-200 hover:border-indigo-200 hover:shadow-md transition-all duration-200"
                            >
                              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                                {block.text}
                              </p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="p-8 bg-slate-50 rounded-xl text-center">
                          <FileText className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                          <p className="text-sm text-slate-400">
                            No text content on this page
                          </p>
                        </div>
                      )}
                    </div>
                    
                    <div className="border-t border-slate-200 pt-6">
                      <div className="flex items-center gap-2 mb-4">
                        <div className="w-8 h-8 bg-purple-100 rounded-lg flex items-center justify-center">
                          <BookOpen className="w-4 h-4 text-purple-600" />
                        </div>
                        <h3 className="font-bold text-slate-800">
                          Full Document
                        </h3>
                      </div>
                      <div className="p-4 bg-gradient-to-br from-slate-50 to-slate-100 rounded-xl border border-slate-200 max-h-64 overflow-auto">
                        <pre className="text-sm text-slate-700 whitespace-pre-wrap font-sans leading-relaxed">
                          {extractedContent?.full_text || 'No text extracted'}
                        </pre>
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'images' && (
                  <div className="space-y-6">
                    <div>
                      <div className="flex items-center gap-2 mb-4">
                        <div className="w-8 h-8 bg-emerald-100 rounded-lg flex items-center justify-center">
                          <Image className="w-4 h-4 text-emerald-600" />
                        </div>
                        <h3 className="font-bold text-slate-800">
                          Page {currentPage} Images
                        </h3>
                      </div>
                      {getPageImages(currentPage).length > 0 ? (
                        <div className="grid grid-cols-2 gap-4">
                          {getPageImages(currentPage).map((img, index) => (
                            <div
                              key={index}
                              className="group rounded-xl overflow-hidden border border-slate-200 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 bg-white"
                            >
                              <div className="aspect-square bg-slate-100 flex items-center justify-center overflow-hidden">
                                <img
                                  src={img.image_data}
                                  alt={`Image ${index + 1} from page ${currentPage}`}
                                  className="max-w-full max-h-full object-contain group-hover:scale-105 transition-transform duration-200"
                                />
                              </div>
                              <div className="p-3 bg-gradient-to-r from-slate-50 to-slate-100 border-t border-slate-200">
                                <p className="text-xs font-medium text-slate-600">
                                  {img.width} x {img.height} px
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="p-8 bg-slate-50 rounded-xl text-center">
                          <Image className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                          <p className="text-sm text-slate-400">
                            No images on this page
                          </p>
                        </div>
                      )}
                    </div>
                    
                    {extractedContent && extractedContent.images.length > 0 && (
                      <div className="border-t border-slate-200 pt-6">
                        <div className="flex items-center gap-2 mb-4">
                          <div className="w-8 h-8 bg-amber-100 rounded-lg flex items-center justify-center">
                            <Layers className="w-4 h-4 text-amber-600" />
                          </div>
                          <h3 className="font-bold text-slate-800">
                            All Images ({extractedContent.images.length})
                          </h3>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          {extractedContent.images.map((img, index) => (
                            <div
                              key={index}
                              className="group rounded-xl overflow-hidden border border-slate-200 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 cursor-pointer bg-white"
                              onClick={() => goToPage(img.page)}
                            >
                              <div className="aspect-square bg-slate-100 flex items-center justify-center overflow-hidden relative">
                                <img
                                  src={img.image_data}
                                  alt={`Image ${index + 1}`}
                                  className="max-w-full max-h-full object-contain group-hover:scale-105 transition-transform duration-200"
                                />
                                <div className="absolute top-2 right-2 px-2 py-1 bg-black/60 rounded-lg text-xs text-white font-medium">
                                  Page {img.page}
                                </div>
                              </div>
                              <div className="p-3 bg-gradient-to-r from-slate-50 to-slate-100 border-t border-slate-200">
                                <p className="text-xs font-medium text-slate-600">
                                  {img.width} x {img.height} px
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'overview' && (
                  <div>
                    <div className="flex items-center gap-2 mb-4">
                      <div className="w-8 h-8 bg-indigo-100 rounded-lg flex items-center justify-center">
                        <Layers className="w-4 h-4 text-indigo-600" />
                      </div>
                      <h3 className="font-bold text-slate-800">
                        Page Overview
                      </h3>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => {
                        const pageTextCount = getPageTextBlocks(pageNum).length
                        const pageImageCount = getPageImages(pageNum).length
                        return (
                          <button
                            key={pageNum}
                            onClick={() => goToPage(pageNum)}
                            className={`p-4 rounded-xl border-2 transition-all duration-200 text-left ${
                              currentPage === pageNum
                                ? 'border-indigo-500 bg-indigo-50 shadow-lg shadow-indigo-100'
                                : 'border-slate-200 bg-white hover:border-indigo-300 hover:shadow-md'
                            }`}
                          >
                            <div className={`text-lg font-bold mb-2 ${
                              currentPage === pageNum ? 'text-indigo-600' : 'text-slate-700'
                            }`}>
                              {pageNum}
                            </div>
                            <div className="space-y-1">
                              {pageTextCount > 0 && (
                                <div className="flex items-center gap-1 text-xs text-slate-500">
                                  <FileText className="w-3 h-3" />
                                  <span>{pageTextCount} blocks</span>
                                </div>
                              )}
                              {pageImageCount > 0 && (
                                <div className="flex items-center gap-1 text-xs text-slate-500">
                                  <Image className="w-3 h-3" />
                                  <span>{pageImageCount} images</span>
                                </div>
                              )}
                              {pageTextCount === 0 && pageImageCount === 0 && (
                                <div className="text-xs text-slate-400">Empty</div>
                              )}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {activeTab === 'highlights' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 bg-amber-100 rounded-lg flex items-center justify-center">
                          <Highlighter className="w-4 h-4 text-amber-600" />
                        </div>
                        <h3 className="font-bold text-slate-800">
                          Your Highlights
                        </h3>
                      </div>
                      {highlights.length > 0 && (
                        <button
                          onClick={clearAllHighlights}
                          className="text-xs text-red-500 hover:text-red-700 flex items-center gap-1 px-2 py-1 rounded hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                          Clear all
                        </button>
                      )}
                    </div>
                    {highlights.length > 0 ? (
                      <div className="space-y-3">
                        {highlights.map((highlight) => (
                          <div
                            key={highlight.id}
                            className="p-3 rounded-xl border border-slate-200 hover:border-indigo-200 hover:shadow-md transition-all duration-200 group"
                            style={{ borderLeftWidth: '4px', borderLeftColor: highlight.color.replace('0.4', '1') }}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex-1 min-w-0">
                                <p className="text-sm text-slate-700 line-clamp-3">
                                  "{highlight.text}"
                                </p>
                                <button
                                  onClick={() => goToPage(highlight.page)}
                                  className="mt-2 text-xs text-indigo-500 hover:text-indigo-700"
                                >
                                  Page {highlight.page}
                                </button>
                              </div>
                              <button
                                onClick={() => removeHighlight(highlight.id)}
                                className="p-1 rounded hover:bg-red-50 text-slate-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all"
                                title="Remove highlight"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-8 bg-slate-50 rounded-xl text-center">
                        <Highlighter className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                        <p className="text-sm text-slate-500 mb-2">No highlights yet</p>
                        <p className="text-xs text-slate-400">
                          Click the highlighter button above, then select text in the PDF to highlight it
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}

export default App
