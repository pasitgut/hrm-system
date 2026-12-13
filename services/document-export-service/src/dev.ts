import { createDocumentExportApp } from "./app";

const port = Number(process.env.PORT ?? 4003);
const app = createDocumentExportApp();
app.listen(port);
console.log(`[document-export-service] listening on http://127.0.0.1:${port}`);
