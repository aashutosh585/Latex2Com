# Using the slim Node image as your base
FROM node:24-bookworm-slim

# Prevent interactive prompts during apt-get
ENV DEBIAN_FRONTEND=noninteractive

WORKDIR /app

# Install texlive-full and compilation tools
# Note: texlive-full creates a larger image, but it is the only way to guarantee 
# 100% compatibility with all the custom fonts and packages in the 10 templates.
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        texlive-full \
        latexmk \
        make \
        fontconfig \
        ca-certificates \
    && apt-get clean && \
    rm -rf /var/lib/apt/lists/*

# Copy package files first to leverage Docker layer caching
COPY package*.json ./

# Install Node packages (production only)
RUN npm ci --omit=dev

# Copy the rest of the application source code
# Ensure your templates and the required 'resume.cls' (for T10) are included in this copy
COPY . .

# Set environment variables
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3002

# Expose the API port
EXPOSE 3002

# Start the Node server
CMD ["npm", "start"]