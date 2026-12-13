import { createLineBotApp } from "./app";

const port = Number(process.env.PORT ?? 4005);
const app = createLineBotApp();
app.listen(port);
console.log(`[line-bot-service] listening on http://127.0.0.1:${port}`);
