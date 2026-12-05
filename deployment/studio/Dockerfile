FROM node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS ui
WORKDIR /app/studio/frontend
COPY studio/frontend/package*.json ./
RUN npm ci
COPY studio/frontend/ ./
RUN npm run build

FROM python:3.12-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016 AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 GRAPHEN_STUDIO_ROOT=/data HF_HOME=/models
WORKDIR /app
RUN pip install --no-cache-dir torch==2.9.1+cpu --index-url https://download.pytorch.org/whl/cpu
COPY deployment/studio/runtime-dependencies.lock ./
RUN pip install --no-cache-dir -r runtime-dependencies.lock
ENV GRAPHEN_STUDIO_BIND_HOST=0.0.0.0
COPY pyproject.toml ./
COPY src/ ./src/
COPY --from=ui /app/src/graphen_studio/web ./src/graphen_studio/web
RUN pip install --no-cache-dir --no-deps . && pip freeze > /app/runtime-requirements.txt && useradd --uid 10001 --create-home studio
USER 10001:10001
EXPOSE 17300
CMD ["python", "-m", "graphen_studio.api.app"]
