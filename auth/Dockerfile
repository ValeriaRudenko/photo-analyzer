FROM python:3.10-slim

WORKDIR /app
COPY . /app

# Install dependencies from requirements.txt (not manually)
RUN pip install --no-cache-dir -r requirements.txt

CMD ["python", "app.py"]
