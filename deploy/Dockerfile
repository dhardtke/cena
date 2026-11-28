ARG BUN_VERSION
FROM oven/bun:${BUN_VERSION}-distroless
WORKDIR /app
COPY cena.js cena.js.map ./
USER 65532:65532
ENV CENA_DB=/data/cena.sqlite CENA_THUMBNAIL_DIR=/data/thumbnails
EXPOSE 8000
ENTRYPOINT ["bun", "/app/cena.js"]
