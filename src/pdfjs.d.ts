declare module 'pdfjs-dist' {
  export const version: string;
  export const GlobalWorkerOptions: { workerSrc?: string };
  export function getDocument(src: any): { promise: Promise<any>; numPages?: number };
  export = {
    version: version,
    GlobalWorkerOptions: GlobalWorkerOptions,
    getDocument: getDocument,
  } as any;
}

declare module 'pdfjs-dist/build/pdf' {
  const anything: any;
  export = anything;
}

export {};
