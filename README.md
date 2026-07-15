# LatexCom - LaTeX Compilation Service

A lightweight Node.js service for compiling LaTeX to PDF. Based on the core compilation logic from [latex-online](https://github.com/aslushnikov/latex-online), this service provides a simple REST API for LaTeX compilation.

## Features

- **Direct LaTeX compilation**: Compile LaTeX content to PDF via REST API
- **Multiple engines**: Support for `pdflatex` and `xelatex`
- **File uploads**: Include additional files (images, packages, etc.)
- **CORS enabled**: Works seamlessly with frontend applications
- **Error reporting**: Detailed compilation logs and error messages
- **No external API calls**: Self-contained, fully local compilation

## Installation

```bash
cd LatexCom
npm install
```

## Running Locally

```bash
npm start
```

The service will start on `http://localhost:3002`

## Running with Docker

```bash
docker build -t latexcom .
docker run -p 3002:3002 latexcom
```

## Deployment

### Render (Full LaTeX Compiler)

If you want native `pdflatex/xelatex` execution, deploy on Render with Docker.

1. Push this repository to GitHub.
2. In Render, create a **Web Service**.
3. Connect your repo and set root directory to `LatexCom`.
4. Set runtime to **Docker**.
5. Set health check path to `/healthz`.
6. Deploy.

Render endpoint examples:
- `https://<your-service>.onrender.com/healthz`
- `https://<your-service>.onrender.com/compile`

### Vercel (Proxy Mode)

`LatexCom` now supports Vercel via API routes in `api/*`.
In this mode, Vercel proxies compile requests to an upstream compiler service.

1. Import the `LatexCom` folder as a Vercel project.
2. Add environment variable:
  - `LATEX_UPSTREAM_URL=https://<your-render-service>.onrender.com/compile`
3. Deploy.

Available Vercel routes (via `vercel.json` rewrites):
- `/healthz` -> `/api/healthz`
- `/compile` -> `/api/compile`
- `/latexRun` -> `/api/latexRun`
- `/latexcom` -> `/api/latexRun`

If `LATEX_UPSTREAM_URL` is not set, the proxy defaults to `https://latexonline.cc/compile`.

## API

### POST /compile

Compile LaTeX to PDF.

**Request Body (JSON):**
```json
{
  "latex": "\\documentclass{article}\\begin{document}Hello World\\end{document}",
  "engine": "pdflatex",
  "files": [
    {
      "name": "image.png",
      "content": "iVBORw0KGgoAAAANS...",
      "isBinary": true
    }
  ]
}
```

**Parameters:**
- `latex` (required): LaTeX document content as string
- `engine` (optional): Compilation engine - `pdflatex` (default) or `xelatex`
- `files` (optional): Array of additional files
  - `name` (string): File name/path relative to work directory
  - `content` (string): File content (base64 for binary files)
  - `isBinary` (boolean): Whether content is base64-encoded

**Success Response (HTTP 200):**
```
Content-Type: application/pdf
[PDF binary data]
```

Headers include:
- `X-Compile-Id`: Unique compilation ID
- `X-Compile-Engine`: Engine used (pdflatex or xelatex)

**Error Response (HTTP 400):**
```json
{
  "ok": false,
  "error": "LaTeX Error: Undefined control sequence (line 5)",
  "log": "[Full LaTeX compilation log]",
  "compileId": "compile-1-1683456789",
  "engine": "pdflatex"
}
```

### GET /healthz

Check service health.

**Response (HTTP 200):**
```json
{
  "ok": true,
  "service": "latexcom",
  "status": "ready",
  "port": 3002
}
```

## Usage Example

### cURL

```bash
curl -X POST http://localhost:3002/compile \
  -H "Content-Type: application/json" \
  -d '{
    "latex": "\\documentclass{article}\\begin{document}Hello\\end{document}",
    "engine": "pdflatex"
  }' \
  --output resume.pdf
```

### JavaScript/Node.js

```javascript
const response = await fetch("http://localhost:3002/compile", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    latex: "\\documentclass{article}\\begin{document}Hello\\end{document}",
    engine: "pdflatex",
  }),
});

if (response.ok) {
  const pdfBuffer = await response.arrayBuffer();
  // Use PDF data
} else {
  const error = await response.json();
  console.error(error.error);
  console.error(error.log);
}
```

### Python

```python
import requests
import json

response = requests.post("http://localhost:3002/compile", json={
    "latex": r"\documentclass{article}\begin{document}Hello\end{document}",
    "engine": "pdflatex"
})

if response.status_code == 200:
    with open("output.pdf", "wb") as f:
        f.write(response.content)
else:
    error = response.json()
    print(error["error"])
    print(error["log"])
```

## Configuration

Environment variables:

- `PORT`: Server port (default: 3002)
- `HOST`: Server host (default: 0.0.0.0)
- `LATEXCOM_SECRET`: Optional shared secret. When set, requests must include header `X-Latexcom-Secret` (or `secretRun` in JSON body).

## Comparison with latex-service

| Feature | LatexCom | latex-service |
|---------|----------|----------------|
| Port | 3002 | 3001 |
| LaTeX Engines | pdflatex, xelatex | pdflatex, xelatex |
| File Uploads | Yes | Yes |
| Direct Text Compilation | Yes | Yes |
| JSON Responses | Yes | Yes |
| CORS Support | Yes | Yes |
| Source | Inspired by latex-online | Custom implementation |
| Timeout | 15 seconds | 15 seconds |

## Troubleshooting

**Service won't start:**
- Ensure `pdflatex` and `xelatex` are installed: `pdflatex --version`
- Check port availability: `lsof -i :3002`

**PDF generation fails:**
- Check compilation log in error response for LaTeX errors
- Verify LaTeX syntax and document structure
- Ensure `\documentclass` and `\begin{document}...\end{document}` are present

**Timeout errors:**
- Complex documents with many packages may exceed 15-second timeout
- Simplify LaTeX or increase `COMPILE_TIMEOUT_MS` in server.js

## License

Based on [latex-online](https://github.com/aslushnikov/latex-online) - MIT License
