#!/bin/bash
# Quick start script for LatexCom service

echo "Building LatexCom image..."
docker build -t latexcom:latest .

echo ""
echo "Running LatexCom on port 3002..."
docker run -p 3002:3002 --name latexcom latexcom:latest

echo ""
echo "LatexCom is now running at http://localhost:3002"
echo ""
echo "Test the service:"
echo 'curl -X GET http://localhost:3002/healthz'
echo ""
echo "Compile a simple document:"
echo 'curl -X POST http://localhost:3002/compile -H "Content-Type: application/json" -d '"'"'{
  "latex": "\\\\documentclass{article}\\\\begin{document}Hello World\\\\end{document}",
  "engine": "pdflatex"
}'"'"' --output test.pdf'
