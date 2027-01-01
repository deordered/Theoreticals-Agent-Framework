/** Lets a program without a network reach OpenAI, and nothing else. */
import { once } from "node:events";
import { createServer } from "node:http";
import { connect } from "node:net";
import type { Duplex } from "node:stream";

const OPENAI = /^(?:[a-z0-9-]+\.)*(?:openai|chatgpt)\.com:443$/;

/** Opens an HTTP proxy at this socket for as long as Lab runs. */
export async function openGateway(socket: string): Promise<void> {
  const server = createServer((_, response) => response.writeHead(403).end());
  server.on("connect", ({ url = "" }, client: Duplex, first: Buffer) => {
    client.on("error", () => client.destroy());
    if (!OPENAI.test(url)) {
      client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    const target = connect(443, url.slice(0, url.lastIndexOf(":")), () => {
      client.write("HTTP/1.1 200 Connection established\r\n\r\n");
      target.write(first);
      target.pipe(client).pipe(target);
    });
    target.on("error", () => client.destroy());
    // OpenAI may never end its side, and a connection that's half open keeps Lab from ending.
    client.on("end", () => client.destroy());
    client.on("close", () => target.destroy());
  });
  server.unref().listen(socket);
  await once(server, "listening");
}
