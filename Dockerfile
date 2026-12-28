FROM node:22-alpine AS build
WORKDIR /app

COPY package.json bun.lock ./
RUN npm install \
  && case "$(apk --print-arch)" in \
       x86_64) npm install --no-save @rollup/rollup-linux-x64-musl@4.62.4 ;; \
       aarch64) npm install --no-save @rollup/rollup-linux-arm64-musl@4.62.4 ;; \
       *) echo "No explicit Rollup musl package for $(apk --print-arch); relying on npm optional dependencies" ;; \
     esac

COPY . .
RUN npm run build

FROM node:22-alpine AS runtime
RUN apk add --no-cache ffmpeg && ffmpeg -version && ffprobe -version
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server.ts ./server.ts
COPY --from=build /app/systemia/chum ./systemia/chum
COPY --from=build /app/systemia/mcp ./systemia/mcp
COPY --from=build /app/systemia/remote-operator ./systemia/remote-operator
COPY --from=build /app/systemia/notification-fabric ./systemia/notification-fabric
COPY --from=build /app/systemia/signal-fabric ./systemia/signal-fabric
COPY --from=build /app/systemia/worldstate ./systemia/worldstate
COPY --from=build /app/systemia/radar ./systemia/radar
COPY --from=build /app/systemia/distribution/harbor/native-public-package-delivery.mjs ./systemia/distribution/harbor/native-public-package-delivery.mjs
COPY --from=build /app/systemia/towi ./systemia/towi
COPY --from=build /app/systemia/evermaps ./systemia/evermaps
COPY --from=build /app/systemia/visual-desk ./systemia/visual-desk
COPY --from=build /app/systemia/graphics-command ./systemia/graphics-command
COPY --from=build /app/systemia/faie ./systemia/faie
COPY --from=build /app/systemia/sentinel ./systemia/sentinel
COPY --from=build /app/systemia/media-studio ./systemia/media-studio
COPY --from=build /app/systemia/visual-desk ./systemia/visual-desk
COPY --from=build /app/systemia/forensiscope ./systemia/forensiscope
COPY --from=build /app/systemia/rivet ./systemia/rivet
COPY --from=build /app/systemia/household-fabric ./systemia/household-fabric
COPY --from=build /app/systemia/people ./systemia/people
COPY --from=build /app/systemia/university ./systemia/university
COPY --from=build /app/systemia/beast-mode ./systemia/beast-mode
COPY --from=build /app/registry ./registry
COPY --from=build /app/dist ./dist

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health || exit 1

CMD ["npm", "start"]
