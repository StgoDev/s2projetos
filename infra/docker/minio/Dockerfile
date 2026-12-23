FROM cgr.dev/chainguard/minio:latest AS minio-bin

FROM alpine:3.21

RUN apk add --no-cache ca-certificates curl \
    && addgroup -g 1000 minio \
    && adduser -u 1000 -G minio -D minio \
    && mkdir -p /data \
    && chown -R minio:minio /data

COPY --from=minio-bin /usr/bin/minio /usr/local/bin/minio

USER minio

EXPOSE 9000 9001

ENTRYPOINT ["/usr/local/bin/minio"]
