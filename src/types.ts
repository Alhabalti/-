export interface AnalysisResult {
  documentType: string;
  issuer: string;
  documentDate: string;
  suggestedFilename: string;
  suggestedFolderName: string;
}

export interface ProcessingFile {
  file: File;
  status: 'pending' | 'processing' | 'success' | 'error';
  analysis?: AnalysisResult;
  error?: string;
  movedTo?: string;
}
