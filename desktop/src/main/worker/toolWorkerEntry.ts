// Electron utilityProcess worker entry for CPU-intensive local PDF/DOCX batch extraction.
process.parentPort?.on('message', (event) => {
  process.parentPort?.postMessage({ ok: true, echo: event.data });
});
