// Plays the attacker: a program inside the network that has no certificate tries to reach pricing.
import net from "node:net";
import tls from "node:tls";

const HOST = "pricing-v1";
const REQUEST = "GET /price/1 HTTP/1.1\r\nHost: pricing\r\nConnection: close\r\n\r\n";

/** Resolves with the answer of the server, or with the reason why there was none. */
function attempt(connect: () => net.Socket): Promise<string> {
  return new Promise((resolve) => {
    const socket = connect();
    let answer = "";
    socket.setTimeout(3000, () => socket.destroy(new Error("timeout")));
    socket.on("data", (chunk) => (answer += chunk));
    socket.on("error", (error: NodeJS.ErrnoException) => resolve(`REFUSED (${error.code ?? error.message})`));
    socket.on("close", () => resolve(answer.startsWith("HTTP/1.1 200") ? "ANSWERED" : "REFUSED (connection closed)"));
    socket.write(REQUEST);
  });
}

export async function tryWithoutCertificate(): Promise<{ aroundSidecar: string; withoutCertificate: string }> {
  return {
    aroundSidecar: await attempt(() => net.connect(8080, HOST)),
    // We skip checking THEIR certificate on purpose. The question is whether they check OURS.
    withoutCertificate: await attempt(() => tls.connect({ host: HOST, port: 15006, rejectUnauthorized: false })),
  };
}
