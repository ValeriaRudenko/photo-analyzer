FROM python:3.10-slim
WORKDIR /app
COPY . /app
RUN pip install --no-cache-dir flask flask-jwt-extended pymongo werkzeug
CMD ["python", "app.py"]
