# Prebuilt runtime image. `public/` already holds the compiled React bundle
# (see README: Website frontend), so no Vite/React toolchain is installed here.
FROM node:22-bookworm-slim AS runtime-files
WORKDIR /app
COPY website-part/src ./website-part/src
COPY website-part/frontend/src/lib/rdp ./website-part/frontend/src/lib/rdp
COPY website-part/public ./website-part/public
COPY shared/website ./shared/website
COPY shared/r6 ./shared/r6
# Copied content keeps the build context's permissions, which may be owner-only;
# make it readable by the unprivileged node user while staying root-owned.
RUN chmod -R u=rwX,go=rX website-part shared

FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PORT=3000 \
    BIND_IP=0.0.0.0

WORKDIR /app/website-part

COPY website-part/package.json website-part/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=runtime-files /app/website-part /app/website-part
COPY --from=runtime-files /app/shared /app/shared

# The MySQL settings are a read-only runtime mount at
# /app/shared/database/config.json; they are never baked into the image.
# The Discord bot is not part of this image.
RUN mkdir -p /app/shared/database

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/login.html').then(response => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/server.js"]
