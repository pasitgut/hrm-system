import { createMediaStorageApp } from "./app";

const port = Number(process.env.PORT ?? 4002);
const app = createMediaStorageApp();
app.listen(port);
console.log(`[media-storage-service] listening on http://127.0.0.1:${port}`);
