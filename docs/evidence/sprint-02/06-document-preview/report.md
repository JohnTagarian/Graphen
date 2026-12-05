# Task 06 — Uploaded originals and exact saved previews

**Observed:** all 43 Studio Python tests passed in 33.58s; all 3 UI tests and TypeScript/Vite build passed. Browser workflow passed with Unicode filename/text, completed preparation, exact normalized preview, escaped HTML and a rejected unsupported format. Preview does not construct an SDK adapter or call a model.

- [Uploaded original](browser/01-uploaded-original.png)
- [Exact saved chunks](browser/02-exact-chunks.png)
- [Unsupported format](browser/03-unsupported-format.png)
- [Browser video](browser/page@319b93292b3a1d4318ca26f1e5f05d32.webm), [trace](browser/trace.zip), [assertions](browser/report.json)
- [All command recordings](../index.html): select Task 06.

Parser tests use synthetic PDFs and text only. Verified BOM/CRLF/NFC, strict UTF-8, encrypted/all-empty PDFs, mixed empty-page warnings, page-local half-open offsets, near-total overlap with forward progress, upload-scoped manifests for equal bytes, deterministic reprepare, compact source references and filename/path rejection.

Budgets tested at/exceeding 20 MiB, 200 pages and 1000 chunks. Exactly 5,000,000 code points passes text validation but exceeds the independent 1000-chunk limit at the allowed maximum chunk size; 5,000,001 fails the text budget. No truncation or partial prepared metadata is published. HTTP tests cover declared and chunked-without-length upload budgets plus unknown multipart fields.

Retained failures include absent modules/components, missing wire-budget validation, stale preview after selecting another file, and an ASGI receive exception wrapped by BaseHTTPMiddleware. The receive problem was fixed by bounding/spooling uploads in a pure ASGI boundary before multipart parsing; regression tests passed. No user documents or external provider calls.
