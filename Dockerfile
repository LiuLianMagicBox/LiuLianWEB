FROM node:22-bookworm-slim AS build
WORKDIR /app/website-part
COPY website-part/package.json website-part/package-lock.json ./
RUN npm ci
COPY website-part/ ./
COPY shared/website/ /app/shared/website/
COPY shared/r6/ /app/shared/r6/
# Only the runtime inputs are normalised here: the runtime stage copies them
# and the unprivileged node user must be able to read them.
RUN npm run build \
 && npm prune --omit=dev \
 && chmod -R u=rwX,go=rX package.json src public frontend/src/lib/rdp /app/shared/website /app/shared/r6

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=3000 \
    BIND_IP=0.0.0.0
WORKDIR /app/website-part
# Application files stay root-owned and read-only for the node user; only the
# runtime dependencies, sources and the prebuilt bundle are copied.
COPY --from=build /app/website-part/package.json ./
COPY --from=build /app/website-part/node_modules ./node_modules
COPY --from=build /app/website-part/src ./src
COPY --from=build /app/website-part/frontend/src/lib/rdp ./frontend/src/lib/rdp
COPY --from=build /app/website-part/public ./public
COPY --from=build /app/shared/website /app/shared/website
COPY --from=build /app/shared/r6 /app/shared/r6
# The MySQL settings are a read-only runtime mount at
# /app/shared/database/config.json; they are never baked into the image.
RUN mkdir -p /app/shared/database
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=150s CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.js"]
