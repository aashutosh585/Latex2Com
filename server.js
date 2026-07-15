import http from "node:http";
import { exec, spawn } from "node:child_process";
import { writeFileSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, basename, extname } from "node:path";
import { promisify } from "node:util";
import "dotenv/config";

const execAsync = promisify(exec);
const PORT = Number(process.env.PORT || 3002);
const HOST = process.env.HOST || "0.0.0.0";
const LATEXCOM_SECRET = process.env.LATEXCOM_SECRET || "";
const MAX_REQUEST_BYTES = 25 * 1024 * 1024;
const COMPILE_TIMEOUT_MS = 6000000;

let compilationCounter = 0;

function sendJson(res, statusCode, payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,X-Latexcom-Secret",
  });
  res.end(body);
}

function isAuthorizedRequest(req, body) {
  if (!LATEXCOM_SECRET) {
    return true;
  }

  const headerSecret = req.headers["x-latexcom-secret"];
  const requestSecret = typeof headerSecret === "string"
    ? headerSecret
    : Array.isArray(headerSecret)
      ? headerSecret[0]
      : typeof body?.secretRun === "string"
        ? body.secretRun
        : "";

  return requestSecret === LATEXCOM_SECRET;
}

async function readBody(req) {
  return await new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on("data", (chunk) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buffer.length;
      if (total > MAX_REQUEST_BYTES) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(buffer);
    });

    req.on("end", () => {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });

    req.on("error", reject);
  });
}

async function runEngine(engine, workDir, mainFile, logOutput) {
  const cmd = engine === "xelatex" ? "xelatex" : "pdflatex";
  const args = [
    "-interaction=nonstopmode",
    "-halt-on-error",
    "-output-directory", workDir,
    mainFile,
  ];

  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args);
    let output = "";

    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      resolve({ timedOut: true, output });
    }, COMPILE_TIMEOUT_MS);

    proc.stdout?.on("data", (d) => { output += d.toString(); });
    proc.stderr?.on("data", (d) => { output += d.toString(); });

    proc.on("close", (code) => {
      clearTimeout(timer);
      logOutput.push(output);
      resolve({ timedOut: false, output, code });
    });

    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function compileLatex(workDir, latex, engine, files) {
  const mainFile = join(workDir, "main.tex");
  writeFileSync(mainFile, latex, "utf8");

  let hasBib = false;

  if (files && Array.isArray(files)) {
    for (const file of files) {
      try {
        const filePath = join(workDir, file.name);
        const content = file.isBinary
          ? Buffer.from(file.content, "base64")
          : file.content;
        writeFileSync(filePath, content);
        if (file.name.endsWith(".bib")) hasBib = true;
      } catch (err) {
        // Silently skip file write errors
      }
    }
  }

  const outputPdf = join(workDir, "main.pdf");
  const logFile = join(workDir, "compile.log");
  const logOutput = [];

  // Pass 1
  const pass1 = await runEngine(engine, workDir, mainFile, logOutput);
  if (pass1.timedOut) {
    writeFileSync(logFile, logOutput.join("\n"), "utf8");
    return {
      ok: false, pdfBuffer: null,
      error: `LaTeX compilation timed out after ${COMPILE_TIMEOUT_MS}ms`,
      log: logOutput.join("\n"),
    };
  }

  // Bibliography pass (if .bib files present)
  if (hasBib) {
    try {
      const bibRes = await execAsync("biber", { cwd: workDir, timeout: COMPILE_TIMEOUT_MS });
      logOutput.push(bibRes.stdout + bibRes.stderr);
    } catch (bibErr) {
      // Try bibtex as fallback
      try {
        const bibRes2 = await execAsync("bibtex main", { cwd: workDir, timeout: COMPILE_TIMEOUT_MS });
        logOutput.push(bibRes2.stdout + bibRes2.stderr);
      } catch (bibErr2) {
        logOutput.push("Bibliography run failed (non-fatal): " + bibErr2.message);
      }
    }
  }

  // Pass 2 (resolve references)
  const pass2 = await runEngine(engine, workDir, mainFile, logOutput);
  if (pass2.timedOut) {
    writeFileSync(logFile, logOutput.join("\n"), "utf8");
    return {
      ok: false, pdfBuffer: null,
      error: `LaTeX compilation timed out after ${COMPILE_TIMEOUT_MS}ms`,
      log: logOutput.join("\n"),
    };
  }

  // Pass 3 (ensure all cross-refs resolved)
  await runEngine(engine, workDir, mainFile, logOutput);

  const fullLog = logOutput.join("\n");
  writeFileSync(logFile, fullLog, "utf8");

  let errorMessage = null;

  // Check for errors in any pass
  for (const pass of [pass1, pass2]) {
    if (pass.code !== 0) {
      const errorMatch = pass.output.match(/! (.+)/);
      const lineMatch = pass.output.match(/l\.(\d+)/);
      if (errorMatch) {
        errorMessage = errorMatch[1];
        if (lineMatch) {
          errorMessage += ` (line ${lineMatch[1]})`;
        }
        break;
      }
      if (!errorMessage) {
        errorMessage = `LaTeX compilation failed with code ${pass.code}`;
      }
    }
  }

  if (!errorMessage && pass1.code === 0) {
    const pdfCheck = pass2.code === 0 || pass1.code === 0;
    if (pdfCheck) {
      try {
        const pdfBuffer = readFileSync(outputPdf);
        return { ok: true, pdfBuffer, error: null, log: fullLog };
      } catch (err) {
        errorMessage = "PDF output file not generated. Check LaTeX log for details.";
      }
    }
  }

  try {
    const pdfBuffer = readFileSync(outputPdf);
    return { ok: !errorMessage, pdfBuffer, error: errorMessage, log: fullLog };
  } catch (err) {
    return { ok: false, pdfBuffer: null, error: errorMessage || "Compilation failed. Check log.", log: fullLog };
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || `${HOST}:${PORT}`}`);

  // Handle OPTIONS preflight
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,X-Latexcom-Secret",
      "Content-Length": "0",
    });
    res.end();
    return;
  }

  if (req.method === "GET" && (url.pathname === "/healthz" || url.pathname === "/healthy" || url.pathname === "/")) {
    sendJson(res, 200, {
      ok: true,
      service: "latexcom",
      status: "healthy",
      port: PORT,
    });
    return;
  }

  if (req.method !== "POST" || (url.pathname !== "/compile" && url.pathname !== "/latexRun")) {
    sendJson(res, 404, { ok: false, error: "Not found" });
    return;
  }

  try {
    const raw = await readBody(req);
    const body = raw ? JSON.parse(raw) : {};

    if (!isAuthorizedRequest(req, body)) {
      sendJson(res, 401, { ok: false, error: "Unauthorized LatexCom request" });
      return;
    }

    const latex = typeof body.latex === "string" ? body.latex : undefined;
    const engine = body.engine === "xelatex" ? "xelatex" : "pdflatex";
    const files = Array.isArray(body.files) ? body.files : undefined;

    if (!latex || latex.trim().length === 0) {
      sendJson(res, 400, { ok: false, error: "LaTeX content is required" });
      return;
    }

    // Create temporary working directory
    const workDir = mkdtempSync(join(tmpdir(), "latexcom-"));
    compilationCounter++;
    const compileId = `compile-${compilationCounter}-${Date.now()}`;

    try {
      const result = await compileLatex(workDir, latex, engine, files);

      if (result.ok && result.pdfBuffer) {
        res.writeHead(200, {
          "Content-Type": "application/pdf",
          "Content-Length": result.pdfBuffer.length,
          "Cache-Control": "no-store",
          "Access-Control-Allow-Origin": "*",
          "X-Compile-Id": compileId,
          "X-Compile-Engine": engine,
          "Content-Disposition": "inline; filename=output.pdf",
        });
        res.end(result.pdfBuffer);
        console.log(`[latexcom] ${compileId}: Compilation succeeded (${result.pdfBuffer.length} bytes)`);
      } else {
        const errorMsg = result.error || "Compilation failed";
        const firstLines = result.log.split('\n').slice(0, 20).join('\n');
        sendJson(res, 400, {
          ok: false,
          error: errorMsg,
          log: firstLines.slice(0, 2000),
          compileId,
          engine,
        });
        console.error(`[latexcom] ${compileId}: ${errorMsg}`);
      }
    } finally {
      // Cleanup temp directory
      try {
        rmSync(workDir, { recursive: true, force: true });
      } catch (err) {
        // Ignore cleanup errors
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected server error";

    if (message === "Request body too large") {
      sendJson(res, 413, { ok: false, error: message });
      return;
    }

    if (message.startsWith("Unexpected token")) {
      sendJson(res, 400, { ok: false, error: "Invalid JSON body" });
      return;
    }

    sendJson(res, 500, { ok: false, error: message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[latexcom] listening on http://${HOST}:${PORT}`);
  console.log(`[latexcom] LaTeX compilation service ready`);
});
