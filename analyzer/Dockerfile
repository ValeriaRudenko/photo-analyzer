FROM python:3.10-slim

WORKDIR /app

# Install system dependencies required by OpenCV (libGL) and other libs
RUN apt-get update && \
    apt-get install -y --no-install-recommends libgl1 libglib2.0-0 && \
    rm -rf /var/lib/apt/lists/*

COPY requirements.txt requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Copy the whole uploader app so auxiliary modules (e.g., eye_analysis) are available
COPY . .

CMD ["python", "app.py"]
