import { createCheckerApp } from "./app";

const port = Number(process.env.PORT ?? 4001);
const app = createCheckerApp();
app.listen(port);
console.log(`[checker-service] listening on http://127.0.0.1:${port}`);
