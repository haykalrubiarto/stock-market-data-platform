FROM node:24-slim
WORKDIR /srv
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html ./
COPY src src
CMD ["npm", "run", "dev", "--", "--host"]
