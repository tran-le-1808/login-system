# ---- build: cài đủ thư viện, biên dịch TypeScript, rồi bỏ thư viện dev ----
FROM node:22-bookworm-slim AS build
WORKDIR /app

# công cụ để biên dịch bcrypt nếu không tải được bản dựng sẵn
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

# ---- chạy: chỉ giữ thứ cần để chạy ----
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000

COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
# ảnh cũ trong /uploads (ảnh mới đã lên Cloudinary)
COPY --from=build --chown=node:node /app/uploads ./uploads

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(()=>process.exit(0),()=>process.exit(1))"

CMD ["node", "dist/main"]
