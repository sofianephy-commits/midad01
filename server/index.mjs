import { createApp } from "./app.mjs";
import { config } from "./config.mjs";
const app = createApp();
app.listen().then((p) => console.log(`Midad running on http://localhost:${p}`));
process.on("SIGINT", () => app.close().then(() => process.exit(0)));
