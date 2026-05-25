import { useState } from 'react';
import { FolderOpen, Play, CheckCircle, Loader2, FolderDown, ArrowRight, FileText, AlertCircle } from 'lucide-react';
import { AnalysisResult, ProcessingFile } from './types';
import * as pdfjsLib from 'pdfjs-dist';
import Tesseract from 'tesseract.js';

// Configure pdfjs worker from build bundle
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
   'pdfjs-dist/build/pdf.worker.min.mjs',
   import.meta.url
).toString();

declare global {
  interface Window {
    showDirectoryPicker(options?: { mode?: 'read' | 'readwrite'; id?: string; startIn?: any }): Promise<any>;
  }
}

export default function App() {
  const [sourceHandle, setSourceHandle] = useState<any>(null);
  const [destHandle, setDestHandle] = useState<any>(null);
  const [files, setFiles] = useState<ProcessingFile[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);

   // Extract text from a PDF file in the browser. Falls back to OCR (Tesseract)
  const extractTextFromPDF = async (file: File): Promise<string> => {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    let fullText = '';
    
   // Read the first 3 pages only to speed up processing
    const pagesToRead = Math.min(pdf.numPages, 3);

   // First attempt: extract real text from the PDF
    for (let i = 1; i <= pagesToRead; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = textContent.items.map((item: any) => item.str).join(' ');
      fullText += pageText + '\n';
    }

      // If we found meaningful text (>50 chars), return it
      if (fullText.trim().length > 50) {
      return fullText;
    }

   // Second attempt: if no text, render pages to canvas and run OCR
   console.log(`File ${file.name} appears to be an image/PDF scan — running OCR...`);
   fullText = '';

    for (let i = 1; i <= pagesToRead; i++) {
      const page = await pdf.getPage(i);
      
      // Render page to a high-resolution canvas for OCR
      const scale = 2.0;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      canvas.height = viewport.height;
      canvas.width = viewport.width;

      // رسم الصفحة على الـ Canvas
      await page.render({ canvasContext: context!, viewport }).promise;
      const imageData = canvas.toDataURL('image/png');

         // Send the image to Tesseract OCR (German+English trained models)
         const { data: { text } } = await Tesseract.recognize(
            imageData,
            'deu+eng',
            { logger: m => console.log(m) }
         );
      
      fullText += text + '\n';
    }

    return fullText;
  };

  const handleSelectSource = async () => {
    try {
      const dirHandle = await window.showDirectoryPicker({ mode: 'read', id: 'pdf-source' });
      setSourceHandle(dirHandle);

      const pdfFiles: ProcessingFile[] = [];
      for await (const entry of dirHandle.values()) {
        if (entry.kind === 'file' && entry.name.toLowerCase().endsWith('.pdf')) {
          const file = await entry.getFile();
          pdfFiles.push({ file, status: 'pending' });
        }
      }
      setFiles(pdfFiles);
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        alert("Failed to read source folder: " + err.message);
      }
    }
  };

  const handleSelectDest = async () => {
    try {
      const dirHandle = await window.showDirectoryPicker({ mode: 'readwrite', id: 'pdf-dest' });
      setDestHandle(dirHandle);
    } catch (err: any) {
       if (err.name !== 'AbortError') {
        alert("Failed to read destination folder: " + err.message);
      }
    }
  };

  const createRecursiveDirectory = async (baseHandle: any, pathStr: string) => {
    const parts = pathStr.split(/[/\\]/).filter(p => p.trim() !== '');
    let currentHandle = baseHandle;
    for (const part of parts) {
      currentHandle = await currentHandle.getDirectoryHandle(part, { create: true });
    }
    return currentHandle;
  };

  const startProcessing = async () => {
    if (!sourceHandle || !destHandle || files.length === 0) return;

    setIsProcessing(true);
    setProgress(0);

    const updatedFiles = [...files];

    for (let i = 0; i < updatedFiles.length; i++) {
        const item = updatedFiles[i];
        
        if (item.status === 'success') {
           setProgress(Math.round(((i + 1) / updatedFiles.length) * 100));
           continue;
        }

        item.status = 'processing';
        setFiles([...updatedFiles]);

 try {
           // 1. Extract text locally
           let pdfText = await extractTextFromPDF(item.file);
           
           // Safety filters to avoid overly long or empty payloads
           pdfText = pdfText.trim();
           
           if (pdfText.length === 0) {
               pdfText = "Unknown or Unreadable Document";
           }
           
           if (pdfText.length > 4000) {
               pdfText = pdfText.substring(0, 4000);
           }
           // ------------------------------------------------
           
           // 2. Send extracted text to local server which proxies to LM Studio
           const res = await fetch('/api/analyze-pdf', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                 fileName: item.file.name,
                 pdfText
              })
           });

           if (!res.ok) {
             throw new Error(`LM Studio Error: HTTP ${res.status}`);
           }

           const analysis: AnalysisResult = await res.json();
           item.analysis = analysis;

           // 3. Write and move the file to the suggested destination
           const targetDirHandle = await createRecursiveDirectory(destHandle, analysis.suggestedFolderName);
           const safeFilename = analysis.suggestedFilename.replace(/[<>:"/\\|?*]+/g, '-');

            const targetFileHandle = await targetDirHandle.getFileHandle(safeFilename, { create: true });
           
           const writable = await targetFileHandle.createWritable();
           await writable.write(item.file);
           await writable.close();

           item.status = 'success';
           item.movedTo = `${analysis.suggestedFolderName}/${analysis.suggestedFilename}`;
           

        } catch (error: any) {
           console.error(`Error processing ${item.file.name}:`, error);
           item.status = 'error';
           item.error = error.message;
        }

        setProgress(Math.round(((i + 1) / updatedFiles.length) * 100));
        setFiles([...updatedFiles]);
    }

    setIsProcessing(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans p-6 md:p-12">
      <div className="max-w-4xl mx-auto space-y-8">
        
        <header className="space-y-2">
          <h1 className="text-4xl font-bold tracking-tight text-slate-900">PDF AI Organizer</h1>
          <p className="text-slate-500 text-lg">Automatically categorize, rename, and sort your PDF documents using Local LM Studio.</p>
        </header>

        {/* Control Panel */}
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200 space-y-6">
           <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <button 
                onClick={handleSelectSource}
                disabled={isProcessing}
                className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-slate-300 rounded-xl hover:border-blue-500 hover:bg-blue-50 transition-colors group disabled:opacity-50 disabled:cursor-not-allowed"
              >
                 <FolderOpen className="w-8 h-8 text-slate-400 group-hover:text-blue-500 mb-2" />
                 <span className="font-medium text-slate-700">Select Source Folder</span>
                 {sourceHandle && <span className="text-xs text-blue-600 mt-1 font-semibold">{sourceHandle.name}</span>}
              </button>

              <button 
                onClick={handleSelectDest}
                disabled={isProcessing}
                className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-slate-300 rounded-xl hover:border-emerald-500 hover:bg-emerald-50 transition-colors group disabled:opacity-50 disabled:cursor-not-allowed"
              >
                 <FolderDown className="w-8 h-8 text-slate-400 group-hover:text-emerald-500 mb-2" />
                 <span className="font-medium text-slate-700">Select Destination Folder</span>
                 {destHandle && <span className="text-xs text-emerald-600 mt-1 font-semibold">{destHandle.name}</span>}
              </button>
           </div>

           <div className="flex flex-col md:flex-row items-center justify-between gap-4 pt-4 border-t border-slate-100">
               <div className="text-sm font-medium text-slate-600">
                  {files.length} PDFs found in source
               </div>
               
               <button 
                  onClick={startProcessing}
                  disabled={isProcessing || !sourceHandle || !destHandle || files.length === 0}
                  className="flex items-center gap-2 bg-slate-900 text-white px-6 py-3 rounded-xl font-medium hover:bg-slate-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
               >
                  {isProcessing ? (
                     <><Loader2 className="w-5 h-5 animate-spin" /> Processing via Local AI...</>
                  ) : (
                     <><Play className="w-5 h-5 fill-current" /> Start Organizing</>
                  )}
               </button>
           </div>
        </div>

        {/* Progress Bar */}
        {(isProcessing || progress > 0) && (
           <div className="space-y-2">
              <div className="flex justify-between text-sm font-medium text-slate-600">
                 <span>Progress</span>
                 <span>{progress}%</span>
              </div>
              <div className="h-3 w-full bg-slate-200 rounded-full overflow-hidden">
                 <div 
                    className="h-full bg-blue-600 transition-all duration-300 ease-out flex items-center justify-center"
                    style={{ width: `${progress}%` }}
                 >
                    <div className="w-full h-full bg-white/20 animate-pulse"></div>
                 </div>
              </div>
           </div>
        )}

        {/* File List */}
        {files.length > 0 && (
           <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
              <ul className="divide-y divide-slate-100">
                 {files.map((fileItem, idx) => (
                    <li key={idx} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50 transition-colors">
                       <div className="flex items-center gap-3 overflow-hidden">
                          <FileText className="w-5 h-5 flex-shrink-0 text-slate-400" />
                          <span className="font-medium text-slate-700 truncate" title={fileItem.file.name}>
                             {fileItem.file.name}
                          </span>
                       </div>

                       <div className="flex items-center gap-4 flex-shrink-0 text-sm">
                          {fileItem.status === 'processing' && (
                             <span className="flex items-center gap-2 text-blue-600 font-medium bg-blue-50 px-3 py-1 rounded-full">
                                <Loader2 className="w-4 h-4 animate-spin" /> Extracting & Analyzing...
                             </span>
                          )}
                          {fileItem.status === 'success' && (
                             <div className="flex flex-col items-end gap-1">
                                <span className="flex items-center gap-2 text-emerald-600 font-medium bg-emerald-50 px-3 py-1 rounded-full border border-emerald-100">
                                   <CheckCircle className="w-4 h-4" /> Moved
                                </span>
                                <div className="flex items-center gap-1 text-xs text-slate-500">
                                   <ArrowRight className="w-3 h-3" />
                                   <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">{fileItem.movedTo}</span>
                                </div>
                             </div>
                          )}
                          {fileItem.status === 'error' && (
                             <span className="flex items-center gap-2 text-red-600 font-medium bg-red-50 px-3 py-1 rounded-full border border-red-100" title={fileItem.error}>
                                <AlertCircle className="w-4 h-4" /> Error
                             </span>
                          )}
                       </div>
                    </li>
                 ))}
              </ul>
           </div>
        )}

      </div>
    </div>
  );
}