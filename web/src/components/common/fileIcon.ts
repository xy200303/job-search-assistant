export function presetIconForExt(
  ext: string,
): 'default' | 'excel' | 'image' | 'markdown' | 'pdf' | 'ppt' | 'word' | 'zip' | 'javascript' | 'python' {
  const upper = ext.toUpperCase();
  if (upper === 'PDF') return 'pdf';
  if (upper === 'XLSX' || upper === 'XLS' || upper === 'CSV' || upper === 'TSV') return 'excel';
  if (upper === 'PPTX' || upper === 'PPT') return 'ppt';
  if (upper === 'DOCX' || upper === 'DOC') return 'word';
  if (upper === 'MD') return 'markdown';
  if (['PNG', 'JPG', 'JPEG', 'WEBP', 'GIF', 'SVG'].includes(upper)) return 'image';
  if (upper === 'PY') return 'python';
  if (upper === 'JS' || upper === 'TS') return 'javascript';
  if (upper === 'ZIP') return 'zip';
  return 'default';
}
