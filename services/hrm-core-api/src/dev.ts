import { createHrmCoreApp } from "./app";

const port = Number(process.env.PORT ?? 4000);
const app = createHrmCoreApp();
app.listen(port);
console.log(`[hrm-core-api] listening on http://127.0.0.1:${port}`);
