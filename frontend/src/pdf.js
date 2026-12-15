import {getDocument, GlobalWorkerOptions} from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&url';
GlobalWorkerOptions.workerSrc=worker;

// Only extracted text enters the ordinary TXT import path. Never execute document actions.
export async function extractPdf(file) {
  if(file.size>32*1024*1024) throw Error('PDF 不能超过 32 MB');
  const task=getDocument({data:await file.arrayBuffer(), isEvalSupported:false});
  const pages=[];
  try {
    const pdf=await task.promise;
    if(pdf.numPages>300) throw Error('请将 PDF 拆分至 300 页以内');
    for(let i=1;i<=pdf.numPages;i++){
      const page=await pdf.getPage(i);
      const {items}=await page.getTextContent();
      pages.push(items.map(item=>(item.str||'')+(item.hasEOL?'\n':'')).join(''));
      page.cleanup();
    }
  } finally {await task.destroy()}
  const text=pages.join('\n');
  if(!text.trim()) throw Error('未找到文字，请先对扫描件进行文字识别');
  return new File([text],file.name+'.txt',{type:'text/plain'});
}
