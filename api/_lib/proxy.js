const DEFAULT_UPSTREAM = "https://latexonline.cc/compile";

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Latexcom-Secret");
  res.setHeader("Cache-Control", "no-store");
}

function readJsonBody(req) {
  if (!req.body) return {};

  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }

  if (Buffer.isBuffer(req.body)) {
    try {
      return JSON.parse(req.body.toString("utf8"));
    } catch {
      return {};
    }
  }

  if (typeof req.body === "object") {
    return req.body;
  }

  return {};
}

export function healthzHandler(req, res) {
  setCorsHeaders(res);

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (req.method !== "GET") {
    res.status(405).json({ ok: false, error: "Method not allowed" });
    return;
  }

  const upstream = process.env.LATEX_UPSTREAM_URL || DEFAULT_UPSTREAM;

  res.status(200).json({
    ok: true,
    service: "latexcom",
    status: "ready",
    mode: "vercel-proxy",
    upstream,
  });
}

export async function compileProxyHandler(req, res) {
  setCorsHeaders(res);

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed" });
    return;
  }

  const body = readJsonBody(req);
  const latex = typeof body.latex === "string" ? body.latex : "";
  const engine = body.engine === "xelatex" ? "xelatex" : "pdflatex";
  const files = Array.isArray(body.files) ? body.files : undefined;

  if (!latex.trim()) {
    res.status(400).json({ ok: false, error: "LaTeX content is required" });
    return;
  }

  const upstream = process.env.LATEX_UPSTREAM_URL || DEFAULT_UPSTREAM;

  try {
    const upstreamResponse = await fetch(upstream, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ latex, engine, files }),
    });

    const contentType = upstreamResponse.headers.get("content-type") || "application/octet-stream";

    if (upstreamResponse.ok && contentType.includes("application/pdf")) {
      const arrayBuffer = await upstreamResponse.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", "inline; filename=output.pdf");
      res.setHeader("X-Compile-Engine", engine);
      res.status(200).send(buffer);
      return;
    }

    const errorText = await upstreamResponse.text();
    let parsed = null;

    try {
      parsed = JSON.parse(errorText);
    } catch {
      parsed = null;
    }

    if (parsed && typeof parsed === "object") {
      res.status(upstreamResponse.status || 400).json(parsed);
      return;
    }

    res.status(upstreamResponse.status || 400).json({
      ok: false,
      error: "Upstream compile failed",
      details: errorText.slice(0, 2000),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected server error";
    res.status(502).json({ ok: false, error: `Upstream service unavailable: ${message}` });
  }
}
