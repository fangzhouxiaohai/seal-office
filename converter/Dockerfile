FROM node:22-bookworm-slim
WORKDIR /app
COPY converter/package.json converter/package-lock.json /app/
RUN npm ci --omit=dev --no-audit --no-fund
COPY converter/compact-xls.cjs /app/converter/
RUN node converter/compact-xls.cjs
COPY package.json /app/package.json
COPY main/documentFormats.json main/textCodec.js /app/main/
COPY main/office /app/main/office
COPY mobile/web/public/fonts/NotoSansSC.ttf /app/mobile/web/public/fonts/
COPY mobile/web/public/fonts/OFL.txt /app/mobile/web/public/fonts/
COPY converter /app/converter
ENV HOST=0.0.0.0 PORT=8298
USER node
EXPOSE 8298
CMD ["node", "converter/index.cjs"]
