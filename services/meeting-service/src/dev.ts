import { createMeetingApp } from "./app";

const port = Number(process.env.PORT ?? 4004);
const app = createMeetingApp();
app.listen(port);
console.log(`[meeting-service] listening on http://127.0.0.1:${port}`);
