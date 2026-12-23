# Build the skylcn-ui playground into the image only with --build-arg
# NEXT_PUBLIC_INCLUDE_PLAYGROUND=true (the sandbox workflow does; production
# never does). Anything but true or false stops the build.
ARG NEXT_PUBLIC_INCLUDE_PLAYGROUND=false
# Node 25 and later ship without Corepack: each stage that runs pnpm installs
# this pinned Corepack, which then runs the pnpm version packageManager names.
ARG COREPACK_VERSION=0.37.0

FROM --platform=linux/amd64 node:26.15.1-alpine3.25@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS deps
ARG COREPACK_VERSION
WORKDIR /app
RUN npm install -g corepack@${COREPACK_VERSION} && corepack enable
ENV HUSKY=0
# pnpm-workspace.yaml carries the install policy (allowed builds, release-age exceptions)
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# The lockfile names every package of the workspace; the install stops when one is missing
COPY packages/panel-modul/package.json ./packages/panel-modul/
RUN pnpm install --frozen-lockfile --ignore-scripts

# The skylcn-ui playground, served under /playground until the club wiki takes
# it over. It runs its own dependency tree and install scripts and /playground
# shares this app's origin, so it is built in only when the flag above is true;
# otherwise BuildKit never runs this stage. Pinned to a skylcn-ui commit: bump
# SKYLCN_UI_REF to update it; to remove it for good, drop the two playground
# stages, their COPY line below, the rewrites in next.config.ts and the
# Playground entry in AdminSidebar.tsx.
FROM --platform=linux/amd64 node:26.15.1-alpine3.25@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS playground-true
WORKDIR /src
ARG COREPACK_VERSION
RUN apk add --no-cache git && npm install -g corepack@${COREPACK_VERSION} && corepack enable
ARG SKYLCN_UI_REF=82e82a5c5ce703d34e4a2b71a26b429ff1fd4fb6
ARG NEXT_PUBLIC_ADMIN_URL
ARG NEXT_PUBLIC_FORMS_ADMIN_URL
ARG NEXT_PUBLIC_MAIL_URL
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_DOCS_HOST=admin \
    NEXT_PUBLIC_ADMIN_URL=$NEXT_PUBLIC_ADMIN_URL \
    NEXT_PUBLIC_FORMS_ADMIN_URL=$NEXT_PUBLIC_FORMS_ADMIN_URL \
    NEXT_PUBLIC_MAIL_URL=$NEXT_PUBLIC_MAIL_URL
RUN git init -q ui && cd ui \
    && git fetch -q --depth 1 https://github.com/skylab-kulubu/skylcn-ui.git "$SKYLCN_UI_REF" \
    && git checkout -q FETCH_HEAD \
    && pnpm install --frozen-lockfile \
    && pnpm --filter @skylab-kulubu/skylcn-ui build \
    && pnpm --filter docs build \
    && mkdir -p /out/playground-assets \
    && mv apps/docs/out/playground apps/docs/out/playground.html apps/docs/out/playground.txt /out/ \
    && mv apps/docs/out/_next /out/playground-assets/_next

# No playground: an empty /out for the final COPY
FROM --platform=linux/amd64 node:26.15.1-alpine3.25@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS playground-false
RUN mkdir /out

FROM playground-${NEXT_PUBLIC_INCLUDE_PLAYGROUND} AS playground

FROM --platform=linux/amd64 node:26.15.1-alpine3.25@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS builder
ARG COREPACK_VERSION
WORKDIR /app
RUN npm install -g corepack@${COREPACK_VERSION} && corepack enable
ENV NEXT_TELEMETRY_DISABLED=1 HUSKY=0
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_CMS_URL
ARG NEXT_PUBLIC_ADMIN_URL
ARG NEXT_PUBLIC_FORMS_ADMIN_URL
ARG NEXT_PUBLIC_MAIL_URL
ARG NEXT_PUBLIC_SHORT_ORIGIN
ARG NEXT_PUBLIC_SITE_URL
# Optional: the dashboard hides its GitHub section without it
ARG NEXT_PUBLIC_GITHUB_ACTIVITY_URL
# The account center's address (Hesap merkezi links); the sandbox image passes it empty: the
# sandbox has none, and production's signs in against the production realm
ARG NEXT_PUBLIC_ACCOUNT_URL
ARG NEXT_PUBLIC_INCLUDE_PLAYGROUND
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_CMS_URL=$NEXT_PUBLIC_CMS_URL
ENV NEXT_PUBLIC_ADMIN_URL=$NEXT_PUBLIC_ADMIN_URL
ENV NEXT_PUBLIC_FORMS_ADMIN_URL=$NEXT_PUBLIC_FORMS_ADMIN_URL
ENV NEXT_PUBLIC_MAIL_URL=$NEXT_PUBLIC_MAIL_URL
ENV NEXT_PUBLIC_SHORT_ORIGIN=$NEXT_PUBLIC_SHORT_ORIGIN
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_GITHUB_ACTIVITY_URL=$NEXT_PUBLIC_GITHUB_ACTIVITY_URL
ENV NEXT_PUBLIC_ACCOUNT_URL=$NEXT_PUBLIC_ACCOUNT_URL
ENV NEXT_PUBLIC_INCLUDE_PLAYGROUND=$NEXT_PUBLIC_INCLUDE_PLAYGROUND
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The commit (CI passes github.sha): next build reads NEXT_DEPLOYMENT_ID as the deploymentId.
# Optional. After COPY so a new commit does not rebuild the layers above.
ARG NEXT_DEPLOYMENT_ID
ENV NEXT_DEPLOYMENT_ID=$NEXT_DEPLOYMENT_ID
RUN test -n "$NEXT_PUBLIC_API_URL" \
    && test -n "$NEXT_PUBLIC_CMS_URL" \
    && test -n "$NEXT_PUBLIC_ADMIN_URL" \
    && test -n "$NEXT_PUBLIC_FORMS_ADMIN_URL" \
    && test -n "$NEXT_PUBLIC_MAIL_URL" \
    && test -n "$NEXT_PUBLIC_SHORT_ORIGIN" \
    && test -n "$NEXT_PUBLIC_SITE_URL" \
    && pnpm run build

FROM --platform=linux/amd64 node:26.15.1-alpine3.25@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
# Not root: the server runs as nextjs (uid 1001), which owns the app so Next.js
# can write its cache under .next.
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=playground --chown=nextjs:nodejs /out ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
