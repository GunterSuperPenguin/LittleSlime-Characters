import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
process.env.NODE_ENV = "production";

const [{ createRequestHandler }, { default: express }, build] = await Promise.all([
  import("@remix-run/express"),
  import("express"),
  import("./build/server/index.js"),
]);

const host = "127.0.0.1";
const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer from 1 to 65535.");
}

const app = express();
app.disable("x-powered-by");
app.use((request, response, next) => {
  const origin = request.get("origin");
  const allowedHost = request.hostname === host || request.hostname === "localhost";
  const crossOrigin = request.method === "POST" && origin && origin !== `http://${request.get("host")}`;
  if (!allowedHost || crossOrigin) {
    response.status(403).type("text/plain").send("Откройте LittleSlime по его локальному адресу.");
    return;
  }
  next();
});
app.use("/assets", express.static("build/client/assets", { immutable: true, maxAge: "1y" }));
app.use(express.static("build/client"));
app.all("*", createRequestHandler({ build }));
app.listen(port, host, () => {
  console.log(`LittleSlime Characters is running at http://${host}:${port}`);
});
