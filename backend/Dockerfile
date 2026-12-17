# 使用锁文件安装运行依赖，数据库存放在独立挂载卷。
FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.6 /uv /usr/local/bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project --no-cache \
    && useradd -r -u 10001 report && mkdir /data && chown report /data
COPY src/ ./src/
ENV PATH="/app/.venv/bin:${PATH}" PYTHONPATH="/app/src" PYTHONDONTWRITEBYTECODE=1 REPORT_DB_PATH=/data/report.sqlite
USER report
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "report_platform.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
