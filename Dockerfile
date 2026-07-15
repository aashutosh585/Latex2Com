FROM node:24-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
WORKDIR /app

# Install only the TeX packages your fixed templates actually need
# Covers packages used in your resume templates: fontawesome5, tcolorbox,
# cfr-lm, titlesec, tabularx, geometry, hyperref, fancyhdr, multicol, etc.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    fontconfig \
    make \
    latexmk \
    ghostscript \
    texlive-latex-base \
    texlive-latex-recommended \
    texlive-latex-extra \
    texlive-fonts-recommended \
    texlive-fonts-extra \
    texlive-xetex \
    texlive-luatex \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

# Install app deps first for better caching
COPY package*.json ./
RUN npm ci --omit=dev

# Copy the app
COPY . .

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3002

EXPOSE 3002

CMD ["npm", "start"]