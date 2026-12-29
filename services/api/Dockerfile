# ALITA's API and worker for a computer of your own. See docs/09-DEPLOYMENT.md.
FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /bin/uv
WORKDIR /srv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PYTHONUNBUFFERED=1 ALITA_ALWAYS_ON=1
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --group serve
COPY app ./app
RUN useradd --system alita
USER alita
ENV PATH="/srv/.venv/bin:$PATH"
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
