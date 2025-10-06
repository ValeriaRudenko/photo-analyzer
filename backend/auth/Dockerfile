FROM python:3.10-slim

WORKDIR /app
COPY . /app

# Встановлюємо залежності з requirements.txt (а не вручну)
RUN pip install --no-cache-dir -r requirements.txt

CMD ["python", "app.py"]
